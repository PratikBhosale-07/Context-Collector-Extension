import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_HISTORY, makeEntry, addEntry, renameEntry, deleteEntry, cleanTitle } from '../core/history.js';

const at = (n) => new Date(Date.UTC(2026, 11, 1, 0, n));
const entry = (n, extra = {}) => makeEntry({ title: `Entry ${n}`, markdown: 'x'.repeat(40), now: at(n), id: `id${n}`, ...extra });

test('makeEntry fills the fields and estimates tokens', () => {
  const e = entry(1, { site: 'Claude' });
  assert.equal(e.id, 'id1');
  assert.equal(e.title, 'Entry 1');
  assert.equal(e.site, 'Claude');
  assert.equal(e.tokens, 10);
  assert.equal(e.createdAt, at(1).toISOString());
});

test('an empty title becomes a readable default', () => {
  assert.equal(makeEntry({ title: '   ', markdown: 'a' }).title, 'Untitled context');
});

test('titles are tidied and limited to 120 characters', () => {
  assert.equal(cleanTitle('  many   spaces \n here '), 'many spaces here');
  assert.equal(cleanTitle('a'.repeat(300)).length, 120);
});

test('the newest entry goes first', () => {
  let list = [];
  list = addEntry(list, entry(1));
  list = addEntry(list, entry(2));
  assert.deepEqual(list.map((e) => e.id), ['id2', 'id1']);
});

test('only the last 10 entries are kept, the oldest is dropped', () => {
  let list = [];
  for (let n = 1; n <= 12; n++) list = addEntry(list, entry(n));
  assert.equal(list.length, MAX_HISTORY);
  assert.equal(list[0].id, 'id12');
  assert.equal(list[list.length - 1].id, 'id3');
  assert.ok(!list.some((e) => e.id === 'id1' || e.id === 'id2'));
});

test('adding an entry with an existing id replaces it instead of duplicating', () => {
  let list = addEntry([], entry(1));
  list = addEntry(list, entry(2));
  list = addEntry(list, { ...entry(1), title: 'Updated' });
  assert.equal(list.length, 2);
  assert.equal(list[0].title, 'Updated');
});

test('rename changes only the chosen entry and ignores empty titles', () => {
  const list = [entry(1), entry(2)];
  const renamed = renameEntry(list, 'id2', '  New name ');
  assert.equal(renamed[1].title, 'New name');
  assert.equal(renamed[0].title, 'Entry 1');
  assert.equal(renameEntry(list, 'id2', '   '), list);
});

test('delete removes only the chosen entry', () => {
  const list = [entry(1), entry(2), entry(3)];
  assert.deepEqual(deleteEntry(list, 'id2').map((e) => e.id), ['id1', 'id3']);
  assert.equal(deleteEntry(list, 'missing').length, 3);
});

test('functions do not change the list they are given', () => {
  const list = [entry(1)];
  const frozen = Object.freeze([...list]);
  addEntry(frozen, entry(2));
  renameEntry(frozen, 'id1', 'Other');
  deleteEntry(frozen, 'id1');
  assert.equal(list[0].title, 'Entry 1');
});
