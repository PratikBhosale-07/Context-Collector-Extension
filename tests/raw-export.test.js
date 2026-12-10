import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRawMarkdown, demoteHeadings } from '../core/raw-export.js';

const messages = [
  { index: 1, role: 'user', markdown: 'Hello there', attachments: [{ kind: 'image', label: 'diagram.png' }] },
  { index: 2, role: 'assistant', markdown: '# Answer\n\nSome text\n\n```js\n# not a heading\n```', attachments: [] },
];

test('transcript has numbered messages and the attachment note', () => {
  const md = buildRawMarkdown({ title: 'Claude: Hello', siteName: 'Claude', createdAt: '2026-12-05T09:00:00.000Z', messages });
  assert.match(md, /^# Chat transcript: Claude: Hello\n/);
  assert.match(md, /Source: Claude · .* · 2 messages \(raw, not shortened\)/);
  assert.match(md, /## User \[#1\]\n\nHello there/);
  assert.match(md, /_Attached: image "diagram.png"_/);
  assert.match(md, /## AI \[#2\]/);
});

test('headings inside a message move down so they do not look like message headings', () => {
  assert.equal(demoteHeadings('# A\n## B\ntext'), '### A\n#### B\ntext');
  assert.equal(demoteHeadings('###### Deep'), '###### Deep');
});

test('lines inside code fences are never changed', () => {
  assert.equal(demoteHeadings('```\n# comment\n```'), '```\n# comment\n```');
});

test('warnings are listed under the title', () => {
  const md = buildRawMarkdown({ title: 'T', siteName: 'Claude', createdAt: '2026-12-05T09:00:00.000Z', messages, warnings: ['Some messages may have been skipped while scrolling.'] });
  assert.match(md, /Note: Some messages may have been skipped while scrolling\./);
});
