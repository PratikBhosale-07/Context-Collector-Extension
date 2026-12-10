import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatTokens, fileNameFor } from '../shared/format.js';

test('token labels are readable', () => {
  assert.equal(formatTokens(0), '0 tokens');
  assert.equal(formatTokens(850), 'about 850 tokens');
  assert.equal(formatTokens(4200), 'about 4.2k tokens');
});

test('file names are safe and include the date', () => {
  assert.equal(fileNameFor('Claude: Context collector / design!', '2026-12-04T09:15:00.000Z'), 'claude-context-collector-design-2026-12-04.md');
  assert.equal(fileNameFor('', '2026-12-04T09:15:00.000Z'), 'context-2026-12-04.md');
  assert.equal(fileNameFor('???', 'not a date'), 'context.md');
});
