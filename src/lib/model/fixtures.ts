// Invented example data for tests. Nobody's real things.

import type { Item, Settings, Sort } from './types';

const T = '2026-01-10T09:00:00.000Z';

export function item(id: string, over: Partial<Item> = {}): Item {
  return { id, v: 2, name: id, type: 'thing', in: null, status: 'have', createdAt: T, updatedAt: T, ...over };
}

/**
 * A flat with a hall cupboard and two boxes, a boat that things are being loaded onto,
 * and a storage unit that boxes are being sent to.
 */
export function household(): Item[] {
  return [
    item('flat', { name: 'Flat', type: 'place' }),
    item('cupboard', { name: 'Hall cupboard', type: 'place', in: 'flat' }),
    item('boat', { name: 'Boat', type: 'place' }),
    item('unit', { name: 'Storage unit', type: 'place' }),

    item('box1', { name: 'Winter clothes', type: 'box', in: 'cupboard', label: 'B-01', unitWeightLb: 2 }),
    item('box2', { name: 'Cables', type: 'box', in: 'unit', label: 'S-03', unitWeightLb: 1, packedWeightLb: 18, goesBy: 'post' }),

    item('coat', { name: 'Wool coat', in: 'box1', category: 'clothes', unitWeightLb: 4, weightIs: 'weighed', resaleUsd: 60 }),
    item('scarf', { name: 'Scarves', in: 'box1', category: 'clothes', qty: 3, unitWeightLb: 0.5, weightIs: 'guess' }),
    item('boots', { name: 'Hiking boots', in: 'box1', category: 'outdoor' }),
    item('hdmi', { name: 'HDMI cables', in: 'box2', category: 'electronics', qty: 4, unitWeightLb: 0.3 }),
    item('hub', { name: 'USB hub', in: 'box2', category: 'electronics' }),

    item('kettle', { name: 'Kettle', in: 'flat', category: 'kitchen', unitWeightLb: 2.5, resaleUsd: 10 }),
    item('fuses', { name: '10 A fuses', type: 'part', in: 'cupboard', category: 'hardware', qty: 12, unitWeightLb: 0.01 }),
    item('anchor', { name: 'Spare anchor', in: 'boat', category: 'vehicle', unitWeightLb: 22, weightIs: 'weighed' }),
    item('lamp', { name: 'Desk lamp', category: 'furniture' }),
    item('drill', { name: 'Cordless drill', in: 'flat', category: 'tools-power', status: 'lent', gone: { how: 'lent', on: '2026-01-05', priceUsd: null, to: 'a neighbour' }, unitWeightLb: 3.5 }),
    item('chair', { name: 'Folding chair', in: 'flat', category: 'furniture', status: 'gone', gone: { how: 'sold', on: '2025-12-20', priceUsd: 15, to: null }, unitWeightLb: 6 }),
  ];
}

export const settings = (): Settings => ({
  activeSort: 's1',
  destinations: [
    { id: 'boat', name: 'Boat', placeId: 'boat', limitLb: 400, fixedLb: 150, labelPrefix: 'A-', done: 'loaded' },
    { id: 'storage', name: 'Storage', placeId: 'unit', labelPrefix: 'S-', done: 'packed' },
  ],
});

export const sorts = (): Sort[] => [{ id: 's1', name: 'Moving aboard', startedAt: T }];
