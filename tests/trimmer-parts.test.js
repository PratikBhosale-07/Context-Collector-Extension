import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitSentences, stripMarkdown, rankSentences, clip, jaccard } from '../core/trimmer/text.js';
import { classify, detectLanguage, looksTrivial } from '../core/trimmer/patterns.js';
import { extractCodeBlocks, withoutCode, headingLines, sections, splitUnits } from '../core/trimmer/blocks.js';
import { collectCode, latestVersions } from '../core/trimmer/code-tracker.js';
import { truncateMarkdown, outlineMarkdown, truncateCode } from '../core/trimmer/render.js';
import { isBrief, parseBrief } from '../core/trimmer/brief.js';
import { analyzeStyle } from '../core/trimmer/style.js';
import { estimateTokens } from '../core/tokens.js';

test('sentences: splits at full stops but not at abbreviations or decimals', () => {
  const s = splitSentences('Use a filter, e.g. a bandpass at 0.5 Hz. Then check the result. Done!');
  assert.deepEqual(s, ['Use a filter, e.g. a bandpass at 0.5 Hz.', 'Then check the result.', 'Done!']);
});

test('sentences: each list item is its own sentence', () => {
  assert.deepEqual(splitSentences(stripMarkdown('- First point\n- Second point')), ['First point', 'Second point']);
});

test('markdown clean-up keeps words, drops code and formatting marks', () => {
  const plain = stripMarkdown('# Title\n**Bold** and `code` text\n```js\nconst x = 1;\n```\n[link](https://a.b) [#4]');
  assert.ok(plain.includes('Bold and code text'));
  assert.ok(!plain.includes('const x'));
  assert.ok(plain.includes('link') && !plain.includes('https'));
  assert.ok(!plain.includes('[#4]'));
});

test('ranking: a sentence repeated in spirit scores above an unrelated one', () => {
  const sents = [
    'The report needs five chapters about work life.',
    'Chapter three holds the survey results for the report.',
    'The survey results go into chapter three of the report.',
    'Bananas are yellow.',
  ];
  const r = rankSentences(sents);
  assert.ok(r[1] > r[3] && r[2] > r[3]);
  assert.equal(Math.max(...r), 1);
});

test('clip cuts at a word and adds an ellipsis', () => {
  assert.equal(clip('one two three four five six', 15), 'one two three…');
  assert.equal(clip('short', 15), 'short');
});

test('jaccard: same words are 1, unrelated are 0', () => {
  assert.equal(jaccard('use postgres database', 'database postgres use'), 1);
  assert.equal(jaccard('apples oranges', 'trains planes'), 0);
});

test('phrases (English): decisions, constraints, rejections and requests are recognised', () => {
  assert.ok(classify("Let's go with PostgreSQL for the database.").decision);
  assert.ok(classify('It must not use any external libraries.').constraint);
  assert.ok(classify("That didn't work on my laptop.").rejected);
  assert.ok(classify('Can you help me write a script?').request);
  assert.ok(classify('Because it is cheaper.').reason);
  assert.ok(classify('Which one should we pick?').question);
  assert.equal(classify('The sky is blue today.').decision, 0);
});

test('phrases (Hinglish): common spellings are recognised', () => {
  assert.ok(classify('Chalo isko final karo.').decision);
  assert.ok(classify('Yahi final rakho.').decision);
  assert.ok(classify('Report mein sirf 5 chapters chahiye, zyada nahi karna.').constraint);
  assert.ok(classify('Yeh nahin karna, mat karo.').constraint);
  assert.ok(classify('Yeh wala outline nahi chala.').rejected);
  assert.ok(classify('Yeh nhi chala yaar.').rejected);
  assert.ok(classify('Mujhe ek report chahiye banana hai.').request);
  assert.ok(classify('Please batao kaise karna hai.').request);
});

test('language: detects Hinglish, Devanagari and plain English', () => {
  assert.equal(detectLanguage('Mujhe ek report banana hai, kaise karna chahiye? Yeh nahi chala aur bhi kuch batao.').hinglish, true);
  assert.equal(detectLanguage('I want a report about work life. Please explain the steps for me today.').hinglish, false);
  assert.equal(detectLanguage('मुझे एक रिपोर्ट बनानी है जो कर्मचारियों के जीवन की गुणवत्ता पर आधारित हो और सरल हो').devanagari, true);
});

test('trivial messages are noticed', () => {
  assert.ok(looksTrivial('ok'));
  assert.ok(looksTrivial('Thanks!'));
  assert.ok(looksTrivial('theek hai'));
  assert.ok(!looksTrivial('Now add a dry-run option that only prints the names'));
});

test('code blocks: found with language, also when the fence is longer', () => {
  const md = 'Text\n```python\nprint(1)\n```\nMore\n````md\n```js\ninner\n```\n````\nEnd';
  const blocks = extractCodeBlocks(md);
  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].lang, 'python');
  assert.equal(blocks[1].text, '```js\ninner\n```');
  assert.ok(!withoutCode(md).includes('print'));
});

test('headings and sections are read outside code only', () => {
  const md = 'Intro\n# One\nA\n```\n# not a heading\n```\n## Two\nB';
  assert.deepEqual(headingLines(md).map((h) => h.text), ['One', 'Two']);
  const s = sections(md);
  assert.equal(s.length, 3);
  assert.ok(s[1].body.includes('# not a heading'));
});

test('units: a code block is never split', () => {
  const units = splitUnits('Para one\n\n```\na\n\nb\n```\n\nPara two');
  assert.deepEqual(units.map((u) => u.type), ['text', 'code', 'text']);
  assert.ok(units[1].text.includes('a\n\nb'));
});

test('latest code: groups similar versions, keeps the newest, lists what it replaced', () => {
  const v = (tag) => ({ index: 0, role: 'assistant', markdown: '```python\nimport os\ndef rename_all(folder):\n    for name in os.listdir(folder):\n        path = os.path.join(folder, name)\n        os.rename(path, path + "' + tag + '")\n        print(name)\n```' });
  const msgs = [{ ...v('a'), index: 2 }, { ...v('b'), index: 4 }, { ...v('c'), index: 6 }];
  const picks = latestVersions(collectCode(msgs), 2);
  assert.equal(picks.length, 1);
  assert.equal(picks[0].block.msg, 6);
  assert.deepEqual(picks[0].replaced, [2, 4]);
});

test('latest code: short snippets are ignored', () => {
  assert.equal(collectCode([{ index: 1, role: 'assistant', markdown: '```\nint a, b;\n```' }]).length, 0);
});

test('truncate: keeps the start and the ending question, and closes cut code blocks', () => {
  const body = 'Start of the answer.\n\n' + Array.from({ length: 40 }, (_, i) => `Paragraph ${i} with some filler words to take up space.`).join('\n\n') + '\n\nDo you want me to continue?';
  const cut = truncateMarkdown(body, 120);
  assert.ok(cut.shortened);
  assert.ok(cut.text.startsWith('Start of the answer.'));
  assert.ok(cut.text.endsWith('Do you want me to continue?'));
  assert.ok(cut.text.includes('[... shortened ...]'));
  assert.ok(estimateTokens(cut.text) < 200);
  const big = '```js\n' + Array.from({ length: 200 }, (_, i) => `line${i}();`).join('\n') + '\n```';
  const cutCode = truncateMarkdown('Intro\n\n' + big, 100).text;
  assert.equal((cutCode.match(/```/g) || []).length % 2, 0);
});

test('truncate: short text is returned unchanged', () => {
  assert.deepEqual(truncateMarkdown('Short.', 100), { text: 'Short.', shortened: false });
});

test('truncate code: leaves a note with the number of lines left out', () => {
  const code = Array.from({ length: 50 }, (_, i) => `x${i}`).join('\n');
  const cut = truncateCode(code, 20);
  assert.equal(cut.omitted, 30);
  assert.ok(cut.text.includes('30 lines left out'));
});

test('outline: every heading is kept with its first sentence; too few headings returns null', () => {
  const md = Array.from({ length: 6 }, (_, i) => `## Part ${i}\nFirst sentence of part ${i}. A second sentence that is dropped.`).join('\n\n') + '\n\nFinal question for you?';
  const out = outlineMarkdown(md, 200);
  for (let i = 0; i < 6; i++) assert.ok(out.text.includes(`Part ${i}`));
  assert.ok((out.text.match(/dropped\./g) || []).length <= 1); // only the last section keeps more than its first sentence
  assert.equal(outlineMarkdown('## One\ntext\n## Two\ntext', 100), null);
});

test('briefs: recognised, and message numbers are removed when read', () => {
  const brief = '# Context: Claude: Photos\nSource: Claude\n\n## How to respond\n1. First reply.\n\n## Goal\nRename photos by date. [#1]\n\n## Decisions made (with reasons)\n- Use datetime [#3]\n- Keep extension [#5]\n';
  assert.ok(isBrief(brief));
  assert.ok(!isBrief('Just a normal message'));
  const parsed = parseBrief(brief);
  assert.equal(parsed.title, 'Claude: Photos');
  assert.deepEqual(parsed.sections.goal, ['Rename photos by date.']);
  assert.deepEqual(parsed.sections['decisions made'], ['Use datetime', 'Keep extension']);
});

test('style: measures length, structure and a repeated heading pattern', () => {
  const reply = (i) => `## Step ${i}: Do the thing\nYou can try this. For example, think of a box. It's easy!\n\n- one\n- two\n- three\n\nCan you try it yourself?`;
  const { lines, facts } = analyzeStyle([1, 2, 3, 4].map((i) => ({ index: i, role: 'assistant', markdown: reply(i) })));
  assert.ok(facts.headings === 1 && facts.bullets === 1);
  assert.ok(lines.some((l) => l.startsWith('Uses headings')));
  assert.ok(lines.some((l) => l.includes('Section headings follow one pattern')));
  assert.ok(lines.some((l) => l.includes('Tone') && l.includes('speaks to you directly')));
  assert.ok(lines.some((l) => l.includes('ends by asking')));
});
