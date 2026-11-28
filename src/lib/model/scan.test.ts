import { describe, expect, it } from 'vitest';
import { DEFAULT_KINDS } from './kinds';
import { cleanRow, cleanRows, MAX_SCAN_PHOTOS, rowItem, scanPrompt, type ScanRow } from './scan';
import type { Kind } from './types';

const KINDS: Kind[] = [{ id: 'kitchen', label: 'Kitchen' }, { id: 'tools', label: 'Tools' }];
const raw = (over: Record<string, unknown> = {}) => ({ name: 'Cordless drill', type: 'thing', kind: 'tools', qty: 1, unit: 'each', lbEach: 3.5, sellsForUsd: 40, notes: 'one battery', photo: 1, ...over });

describe('scanPrompt', () => {
  it('lists the user’s own kinds, and nothing about any one person', () => {
    const p = scanPrompt(1, KINDS);
    expect(p).toContain('kitchen (Kitchen), tools (Tools)');
    expect(p).toContain('The image is a photo');
    expect(scanPrompt(3, KINDS)).toContain('The 3 images are photos');
  });
  it('is the same text every time for the same kinds', () => {
    expect(scanPrompt(2, [...DEFAULT_KINDS])).toBe(scanPrompt(2, [...DEFAULT_KINDS]));
  });
  it('allows four photos', () => expect(MAX_SCAN_PHOTOS).toBe(4));
});

describe('cleanRow', () => {
  it('keeps a good row, ticked, with the photo counted from nought', () => {
    expect(cleanRow(raw(), 2, KINDS)).toEqual({ on: true, name: 'Cordless drill', type: 'thing', kind: 'tools', qty: 1, unit: '', lbEach: 3.5, sells: 40, notes: 'one battery', photo: 0 });
  });
  it('drops what is not a row or has no name', () => {
    for (const bad of [null, 'drill', 7, [], {}, raw({ name: '   ' }), raw({ name: null })]) expect(cleanRow(bad, 1, KINDS)).toBeNull();
  });
  it('trims and cuts long text', () => {
    const r = cleanRow(raw({ name: '  ' + 'x'.repeat(200), notes: 'n'.repeat(500) }), 1, KINDS)!;
    expect(r.name).toHaveLength(80);
    expect(r.notes).toHaveLength(200);
  });
  it('takes only "part" as a part', () => {
    expect(cleanRow(raw({ type: 'part' }), 1, KINDS)!.type).toBe('part');
    for (const t of ['box', 'place', 'PART', undefined, 3]) expect(cleanRow(raw({ type: t }), 1, KINDS)!.type).toBe('thing');
  });
  it('keeps a kind only if it is on the user’s list', () => {
    expect(cleanRow(raw({ kind: 'kitchen' }), 1, KINDS)!.kind).toBe('kitchen');
    for (const k of ['tools-power', 'Kitchen', '', null, 5]) expect(cleanRow(raw({ kind: k }), 1, KINDS)!.kind).toBe('');
  });
  it('reads numbers, rounds to two places, and treats nonsense as not given', () => {
    expect(cleanRow(raw({ qty: '3', lbEach: '0.456', sellsForUsd: 12.999 }), 1, KINDS)).toMatchObject({ qty: 3, lbEach: 0.46, sells: 13 });
    expect(cleanRow(raw({ qty: null, lbEach: null, sellsForUsd: '' }), 1, KINDS)).toMatchObject({ qty: 1, lbEach: null, sells: null });
    expect(cleanRow(raw({ qty: -2, lbEach: -1, sellsForUsd: 'about ten' }), 1, KINDS)).toMatchObject({ qty: 1, lbEach: null, sells: null });
    expect(cleanRow(raw({ qty: Infinity, lbEach: NaN }), 1, KINDS)).toMatchObject({ qty: 1, lbEach: null });
    expect(cleanRow(raw({ qty: 0 }), 1, KINDS)!.qty).toBe(0);
  });
  it('drops "each" as a unit and cuts a long one', () => {
    expect(cleanRow(raw({ unit: ' ft ' }), 1, KINDS)!.unit).toBe('ft');
    expect(cleanRow(raw({ unit: 'a very long unit name' }), 1, KINDS)!.unit).toHaveLength(12);
    expect(cleanRow(raw({ unit: 7 }), 1, KINDS)!.unit).toBe('');
  });
  it('points at the first photo when the photo number is out of range', () => {
    expect(cleanRow(raw({ photo: 2 }), 2, KINDS)!.photo).toBe(1);
    for (const p of [0, 3, -1, 'two', null, 1.9]) expect(cleanRow(raw({ photo: p }), 2, KINDS)!.photo, String(p)).toBe(0);
  });
});

describe('cleanRows', () => {
  it('takes a list, or an object holding one, and at most 30 rows', () => {
    expect(cleanRows([raw(), null, raw({ name: '' })], 1, KINDS)).toHaveLength(1);
    expect(cleanRows({ rows: [raw()] }, 1, KINDS)).toHaveLength(1);
    expect(cleanRows({ items: [raw()] }, 1, KINDS)).toHaveLength(1);
    expect(cleanRows(Array.from({ length: 50 }, () => raw()), 1, KINDS)).toHaveLength(30);
    for (const bad of [null, 'text', 4, {}]) expect(cleanRows(bad, 1, KINDS)).toEqual([]);
  });
});

describe('rowItem', () => {
  const row: ScanRow = { on: true, name: ' Cordless drill ', type: 'thing', kind: 'tools', qty: 2, unit: '', lbEach: 3.5, sells: 40, notes: 'one battery', photo: 0 };
  it('makes a record marked as from a photo, with the weight a guess', () => {
    expect(rowItem(row, { where: 'garage', photoId: 'p1' })).toEqual({
      v: 2, name: 'Cordless drill', type: 'thing', in: 'garage', status: 'have', qty: 2, fromPhoto: true,
      category: 'tools', unitWeightLb: 3.5, weightIs: 'guess', resaleUsd: 40, notes: 'one battery', photos: ['p1'],
    });
  });
  it('writes only what was given', () => {
    const bare: ScanRow = { ...row, kind: '', lbEach: null, sells: null, notes: '', unit: 'ft', qty: null };
    expect(rowItem(bare, { where: null })).toEqual({ v: 2, name: 'Cordless drill', type: 'thing', in: null, status: 'have', qty: 1, unit: 'ft', fromPhoto: true });
  });
  it('puts it in a pile while sorting', () => {
    expect(rowItem(row, { where: null, sortId: 's1', pile: 'sell' }).sort).toEqual({ id: 's1', pile: 'sell', doneAt: null });
    expect(rowItem(row, { where: null, sortId: null, pile: 'sell' }).sort).toBeUndefined();
  });
});
