import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeTitle, topicFrom } from '../core/title.js';

test('uses the chat title the page already has', () => {
  assert.equal(makeTitle({ siteName: 'Claude', pageTitle: 'Context collector design', messages: [] }), 'Claude: Context collector design');
});

test('ignores generic page titles and uses the first thing you asked', () => {
  const messages = [{ role: 'user', markdown: 'Plan a four-day trip within a fixed budget' }];
  assert.equal(makeTitle({ siteName: 'ChatGPT', pageTitle: 'ChatGPT', messages }), 'ChatGPT: Plan a four-day trip within a fixed budget');
  assert.equal(makeTitle({ siteName: 'Gemini', pageTitle: 'New chat', messages }), 'Gemini: Plan a four-day trip within a fixed budget');
});

test('long topics are cut at a word and marked', () => {
  const t = topicFrom('Please help me write a very long and detailed project report about quality of work life for my college course');
  assert.ok(t.length <= 61);
  assert.ok(t.endsWith('…'));
  assert.ok(!t.includes('  '));
});

test('markdown symbols are removed from the topic', () => {
  assert.equal(topicFrom('## **Fix** the `login` bug'), 'Fix the login bug');
});

test('falls back to a plain title when there is nothing to use', () => {
  assert.equal(makeTitle({ siteName: 'Grok', pageTitle: '', messages: [] }), 'Grok chat');
});
