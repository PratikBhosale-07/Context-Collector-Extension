// The smart trimmer: turns a collected chat into a short, clear Markdown brief for another AI.
// It uses rules and sentence ranking (no AI), so it is private, free and works offline.
import { estimateTokens } from '../tokens.js';
import { makeTitle } from '../title.js';
import { demoteHeadings, formatWhen } from '../raw-export.js';
import { stripMarkdown, splitSentences, rankSentences, clip, jaccard, wordCount } from './text.js';
import { classify, detectLanguage, looksTrivial } from './patterns.js';
import { extractCodeBlocks, headingLines, paragraphs } from './blocks.js';
import { collectCode, latestVersions } from './code-tracker.js';
import { isBrief, parseBrief } from './brief.js';
import { analyzeStyle, pickSamples } from './style.js';
import { truncateMarkdown, outlineMarkdown, truncateCode, fenceFor, bullets, quote } from './render.js';

// Starting sizes. These are tuned on real chats, so expect them to change.
export const PRESETS = {
  compact: { label: 'Compact', budget: 1500, recent: 2, recentAi: 170, recentUser: 120, instr: 380, code: 1, codeLines: 30, constraints: 4, decisions: 4, tried: 3, summary: 6, samples: 0, sampleWords: 0, maxDetail: 8 },
  balanced: { label: 'Balanced', budget: 4000, recent: 4, recentAi: 450, recentUser: 300, instr: 900, code: 2, codeLines: 70, constraints: 8, decisions: 8, tried: 6, summary: 14, samples: 1, sampleWords: 90, maxDetail: 16 },
  detailed: { label: 'Detailed', budget: 8000, recent: 6, recentAi: 900, recentUser: 500, instr: 1600, code: 3, codeLines: 140, constraints: 14, decisions: 14, tried: 10, summary: 30, samples: 2, sampleWords: 120, maxDetail: 30 },
};
const SCALES = [1, 0.85, 0.7, 0.55, 0.42, 0.32];
const SCALES_UP = [1.4, 1.9, 2.6, 3.5]; // used when the first try leaves much of the size unused

const ROLEISH = /\b(act as|you are|your role|follow these|follow this|instructions?|in the exact sequence|your (task|objective|goal))\b/i;
const MARKERS = /\b(never|always|do not|don't|must|should|step \d+|rules?|notes?|objective|role|context)\b/gi;
const LABEL = /^(objective|goal|aim|purpose|task|mission|your objective|project goal)s?\s*:?\s*$/i;
const CORRECTION = /\b(correction|my mistake|i was wrong|i made a mistake|i apologi[sz]e|actually,)\b/i;
const EXPLICIT_GOAL = /\b(my goal|the goal|goal is|objective is|i want to|we want to|i am (trying|building|working)|we are (building|working))\b/i;
const PROMPT = /\b(try|predict|share|tell me|let me know|your turn|explain|answer|choose|select|send|reply|check)\b/i;

const sameText = (a, b) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

function normalize(messages) {
  return (messages || [])
    .filter((m) => m && ((m.markdown || '').trim() || (m.attachments || []).length))
    .map((m, i) => ({
      index: Number.isFinite(m.index) ? m.index : i + 1,
      role: m.role === 'user' ? 'user' : 'assistant',
      markdown: String(m.markdown || '').trim(),
      attachments: Array.isArray(m.attachments) ? m.attachments : [],
    }));
}

function findInstructions(work) {
  const first = work.find((m) => m.role === 'user');
  if (!first || wordCount(first.markdown) < 150 || !ROLEISH.test(first.markdown)) return null;
  const distinct = new Set((first.markdown.match(MARKERS) || []).map((s) => s.toLowerCase()));
  return distinct.size >= 4 ? first : null;
}

function firstSentences(text, n, maxChars) {
  return clip(splitSentences(stripMarkdown(text)).slice(0, n).join(' '), maxChars);
}

function findGoal(work, instr, brief) {
  if (brief && brief.sections.goal && brief.sections.goal.length) {
    return { text: brief.sections.goal.join(' '), confidence: 'high', index: null };
  }
  if (instr) {
    const lines = instr.markdown.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (!LABEL.test(lines[i].trim().replace(/^#+\s*/, '').replace(/[*_]/g, ''))) continue;
      const body = [];
      for (let j = i + 1; j < lines.length && body.join(' ').length < 500; j++) {
        if (/^#{1,6}\s/.test(lines[j])) break;
        if (lines[j].trim()) body.push(lines[j].trim());
      }
      const text = firstSentences(body.join(' '), 2, 320);
      if (text) return { text, confidence: 'high', index: instr.index };
    }
    const asks = splitSentences(stripMarkdown(instr.markdown)).find((s) => classify(s).request > 0 && s.length > 30);
    if (asks) return { text: clip(asks, 320), confidence: 'medium', index: instr.index };
  }
  for (const m of work.filter((x) => x.role === 'user' && x !== instr)) {
    if (looksTrivial(m.markdown)) continue;
    const text = firstSentences(m.markdown, 2, 320);
    if (!text) continue;
    return { text, confidence: classify(text).request > 0 ? 'high' : 'medium', index: m.index };
  }
  const withFile = work.find((m) => m.role === 'user' && m.attachments.length);
  if (withFile) {
    const names = withFile.attachments.map((a) => a.label).filter(Boolean).slice(0, 3).join(', ');
    return { text: names ? `Work with the attached ${names}.` : '', confidence: 'low', index: withFile.index };
  }
  return { text: '', confidence: 'low', index: null };
}

// Statements about what was chosen, required, or did not work, each tagged with its message.
function mine(work, skip, goalText = '') {
  const out = { constraint: [], decision: [], rejected: [] };
  const last = Math.max(1, ...work.map((m) => m.index));
  for (const m of work) {
    if (m === skip) continue;
    for (const s of splitSentences(stripMarkdown(m.markdown))) {
      if (s.length < 15 || s.length > 420) continue;
      const c = classify(s);
      const words = wordCount(s);
      const base = (m.index / last) * 0.3 + (c.reason ? 0.3 : 0) - (words > 35 ? 0.5 : 0);
      if (m.role === 'user') {
        // Each sentence goes in one list only: the kind it matches most (ties: constraint, rejected, decision).
        const kinds = [
          ['constraint', c.constraint && !c.question && words >= 4 ? c.constraint : 0],
          ['rejected', c.rejected && words >= 4 ? c.rejected : 0],
          ['decision', c.decision && words >= 5 ? c.decision : 0],
        ];
        const [kind, hits] = kinds.reduce((best, k) => (k[1] > best[1] ? k : best), ['', 0]);
        if (hits) out[kind].push({ text: s, msg: m.index, score: hits + 1 + base });
      } else if (CORRECTION.test(s) && words >= 6) {
        out.rejected.push({ text: s, msg: m.index, score: 2 + base });
      }
    }
  }
  const tidy = (list) => {
    const kept = [];
    for (const item of list.sort((a, b) => b.score - a.score)) {
      if (goalText && jaccard(goalText, item.text) > 0.5) continue; // already shown as the goal
      if (!kept.some((k) => jaccard(k.text, item.text) > 0.6)) kept.push(item);
    }
    return kept;
  };
  return { constraint: tidy(out.constraint), decision: tidy(out.decision), rejected: tidy(out.rejected) };
}

function compressInstructions(md, maxTokens) {
  if (estimateTokens(md) <= maxTokens) return { text: md, shortened: false };
  const lines = md.split('\n').map((l) => l.replace(/\s+$/, ''));
  const scored = lines.map((line, i) => {
    const t = line.trim();
    if (!t) return { i, line, score: -1 };
    let score = 0.5;
    if (/^#{1,6}\s/.test(t)) score += 3;
    if (/\b(must|never|always|do not|don't|only|exact sequence|most important|before)\b/i.test(t)) score += 3;
    if (/\b(act as|you are|your (role|task|objective|goal|teaching approach|approach))\b/i.test(t)) score += 4;
    if (/^(\d+[.)]|step \d+)/i.test(t)) score += 2;
    if (/^[-*+]\s/.test(t)) score += 1;
    if (t.length > 220) score -= 1;
    if (/^(for example|e\.g\.)/i.test(t)) score -= 2;
    return { i, line, score };
  });
  const keep = new Set();
  let used = 0;
  for (const x of scored.filter((s) => s.score >= 0).sort((a, b) => b.score - a.score || a.i - b.i)) {
    const cost = Math.min(x.line.length, 300) + 1;
    if (used + cost > maxTokens * 4) continue;
    keep.add(x.i);
    used += cost;
  }
  const out = [];
  for (const x of scored) {
    if (!keep.has(x.i)) continue;
    if (/^#{1,6}\s/.test(x.line.trim()) && out.length && out[out.length - 1] !== '') out.push('');
    out.push(x.line.length > 300 ? clip(x.line, 300) : x.line);
  }
  return { text: out.join('\n').replace(/\n{3,}/g, '\n\n'), shortened: true };
}

function replaceKeptCode(md, shownTexts) {
  if (!shownTexts.length) return md;
  let out = md;
  for (const b of extractCodeBlocks(md)) {
    if (shownTexts.some((t) => sameText(t, b.text))) {
      const re = new RegExp('(^|\\n)\\s*(`{3,}|~{3,})[^\\n]*\\n' + b.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\n\\s*\\2[ \\t]*(?=\\n|$)');
      out = out.replace(re, '$1[Code shown above under "Latest code / documents"]');
    }
  }
  return out;
}

function analyze(opts) {
  const all = normalize(opts.messages);
  const importedMsg = all.find((m) => m.role === 'user' && isBrief(m.markdown)) || null;
  const brief = importedMsg ? parseBrief(importedMsg.markdown) : null;
  const work = importedMsg ? all.filter((m) => m.index > importedMsg.index) : all;
  const instr = findInstructions(work);
  const goal = findGoal(work, instr, brief);
  const mined = mine(work, instr, goal.text);
  const scope = opts.scope && opts.scope.type === 'from' && work.some((m) => m.index >= opts.scope.index) ? opts.scope : { type: 'all' };
  const language = detectLanguage(work.filter((m) => m.role === 'user').map((m) => stripMarkdown(m.markdown)).join('\n'));

  // Rank every AI sentence once, so each reply can contribute its most central sentences.
  const digestPool = new Map();
  const sentenceList = [];
  for (const m of work.filter((x) => x.role === 'assistant')) {
    for (const s of splitSentences(stripMarkdown(m.markdown))) sentenceList.push({ msg: m.index, s });
  }
  const ranks = rankSentences(sentenceList.map((x) => x.s));
  sentenceList.forEach((x, i) => {
    const words = wordCount(x.s);
    const digits = (x.s.match(/\d/g) || []).length;
    if (words < 5 || words > 45 || /\?\s*$/.test(x.s) || digits > x.s.length * 0.2) return;
    const c = classify(x.s);
    const score = ranks[i] + (c.decision || c.rejected || c.constraint ? 0.25 : 0) + (digestPool.has(x.msg) ? 0 : 0.2);
    if (!digestPool.has(x.msg)) digestPool.set(x.msg, []);
    digestPool.get(x.msg).push({ s: x.s, score });
  });
  for (const list of digestPool.values()) list.sort((a, b) => b.score - a.score);

  const totalTokens = work.reduce((n, m) => n + estimateTokens(m.markdown), 0);
  return { all, work, importedMsg, brief, instr, goal, mined, scope, language, digestPool, totalTokens };
}

function exchangesOf(msgs) {
  const out = [];
  for (const m of msgs) {
    if (m.role === 'user' || !out.length) out.push({ user: m.role === 'user' ? m : null, ai: m.role === 'assistant' ? [m] : [] });
    else out[out.length - 1].ai.push(m);
  }
  return out;
}

const STEP_HEAD = /^(step|part|stage|phase)\s*(\d+|[A-Z])\b/i;

function digestAi(ms, a, chars) {
  const parts = [];
  const heads = ms.flatMap((m) => headingLines(m.markdown).map((h) => h.text)).filter((t) => t.length > 2);
  const topical = heads.filter((h) => !STEP_HEAD.test(h));
  if (heads.length >= 3 && topical.length >= heads.length * 0.6) {
    parts.push('covered ' + clip(topical.slice(0, 6).map((h) => clip(h, 50)).join('; '), chars));
  } else {
    // Headings like "Step 3" say little, so use the topic heading plus the most central sentences.
    const picks = ms.flatMap((m) => (a.digestPool.get(m.index) || []).slice(0, 2)).map((x) => x.s);
    const topic = topical[0] ? clip(topical[0], 60) + ': ' : '';
    if (picks.length || topic) parts.push(topic + clip(picks.join(' '), chars));
  }
  const code = ms.flatMap((m) => extractCodeBlocks(m.markdown)).filter((b) => b.text.split('\n').filter((l) => l.trim()).length >= 6);
  if (code.length) parts.push(`[code: ${code[0].lang || 'text'}, ${code[0].text.split('\n').length} lines]`);
  return parts.join(' ');
}

function digestExchange(ex, a, scale) {
  const label = ex.user && ex.ai.length ? `${ex.user.index}-${ex.ai[ex.ai.length - 1].index}` : String((ex.user || ex.ai[0]).index);
  const bits = [];
  if (ex.user && ex.user !== a.instr && !looksTrivial(ex.user.markdown)) bits.push('You: ' + firstSentences(ex.user.markdown, 2, Math.round(170 * scale + 50)));
  else if (ex.user === a.instr) bits.push('You: gave the instructions above');
  else if (ex.user && !ex.user.markdown && ex.user.attachments.length) bits.push('You: attached ' + ex.user.attachments.map((x) => x.label).filter(Boolean).slice(0, 2).join(', '));
  if (ex.ai.length) { const d = digestAi(ex.ai, a, Math.round(210 * scale + 60)); if (d) bits.push('AI: ' + d); }
  if (!bits.length) return null;
  return { text: `[#${label}] ${bits.join(' | ')}`, from: ex.user ? ex.user.index : ex.ai[0].index, to: ex.ai.length ? ex.ai[ex.ai.length - 1].index : ex.user.index };
}

function pickExchanges(digests, cap, importance) {
  if (digests.length <= cap) return { kept: digests, left: 0 };
  const head = Math.ceil(cap * 0.3);
  const tail = Math.floor(cap * 0.4);
  const fixed = new Set([...digests.slice(0, head), ...digests.slice(digests.length - tail)]);
  const middle = digests.filter((d) => !fixed.has(d)).sort((a, b) => importance(b) - importance(a)).slice(0, Math.max(0, cap - head - tail));
  const keep = new Set([...fixed, ...middle]);
  return { kept: digests.filter((d) => keep.has(d)), left: digests.length - keep.size };
}

function render(a, p, scale, opts) {
  const s = (n, min = 1) => Math.max(min, Math.round(n * scale));
  // A short chat is kept whole, unless it started from a pasted brief whose details must be carried on,
  // or you asked to start from a chosen message.
  const whole = a.totalTokens <= p.budget * 0.6 && a.work.length > 0 && !a.importedMsg && a.scope.type !== 'from';
  const work = a.work;
  const sections = [];
  const gaps = [];
  const goalText = (opts.overrides && opts.overrides.goal) || a.goal.text;

  // ---- which messages are shown in full ----
  let detail;
  if (whole) detail = work;
  else if (a.scope.type === 'from') {
    detail = work.filter((m) => m.index >= a.scope.index);
    const maxD = s(p.maxDetail, 4);
    if (detail.length > maxD) detail = [...detail.slice(0, 2), ...detail.slice(detail.length - (maxD - 2))];
  } else {
    detail = work.slice(-Math.max(2, s(p.recent, 2)));
    const startAt = work.indexOf(detail[0]);
    if (detail[0].role === 'assistant' && startAt > 0 && work[startAt - 1].role === 'user') detail = [work[startAt - 1], ...detail];
  }
  // The instructions have their own section, so they are not repeated in the message list.
  if (!whole && a.instr) detail = detail.filter((m) => m !== a.instr);
  const shown = new Set(detail);
  const early = work.filter((m) => !shown.has(m));

  // ---- latest code (kept out of the message list so it is not shown twice) ----
  let codePicks = [];
  if (!whole && p.code > 0) codePicks = latestVersions(collectCode(work), Math.max(1, s(p.code)));
  const shownCode = [];
  const codeMd = codePicks.map(({ block, replaced }) => {
    const cut = truncateCode(block.text, Math.max(12, s(p.codeLines)));
    shownCode.push(block.text);
    if (cut.omitted) gaps.push(`The code from #${block.msg} is shown without ${cut.omitted} of its lines.`);
    const fence = fenceFor(cut.text);
    const note = replaced.length ? `, replaces earlier versions in ${replaced.map((n) => '#' + n).join(', ')}` : '';
    return `### From #${block.msg}${note}\n\n${fence}${block.lang}\n${cut.text}\n${fence}`;
  });

  // ---- recent / full messages ----
  const shortened = [];
  const messageMd = detail.map((m) => {
    const cap = whole ? Math.floor(p.budget * 0.8) : m.role === 'assistant' ? Math.max(70, s(p.recentAi)) : Math.max(60, s(p.recentUser));
    const body = replaceKeptCode(m.markdown, shownCode);
    const outline = m.role === 'assistant' && estimateTokens(body) > cap * 1.3 ? outlineMarkdown(body, cap) : null;
    const cut = outline || truncateMarkdown(body, cap, { tail: m.role === 'assistant' ? 0.35 : 0.2 });
    if (cut.shortened) shortened.push(m.index);
    const att = m.attachments.length ? `\n_Attached: ${m.attachments.map((x) => `${x.kind} "${x.label}"`).join(', ')}_` : '';
    return `**${m.role === 'user' ? 'User' : 'AI'} [#${m.index}]:**\n${demoteHeadings(cut.text)}${att}`;
  });
  if (shortened.length) gaps.push(`These messages are shortened: ${shortened.map((n) => '#' + n).join(', ')}.`);

  // ---- earlier conversation ----
  let summaryLines = [];
  let omittedExchanges = 0;
  if (!whole) {
    const digests = exchangesOf(early).map((ex) => digestExchange(ex, a, scale)).filter(Boolean);
    const important = new Set([...a.mined.decision, ...a.mined.rejected, ...a.mined.constraint].map((x) => x.msg));
    const pick = pickExchanges(digests, s(p.summary, 3), (d) => {
      let n = 0;
      for (const m of work) if (m.index >= d.from && m.index <= d.to && important.has(m.index)) n += 1;
      return n;
    });
    summaryLines = pick.kept.map((d) => d.text);
    omittedExchanges = pick.left;
    if (pick.left) gaps.push(`${pick.left} earlier exchanges are left out of the summary.`);
  }

  // ---- build sections ----
  const standing = String(opts.standingInstructions || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 8).map((l) => clip(l, 200));
  const inherited = (name) => (a.brief && a.brief.sections[name]) || [];
  const fromBrief = (name, n) => inherited(name).filter((l) => !/^\(.*\)$/.test(l)).slice(0, n).map((l) => `${l} (from the earlier chat)`);
  const item = (x) => `${clip(x.text, 220)} [#${x.msg}]`;

  const respond = [
    'This is a conversation carried over from another AI chat.',
    '1. First reply: 3-5 lines on your understanding of the goal and the next step.',
    '2. If anything below is missing, unclear or contradictory, ask me (max 3 short questions) before continuing. Otherwise proceed.',
    "3. Don't redo finished work. If I contradict this context, point it out.",
  ];
  let n = 4;
  let style = analyzeStyle(work.filter((m) => m.role === 'assistant'), a.language);
  // After a handover there are few AI replies to measure, so keep the style described in the pasted brief.
  const aiCount = work.filter((m) => m.role === 'assistant').length;
  const inheritedStyle = ((a.brief && a.brief.sections['style guide']) || []).filter((l) => !/^(>|Sample of)/.test(l));
  if (a.brief && aiCount < 3 && inheritedStyle.length) style = { lines: inheritedStyle, facts: null };
  if (style.lines.length) respond.push(`${n++}. Follow the Style guide below.`);
  if (a.language.hinglish) respond.push(`${n++}. Reply in the same mix of Hindi (in English letters) and English that I use.`);
  sections.push({ name: 'How to respond', md: respond.join('\n') });

  if (goalText) {
    const later = work.filter((m) => m.role === 'user' && m !== a.instr && (!a.goal.index || m.index > a.goal.index) && EXPLICIT_GOAL.test(m.markdown) && wordCount(m.markdown) >= 6).pop();
    const extra = later && jaccard(goalText, firstSentences(later.markdown, 1, 240)) < 0.5 ? `\n- Later update [#${later.index}]: ${firstSentences(later.markdown, 1, 240)}` : '';
    sections.push({ name: 'Goal', md: goalText + (a.goal.index ? ` [#${a.goal.index}]` : '') + extra });
  }

  if (a.instr && !whole) {
    const c = compressInstructions(a.instr.markdown, Math.max(120, s(p.instr)));
    sections.push({ name: 'Instructions I gave at the start of the chat', md: (c.shortened ? '(Shortened to the most important lines.)\n\n' : '') + demoteHeadings(c.text) });
    if (c.shortened) gaps.push('The instructions from the start of the chat are shortened.');
  }

  if (!whole) {
    const constraints = [...standing.map((t) => `${t} (my standing instruction)`), ...fromBrief('constraints and preferences', 6), ...a.mined.constraint.slice(0, s(p.constraints)).map(item)];
    if (constraints.length) sections.push({ name: 'Constraints and preferences', md: bullets(constraints) });
    const decisions = [...fromBrief('decisions made', 6), ...a.mined.decision.slice(0, s(p.decisions)).map(item)];
    if (decisions.length) sections.push({ name: 'Decisions made (with reasons)', md: bullets(decisions) });
    const tried = [...fromBrief('tried / rejected', 5), ...a.mined.rejected.slice(0, s(p.tried)).map(item)];
    if (tried.length) sections.push({ name: 'Tried / rejected', md: bullets(tried) });
    if (a.brief) {
      const before = [...inherited('earlier conversation'), ...inherited('progress since handover')].filter((l) => !/^\(.*\)$/.test(l)).slice(0, s(8, 3));
      if (before.length) sections.push({ name: 'Earlier conversation (summary)', md: bullets(before.map((l) => `${l} (before the handover)`)) });
      if (summaryLines.length) sections.push({ name: 'Progress since handover', md: bullets(summaryLines) });
    } else if (summaryLines.length) {
      sections.push({ name: 'Earlier conversation (summary)', md: bullets(summaryLines) });
    }
    if (codeMd.length) sections.push({ name: 'Latest code / documents', md: codeMd.join('\n\n') });
  } else if (standing.length) {
    sections.push({ name: 'Constraints and preferences', md: bullets(standing.map((t) => `${t} (my standing instruction)`)) });
  }

  if (style.lines.length) {
    const samples = scale >= 0.7 ? pickSamples(work.filter((m) => m.role === 'assistant' && !shown.has(m)), s(p.samples, 0), s(p.sampleWords, 40)) : [];
    const sampleMd = samples.map((x) => `Sample of an earlier reply [#${x.index}], shortened:\n${quote(demoteHeadings(x.excerpt))}`);
    sections.push({ name: 'Style guide', md: [bullets(style.lines), ...sampleMd].join('\n\n') });
  }

  // attachments and other things this brief cannot carry
  const attached = work.concat(a.importedMsg ? [] : []).flatMap((m) => m.attachments.map((x) => `${x.kind} "${x.label}" [#${m.index}]`));
  if (attached.length) gaps.unshift(`Attached to the chat but not carried over: ${attached.slice(0, 8).join('; ')}. Re-upload them if the AI needs to look at them again.`);
  for (const w of opts.warnings || []) gaps.push(String(w));
  if (gaps.length) sections.push({ name: 'Known gaps', md: bullets(gaps) });

  sections.push({ name: whole ? 'Full conversation' : a.scope.type === 'from' ? `Messages from #${a.scope.index}` : 'Recent messages', md: messageMd.join('\n\n') });

  // open questions: what the last AI reply is waiting for
  const lastMsg = work[work.length - 1];
  if (lastMsg && lastMsg.role === 'assistant') {
    const tailText = paragraphs(lastMsg.markdown).slice(-3).join('\n');
    const asks = splitSentences(stripMarkdown(tailText)).filter((x) => /\?\s*$/.test(x) || (PROMPT.test(x) && x.length > 25 && /^[A-Z]/.test(x))).slice(-2);
    if (asks.length) sections.push({ name: 'Open questions', md: bullets(asks.map((x) => `${clip(x, 170)} [#${lastMsg.index}]`)) });
  }

  // where we left off
  const users = work.filter((m) => m.role === 'user');
  const lastUser = users[users.length - 1];
  let nextStep = { text: '', confidence: 'low' };
  if (lastUser && lastUser !== a.instr) {
    const text = (opts.overrides && opts.overrides.nextStep) || clip(stripMarkdown(lastUser.markdown) || '(no text, only an attachment)', Math.max(160, s(420)));
    const trivial = looksTrivial(lastUser.markdown);
    const prev = trivial ? users.filter((m) => m !== lastUser && m !== a.instr && !looksTrivial(m.markdown)).pop() : null;
    const status = lastMsg.role === 'assistant' ? 'The AI has answered it and is waiting for me.' : 'The AI has not answered it yet.';
    const lines = [`My last message [#${lastUser.index}]: "${text}"`];
    if (prev) lines.push(`My last request before that [#${prev.index}]: "${clip(stripMarkdown(prev.markdown), 260)}"`);
    lines.push(status);
    sections.push({ name: 'Where we left off / next step', md: bullets(lines) });
    nextStep = { text, confidence: trivial ? 'low' : lastMsg.role === 'assistant' && !/\?|\b(try|predict)\b/i.test(lastMsg.markdown.slice(-400)) ? 'medium' : 'high' };
  }

  return { sections, gaps, omittedExchanges, nextStep, goalText, whole, detail, style };
}

function assemble(a, p, sections, opts, scale) {
  const siteName = opts.siteName || 'Chat';
  const title = opts.title || makeTitle({ siteName, pageTitle: opts.pageTitle, messages: a.work });
  const scopeText = a.scope.type === 'from' ? `from message #${a.scope.index}` : 'whole chat';
  const head = [
    `# Context: ${title}`,
    `Source: ${siteName} · ${formatWhen(opts.createdAt || new Date().toISOString())} · ${scopeText} · ${a.all.length} messages read · ${p.label} size`,
  ].join('\n');
  const body = sections.map((x) => `## ${x.name}\n${x.md}`).join('\n\n');
  return { title, markdown: `${head}\n\n${body}\n`.replace(/\n{3,}/g, '\n\n') };
}

// messages: [{ index, role, markdown, attachments }]
// options: { scope: { type: 'all' } | { type: 'from', index }, preset, siteName, title, pageTitle,
//            standingInstructions, createdAt, warnings, overrides: { goal, nextStep } }
export function buildContext(options = {}) {
  const opts = options;
  const p = PRESETS[opts.preset] || PRESETS.balanced;
  const a = analyze(opts);
  if (!a.work.length) {
    const title = opts.title || makeTitle({ siteName: opts.siteName || 'Chat' });
    const markdown = `# Context: ${title}\n\nNothing to carry over: no messages were found.\n`;
    return { markdown, tokens: estimateTokens(markdown), title, quickCheck: { needed: true, reasons: ['No messages were found.'], goal: { text: '', confidence: 'low' }, nextStep: { text: '', confidence: 'low' } }, stats: { messages: 0 } };
  }
  const attempt = (scale) => {
    const r = render(a, p, scale, opts);
    const out = assemble(a, p, r.sections, opts, scale);
    return { r, out, scale, tokens: estimateTokens(out.markdown) };
  };
  let best = attempt(1);
  if (best.tokens > p.budget) {
    // Too long: keep less of everything until it fits.
    for (const scale of SCALES.slice(1)) {
      best = attempt(scale);
      if (best.tokens <= p.budget) break;
    }
  } else if (best.tokens < p.budget * 0.8) {
    // Plenty of room: keep more detail, up to the chosen size.
    for (const scale of SCALES_UP) {
      const next = attempt(scale);
      if (next.tokens > p.budget) break;
      best = next;
      if (best.tokens >= p.budget * 0.8) break;
    }
  }
  const { r, out, scale, tokens } = best;
  const reasons = [];
  if (r.goalText === '' || a.goal.confidence === 'low') reasons.push('The goal of the chat is not clear from the messages.');
  if (r.nextStep.confidence === 'low') reasons.push('The last message is short, so the next step is a guess.');
  const user = a.work.filter((m) => m.role === 'user').length;
  return {
    markdown: out.markdown,
    tokens,
    title: out.title,
    quickCheck: {
      needed: reasons.length > 0,
      reasons,
      goal: { text: r.goalText, confidence: a.goal.confidence },
      nextStep: r.nextStep,
    },
    stats: {
      messages: a.work.length, user, assistant: a.work.length - user,
      scope: a.scope, language: a.language, scale, overBudget: tokens > p.budget, budget: p.budget,
      whole: r.whole, instructions: !!a.instr, imported: !!a.importedMsg,
      omittedExchanges: r.omittedExchanges, sections: r.sections.map((x) => x.name),
    },
  };
}
