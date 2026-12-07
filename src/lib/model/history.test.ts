import { describe, expect, it } from 'vitest';
import { settings } from './fixtures';
import { byDay, historyOf, logLine } from './history';
import { addKind, kindCounts, kindsOf, removeKind, renameKind } from './kinds';
import { pilesOf } from './piles';
import type { LogEntry } from './types';

const piles = pilesOf(settings());

describe('the history, in words', () => {
  it('says what happened for every kind of row', () => {
    expect(logLine({ what: 'moved', from: 'Flat', to: 'Boat' }, piles)).toBe('Moved from Flat to Boat');
    expect(logLine({ what: 'gone', from: 'have', to: 'sold' }, piles)).toBe('Sold');
    expect(logLine({ what: 'gone', from: 'have', to: 'tossed' }, piles)).toBe('Tossed');
    expect(logLine({ what: 'lent', from: 'have', to: 'lent' }, piles)).toBe('Lent out');
    expect(logLine({ what: 'back', from: 'lent', to: 'have' }, piles)).toBe('Back (was lent out)');
    expect(logLine({ what: 'back' }, piles)).toBe('Back');
    expect(logLine({ what: 'qty', from: '12', to: '11' }, piles)).toBe('Count 12 to 11');
    expect(logLine({ what: 'split', from: '12', to: '7', note: '5 to Boat' }, piles)).toBe('Split off 5 to Boat (count 12 to 7)');
    expect(logLine({ what: 'done', to: 'packed' }, piles)).toBe('Marked packed');
    expect(logLine({ what: 'undone' }, piles)).toBe('Done mark taken back');
    expect(logLine({ what: 'deleted' }, piles)).toBe('Deleted');
  });

  it('names piles by what the user calls them, and falls back to the id', () => {
    expect(logLine({ what: 'decided', from: 'undecided', to: 'storage' }, piles)).toBe('Pile: Storage (was Not sorted yet)');
    expect(logLine({ what: 'decided', from: 'sell', to: 'old-garage' }, piles)).toBe('Pile: old-garage (was Sell)');
  });

  it('groups rows by local day, keeping their order', () => {
    const row = (id: string, at: Date): LogEntry => ({ id, itemId: 'a', name: 'Kettle', what: 'qty', at: at.toISOString() });
    const days = byDay([row('1', new Date(2026, 2, 4, 23, 50)), row('2', new Date(2026, 2, 4, 0, 5)), row('3', new Date(2026, 2, 3, 12, 0))]);
    expect(days.map((d) => [d.day, d.rows.map((r) => r.id)])).toEqual([['2026-03-04', ['1', '2']], ['2026-03-03', ['3']]]);
    expect(byDay([])).toEqual([]);
  });
});

describe('changing the kinds list', () => {
  const kinds = kindsOf({});

  it('adds a kind with an id of its own', () => {
    const next = addKind(kinds, ' Art supplies ')!;
    expect(next.at(-1)).toEqual({ id: 'art-supplies', label: 'Art supplies' });
    expect(next).toHaveLength(kinds.length + 1);
  });

  it('refuses a blank label or one already there, whatever the capitals', () => {
    expect(addKind(kinds, '  ')).toBeNull();
    expect(addKind(kinds, 'clothes')).toBeNull();
  });

  it('renames without changing the id, so things of that kind follow', () => {
    expect(renameKind(kinds, 'games', 'Board games')!.find((k) => k.id === 'games')!.label).toBe('Board games');
    expect(renameKind(kinds, 'games', 'Clothes')).toBeNull();
    expect(renameKind(kinds, 'games', 'Games')).toBeNull();
    expect(renameKind(kinds, 'nope', 'X')).toBeNull();
    expect(renameKind(kinds, 'games', 'games')!.find((k) => k.id === 'games')!.label).toBe('games');
  });

  it('removes a kind, but never the last one', () => {
    expect(removeKind(kinds, 'games')!.some((k) => k.id === 'games')).toBe(false);
    expect(removeKind(kinds, 'nope')).toBeNull();
    expect(removeKind([{ id: 'a', label: 'A' }], 'a')).toBeNull();
  });

  it('counts how many records use each kind', () => {
    const m = kindCounts([{ category: 'a' }, { category: 'a' }, { category: null }, {}, { category: 'b' }]);
    expect([m.get('a'), m.get('b'), m.get('c')]).toEqual([2, 1, undefined]);
  });
});

describe('the history of a record that took others in', () => {
  const row = (id: string, itemId: string, over: Partial<LogEntry> = {}): LogEntry => ({ id, itemId, name: itemId, what: 'qty', at: '2026-03-01T10:00:00Z', ...over });

  it('says a merge in words', () => {
    expect(logLine({ what: 'merged', from: 'b', note: 'Blue kettle' }, piles)).toBe('Merged in "Blue kettle"');
    expect(logLine({ what: 'merged', from: 'b' }, piles)).toBe('Merged in another record');
  });

  it('is its own rows and the rows of every record merged into it, in the order given', () => {
    const rows = [row('1', 'a'), row('2', 'b'), row('3', 'c'), row('4', 'a', { what: 'merged', from: 'b', note: 'Blue kettle' }), row('5', 'b', { what: 'moved' })];
    expect(historyOf(rows, 'a').map((r) => r.id)).toEqual(['1', '2', '4', '5']);
    expect(historyOf(rows, 'b').map((r) => r.id)).toEqual(['2', '5']);
    expect(historyOf(rows, 'nope')).toEqual([]);
  });

  it('follows a merge of a merge, whichever order the rows come in, and stops at a loop', () => {
    const rows = [row('1', 'c'), row('2', 'b', { what: 'merged', from: 'c' }), row('3', 'a', { what: 'merged', from: 'b' }), row('4', 'c', { what: 'merged', from: 'a' }), row('5', 'd')];
    expect(historyOf(rows, 'a').map((r) => r.id)).toEqual(['1', '2', '3', '4']);
    expect(historyOf([...rows].reverse(), 'a').map((r) => r.id)).toEqual(['4', '3', '2', '1']);
  });
});
