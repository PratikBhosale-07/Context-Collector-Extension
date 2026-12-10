import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildContext, PRESETS } from '../core/trimmer/index.js';
import { estimateTokens } from '../core/tokens.js';
import { codingChat, hinglishChat, longChat, msg } from './fixtures/chats.js';

const build = (messages, extra = {}) => buildContext({ messages, siteName: 'Claude', createdAt: '2026-12-05T10:00:00.000Z', ...extra });
const section = (md, name) => {
  const m = md.match(new RegExp(`## ${name.replace(/[()/]/g, '\\$&')}\\n([\\s\\S]*?)(?=\\n## |$)`));
  return m ? m[1].trim() : null;
};

test('brief: layout, header and numbered messages for a coding chat', () => {
  const r = build(codingChat, { preset: 'compact' });
  assert.match(r.markdown, /^# Context: Claude: I'm building a small Python script/);
  assert.match(r.markdown, /Source: Claude · .* · whole chat · 10 messages read · Compact size/);
  for (const name of ['How to respond', 'Goal', 'Constraints and preferences', 'Decisions made (with reasons)', 'Tried / rejected', 'Latest code / documents', 'Style guide', 'Recent messages', 'Open questions', 'Where we left off / next step']) {
    assert.notEqual(section(r.markdown, name), null, `missing section: ${name}`);
  }
  assert.match(section(r.markdown, 'Goal'), /renames my photos by date/);
  assert.match(r.markdown, /\[#\d+\]/);
});

test('brief: constraints, decisions and failures come from the right messages', () => {
  const r = build(codingChat, { preset: 'balanced' });
  assert.match(section(r.markdown, 'Constraints and preferences'), /must not use any external libraries/);
  assert.match(section(r.markdown, 'Constraints and preferences'), /keep a backup copy of the originals/);
  assert.match(section(r.markdown, 'Decisions made (with reasons)'), /use the datetime module/);
  assert.match(section(r.markdown, 'Tried / rejected'), /PermissionError/);
  // a sentence is listed once, and never repeats the goal
  const all = ['Constraints and preferences', 'Decisions made (with reasons)', 'Tried / rejected'].map((n) => section(r.markdown, n)).join('\n');
  assert.equal((all.match(/PermissionError/g) || []).length, 1);
});

test('brief: only the newest version of the code is kept, and says which it replaced', () => {
  const r = build(codingChat, { preset: 'balanced' });
  const code = section(r.markdown, 'Latest code / documents');
  assert.match(code, /version 5: dry run flag/);
  assert.ok(!code.includes('version 1'));
  assert.match(code, /From #10, replaces earlier versions in #2, #4, #6, #8/);
  assert.equal((r.markdown.match(/version 5: dry run flag/g) || []).length, 1); // not repeated in the message list
});

test('brief: the last question and the last request are easy to find', () => {
  const r = build(codingChat, { preset: 'balanced' });
  assert.match(section(r.markdown, 'Open questions'), /skip files that were already renamed\?/);
  assert.match(section(r.markdown, 'Where we left off / next step'), /My last message \[#9\]: "Now add a dry-run option/);
  assert.match(section(r.markdown, 'Where we left off / next step'), /waiting for me/);
  assert.equal(r.quickCheck.needed, false);
});

test('a very short last message makes the next step uncertain and asks for the earlier request', () => {
  const r = build([...codingChat, msg(11, 'user', 'ok')], { preset: 'balanced' });
  assert.equal(r.quickCheck.needed, true);
  assert.equal(r.quickCheck.nextStep.confidence, 'low');
  const left = section(r.markdown, 'Where we left off / next step');
  assert.match(left, /My last message \[#11\]: "ok"/);
  assert.match(left, /My last request before that \[#9\]/);
});

test('a small chat is kept whole instead of being summarised', () => {
  const r = build([msg(1, 'user', 'Plan a trip to Pune for two days.'), msg(2, 'assistant', 'Day one: Shaniwar Wada and a food walk. Day two: Sinhagad fort. Want hotel ideas?')], { preset: 'balanced' });
  assert.equal(r.stats.whole, true);
  assert.notEqual(section(r.markdown, 'Full conversation'), null);
  assert.equal(section(r.markdown, 'Earlier conversation (summary)'), null);
  assert.match(r.markdown, /Day one: Shaniwar Wada/);
});

test('sizes: every preset stays inside its budget on a long chat, and bigger sizes keep more', () => {
  const chat = longChat(80);
  const sizes = {};
  for (const preset of ['compact', 'balanced', 'detailed']) {
    const r = build(chat, { preset });
    sizes[preset] = r.tokens;
    assert.ok(r.tokens <= PRESETS[preset].budget, `${preset} used ${r.tokens} of ${PRESETS[preset].budget}`);
    assert.equal(r.tokens, estimateTokens(r.markdown));
    assert.match(section(r.markdown, 'Where we left off / next step'), /My last message/);
    assert.match(r.markdown, /## Goal\nWe are building a small web shop/);
  }
  assert.ok(sizes.compact < sizes.balanced && sizes.balanced < sizes.detailed, JSON.stringify(sizes));
  assert.ok(sizes.balanced < 0.2 * chat.reduce((n, m) => n + estimateTokens(m.markdown), 0), 'balanced should be far smaller than the chat');
});

test('long chat: decisions and failures from the middle are not lost', () => {
  const r = build(longChat(80), { preset: 'balanced' });
  assert.match(section(r.markdown, 'Decisions made (with reasons)'), /PostgreSQL/);
  assert.match(section(r.markdown, 'Tried / rejected'), /cache keeps returning old prices/);
  assert.match(r.markdown, /earlier exchanges are left out of the summary/);
});

test('from a message: that message onward is shown, the part before is summarised', () => {
  const r = build(longChat(20), { preset: 'balanced', scope: { type: 'from', index: 31 } });
  assert.match(r.markdown, /· from message #31 ·/);
  const detail = section(r.markdown, 'Messages from #31');
  assert.match(detail, /\*\*(AI|User) \[#31\]:\*\*/);
  assert.ok(!detail.includes('[#10]'));
  assert.notEqual(section(r.markdown, 'Earlier conversation (summary)'), null);
});

test('Hinglish chats: phrases are understood and the AI is told to answer in the same mix', () => {
  const r = build(hinglishChat, { preset: 'balanced' });
  assert.equal(r.stats.language.hinglish, true);
  assert.match(section(r.markdown, 'How to respond'), /same mix of Hindi/);
  assert.match(r.markdown, /sirf 5 chapters chahiye/);
  assert.match(r.markdown, /isko final karo/);
  assert.match(r.markdown, /nahi chala/);
  assert.match(r.markdown, /Language: a mix of Hindi/);
});

test('instructions given at the start are kept, once, and the goal comes from them', () => {
  const rules = `## Role\nAct as a patient teacher for beginners.\n\n## Objective\nYour objective is to teach me the logic step by step. Do not give the final answer.\n\n## Instructions\n${Array.from({ length: 40 }, (_, i) => `### Step ${i + 1}\nYou must explain step ${i + 1} in simple words and never skip the reasoning. Always check my understanding before moving on.`).join('\n\n')}\n\n## Notes\n1. Teach, don't just solve.\n2. Never jump straight to code.`;
  const chat = [msg(1, 'user', rules), msg(2, 'assistant', 'Understood. Share your first problem.'), msg(3, 'user', 'Here is problem one: add two numbers. Explain it please.'), msg(4, 'assistant', 'Sure. First, what does adding mean?')];
  const r = build(chat, { preset: 'compact' });
  assert.match(section(r.markdown, 'Goal'), /teach me the logic step by step/);
  const instr = section(r.markdown, 'Instructions I gave at the start of the chat');
  assert.match(instr, /Act as a patient teacher/);
  assert.match(instr, /Never jump straight to code/);
  assert.equal((r.markdown.match(/Act as a patient teacher/g) || []).length, 1);
  assert.ok(r.tokens <= PRESETS.compact.budget);
});

test('round trip: a pasted brief is built on, not shortened again', () => {
  const first = build(codingChat, { preset: 'balanced' });
  const second = build([
    msg(1, 'user', first.markdown),
    msg(2, 'assistant', 'Understood. The goal is the photo renaming script. Next I will add logging.'),
    msg(3, 'user', 'Please add logging so it writes every rename to a log file.'),
    msg(4, 'assistant', 'I added a log file named renames.log that records each rename. Should the log also include the time?'),
  ], { preset: 'balanced' });
  assert.equal(second.stats.imported, true);
  assert.match(section(second.markdown, 'Goal'), /renames my photos by date/);
  assert.ok(!section(second.markdown, 'Goal').includes('[#'));
  assert.match(section(second.markdown, 'Constraints and preferences'), /must not use any external libraries.*\(from the earlier chat\)/);
  assert.notEqual(section(second.markdown, 'Earlier conversation (summary)'), null);
  assert.equal((second.markdown.match(/## How to respond/g) || []).length, 1);
  assert.match(second.markdown, /add logging/);
});

test('standing instructions from settings are listed under constraints', () => {
  const r = build(codingChat, { preset: 'compact', standingInstructions: 'Answer in short paragraphs.\nExplain things simply.' });
  const c = section(r.markdown, 'Constraints and preferences');
  assert.match(c, /Answer in short paragraphs\. \(my standing instruction\)/);
  assert.match(c, /Explain things simply\./);
});

test('edited goal and next step from the quick check replace the detected ones', () => {
  const r = build(codingChat, { preset: 'balanced', overrides: { goal: 'Make a safe photo renamer', nextStep: 'Add logging next' } });
  assert.match(section(r.markdown, 'Goal'), /Make a safe photo renamer/);
  assert.match(section(r.markdown, 'Where we left off / next step'), /Add logging next/);
});

test('attachments are listed as things that could not be carried over', () => {
  const r = build([msg(1, 'user', 'Please review the attached report.', [{ kind: 'file', label: 'report.pdf' }]), msg(2, 'assistant', 'I have read it. The summary is on page two.')], { preset: 'compact' });
  assert.match(section(r.markdown, 'Known gaps'), /file "report.pdf" \[#1\]/);
  assert.match(section(r.markdown, 'Known gaps'), /Re-upload/);
});

test('a chat with only an attachment and no text still gets a goal guess and a quick check', () => {
  const r = build([msg(1, 'user', '', [{ kind: 'file', label: 'notes.ipynb' }]), msg(2, 'assistant', 'I looked at the notebook. It has three cells.')], { preset: 'compact' });
  assert.match(r.markdown, /Work with the attached notes\.ipynb/);
  assert.equal(r.quickCheck.needed, true);
});

test('no messages: says so instead of failing', () => {
  const r = build([]);
  assert.match(r.markdown, /Nothing to carry over/);
  assert.equal(r.quickCheck.needed, true);
});

test('read warnings are passed on under Known gaps', () => {
  const r = build(codingChat, { preset: 'compact', warnings: ['Some messages may have been skipped while scrolling.'] });
  assert.match(section(r.markdown, 'Known gaps'), /may have been skipped/);
});

test('speed: a 400-message chat is processed in well under three seconds', () => {
  const chat = longChat(200);
  const t0 = performance.now();
  const r = build(chat, { preset: 'detailed' });
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `took ${Math.round(ms)} ms`);
  assert.ok(r.tokens <= PRESETS.detailed.budget);
});

test('from a message on a short chat: still starts at that message, with the earlier part summarised', () => {
  const chat = [
    msg(1, 'user', 'Plan a trip to Pune for two days.'),
    msg(2, 'assistant', 'Day one: Shaniwar Wada and a food walk. Day two: Sinhagad fort.'),
    msg(3, 'user', 'Add a hotel near the station.'),
    msg(4, 'assistant', 'Hotel Sai Palace is close to the station and has good reviews.'),
  ];
  const r = build(chat, { preset: 'balanced', scope: { type: 'from', index: 3 } });
  assert.equal(r.stats.whole, false);
  assert.match(r.markdown, /· from message #3 ·/);
  const detail = section(r.markdown, 'Messages from #3');
  assert.match(detail, /Hotel Sai Palace/);
  assert.ok(!detail.includes('Shaniwar Wada'));
  assert.match(section(r.markdown, 'Earlier conversation (summary)'), /Pune/);
});
