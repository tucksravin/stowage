import { describe, expect, it } from 'vitest';
import { cell, CSV_COLUMNS, toCsv } from './csv';
import { household, item, settings, sorts } from './fixtures';
import { day, lb, money, num, r2, today } from './format';
import { DEFAULT_KINDS, kindId, kindLabel, kindsOf } from './kinds';
import { labelPrefix, labelSuggest } from './labels';
import { sortCtx } from './piles';
import { buildIndex } from './tree';
import { groupRows, line, listText, NOWHERE, visible, type Filter } from './view';

const ix = buildIndex(household());
const get = (id: string) => ix.byId.get(id)!;
const kinds = kindsOf({});
const idle = sortCtx([], {});
const all: Filter = { q: '', show: 'have', where: '', pile: '', sorting: false };

describe('formatting', () => {
  it('writes pounds to one place, and two under a pound', () => {
    expect(lb(12.34)).toBe('12.3 lb');
    expect(lb(0.126)).toBe('0.13 lb');
    expect(lb(0)).toBe('0 lb');
    expect(lb(1234.5)).toBe('1,234.5 lb');
  });
  it('writes money in whole dollars', () => expect(money(1234.4)).toBe('$1,234'));
  it('reads typed numbers', () => {
    expect(num('2.5')).toBe(2.5);
    expect(num('')).toBeNull();
    expect(num('abc')).toBeNull();
    expect(num(0)).toBe(0);
    expect(r2(0.1 + 0.2)).toBe(0.3);
  });
  it('gives the local day, not the UTC one', () => {
    expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(day('2026-03-04')).toBe('Mar 4, 2026');
    expect(day('nonsense')).toBe('');
    expect(day(null)).toBe('');
  });
});

describe('kinds', () => {
  it('starts from the default list', () => {
    expect(kinds).toEqual(DEFAULT_KINDS);
    expect(kindLabel(kinds, 'clothes')).toBe('Clothes');
    expect(kindLabel(kinds, 'nope')).toBeNull();
    expect(kindLabel(kinds, null)).toBeNull();
  });
  it('uses the saved list when there is one, less repeats and blanks', () => {
    const k = kindsOf({ kinds: [{ id: 'a', label: 'Art' }, { id: 'a', label: 'Again' }, { id: 'b', label: ' ' }] });
    expect(k).toEqual([{ id: 'a', label: 'Art' }]);
  });
  it('makes an id for a new kind that is not taken', () => {
    expect(kindId('Art & craft', [])).toBe('art-craft');
    expect(kindId('Other', ['other', 'other-2'])).toBe('other-3');
    expect(kindId('!!!', [])).toBe('kind');
  });
});

describe('box labels', () => {
  const s = settings();
  it('takes the prefix from the destination the box sits in, else B-', () => {
    expect(labelPrefix(ix, s, 'unit')).toBe('S-');
    expect(labelPrefix(ix, s, 'box2')).toBe('S-');
    expect(labelPrefix(ix, s, 'cupboard')).toBe('B-');
    expect(labelPrefix(ix, s, null)).toBe('B-');
    expect(labelPrefix(ix, s, 'missing')).toBe('B-');
    expect(labelPrefix(ix, {}, 'unit')).toBe('B-');
  });
  it('suggests one more than the highest number in use, two digits at least', () => {
    expect(labelSuggest(ix, s, 'cupboard')).toBe('B-02');
    expect(labelSuggest(ix, s, 'unit')).toBe('S-04');
    expect(labelSuggest(ix, s, 'boat')).toBe('A-01');
  });
  it('is not thrown by labels that only start alike', () => {
    const x = buildIndex([
      item('a', { type: 'box', label: 'B-12' }),
      item('b', { type: 'box', label: 'B-spare' }),
      item('c', { type: 'box', label: 'BX-40' }),
      item('d', { type: 'thing', label: 'B-99' }),
      item('e', { type: 'box', label: 'B-100' }),
    ]);
    expect(labelSuggest(x, {}, null)).toBe('B-101');
  });
});

describe('the list', () => {
  it('shows what is here by default, and gone and lent on request', () => {
    const have = visible(ix, kinds, idle, all).map((i) => i.id);
    expect(have).toContain('coat');
    expect(have).not.toContain('drill');
    expect(have).not.toContain('box1');
    expect(visible(ix, kinds, idle, { ...all, show: 'gone' }).map((i) => i.id).sort()).toEqual(['chair', 'drill']);
    expect(visible(ix, kinds, idle, { ...all, show: 'all' })).toHaveLength(11);
  });

  it('finds by name, note, kind, box label and place', () => {
    const find = (q: string) => visible(ix, kinds, idle, { ...all, q }).map((i) => i.id).sort();
    expect(find('KETTLE')).toEqual(['kettle']);
    expect(find('b-01')).toEqual(['boots', 'coat', 'scarf']);
    expect(find('electronics')).toEqual(['hdmi', 'hub']);
    expect(find('cupboard')).toEqual(['boots', 'coat', 'fuses', 'scarf']);
    expect(find('zzz')).toEqual([]);
  });

  it('narrows to a place and everything inside it, or to things with no place', () => {
    expect(visible(ix, kinds, idle, { ...all, where: 'flat' }).map((i) => i.id).sort()).toEqual(['boots', 'coat', 'fuses', 'kettle', 'scarf']);
    expect(visible(ix, kinds, idle, { ...all, where: NOWHERE }).map((i) => i.id)).toEqual(['lamp']);
  });

  it('groups by where, lists empty places, and puts "not placed" last', () => {
    const g = groupRows(ix, kinds, idle, all, 'where', visible(ix, kinds, idle, all));
    expect(g.map((x) => x.title)).toEqual([
      'Boat', 'Flat', 'Flat › Hall cupboard', 'Flat › Hall cupboard › B-01 · Winter clothes', 'Storage unit',
      'Storage unit › S-03 · Cables', 'Not placed yet',
    ]);
    expect(g.find((x) => x.key === 'unit')!.rows).toEqual([]);
    expect(g.find((x) => x.key === 'box1')!.rows.map((i) => i.name)).toEqual(['Hiking boots', 'Scarves', 'Wool coat']);
  });

  it('drops empty groups while searching', () => {
    const f = { ...all, q: 'kettle' };
    expect(groupRows(ix, kinds, idle, f, 'where', visible(ix, kinds, idle, f)).map((x) => x.title)).toEqual(['Flat']);
  });

  it('groups by kind with "no kind" last', () => {
    const rows = [...visible(ix, kinds, idle, all), item('x', { name: 'Mystery' })];
    const g = groupRows(ix, kinds, idle, all, 'kind', rows);
    expect(g.at(-1)!.title).toBe('No kind given');
    expect(g[0]!.title).toBe('Clothes');
  });

  it('groups by pile in pile order during a sort', () => {
    const ctx = sortCtx(sorts(), settings());
    const rows = [
      item('a', { sort: { id: 's1', pile: 'sell', doneAt: null } }),
      item('b', { sort: { id: 's1', pile: 'boat', doneAt: 'x' } }),
      item('c', { name: 'a', sort: { id: 's1', pile: 'boat', doneAt: null } }),
      item('d'),
    ];
    const x = buildIndex(rows);
    const f = { ...all, sorting: true };
    const g = groupRows(x, kinds, ctx, f, 'pile', visible(x, kinds, ctx, f));
    expect(g.map((y) => y.key)).toEqual(['boat', 'sell', 'undecided']);
    expect(g[0]!.rows.map((i) => i.id)).toEqual(['c', 'b']);
    expect(visible(x, kinds, ctx, { ...f, pile: 'sell' }).map((i) => i.id)).toEqual(['a']);
  });

  it('orders by name alone outside the sort view, even while a sort is running', () => {
    const ctx = sortCtx(sorts(), settings());
    const rows = [item('b', { name: 'Anvil', sort: { id: 's1', pile: 'boat', doneAt: 'x' } }), item('c', { name: 'Bucket' })];
    const x = buildIndex(rows);
    expect(groupRows(x, kinds, ctx, all, 'where', rows)[0]!.rows.map((i) => i.name)).toEqual(['Anvil', 'Bucket']);
    expect(groupRows(x, kinds, ctx, { ...all, sorting: true }, 'where', rows)[0]!.rows.map((i) => i.name)).toEqual(['Bucket', 'Anvil']);
  });

  it('writes a row as a line of text', () => {
    expect(line(ix, get('scarf'))).toBe('- Scarves (3, Flat › Hall cupboard › B-01 · Winter clothes, 1.5 lb)');
    expect(line(ix, get('coat'))).toBe('- Wool coat (Flat › Hall cupboard › B-01 · Winter clothes, $60, 4 lb)');
    expect(line(ix, get('chair'))).toBe('- Folding chair (Flat, 6 lb, sold Dec 20, 2025)');
    const text = listText(ix, groupRows(ix, kinds, idle, all, 'where', [get('kettle'), get('lamp')]));
    expect(text).toBe('FLAT\n- Kettle (Flat, $10, 2.5 lb)\n\nNOT PLACED YET\n- Desk lamp (Not placed yet)');
  });
});

describe('CSV', () => {
  it('quotes commas, quotes and line breaks', () => {
    expect(cell('a,b')).toBe('"a,b"');
    expect(cell('say "hi"')).toBe('"say ""hi"""');
    expect(cell('two\nlines')).toBe('"two\nlines"');
    expect(cell(null)).toBe('');
    expect(cell(0)).toBe('0');
  });

  it('disarms text a spreadsheet would run as a formula, and leaves numbers alone', () => {
    expect(cell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(cell('+1')).toBe("'+1");
    expect(cell('-5 screws')).toBe("'-5 screws");
    expect(cell('@x')).toBe("'@x");
    expect(cell(-5)).toBe('-5');
  });

  it('has a header and one row for every record, places and boxes included', () => {
    const lines = toCsv(ix, kinds).trimEnd().split('\n');
    expect(lines[0]).toBe(CSV_COLUMNS.join(','));
    expect(lines).toHaveLength(ix.items.length + 1);
    for (const l of lines) expect(l.split(',').length).toBeGreaterThanOrEqual(CSV_COLUMNS.length);
  });

  it('writes a thing’s row in full', () => {
    const row = toCsv(ix, kinds).split('\n').find((l) => l.startsWith('chair,'))!;
    expect(row).toBe('chair,Folding chair,thing,,Flat,,Furniture,1,,6,,,,,,,,,gone,sold,2025-12-20,15,,,,,2026-01-10,2026-01-10,');
  });

  it('leaves the count empty for a box, and shows its label and how it travels', () => {
    const row = toCsv(ix, kinds).split('\n').find((l) => l.startsWith('box2,'))!;
    expect(row).toBe('box2,Cables,box,S-03,Storage unit,,,,,1,,18,,,,,,,have,,,,,,,post,2026-01-10,2026-01-10,');
  });
});
