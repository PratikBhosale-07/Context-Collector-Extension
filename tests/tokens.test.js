import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateTokens } from '../core/tokens.js';

test('empty or non-text input is 0 tokens', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens(undefined), 0);
  assert.equal(estimateTokens(42), 0);
});

test('about four characters per token, rounded up', () => {
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens('abcde'), 2);
  assert.equal(estimateTokens('a'.repeat(400)), 100);
});
