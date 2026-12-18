import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arPlacementOf, detectProductType, detectProductTypeFromParts, productTypeOf } from './productTypes.ts';

test('each product goes to its own place', () => {
  const cases: Record<string, string[]> = {
    Floor: [
      'Fridge', 'LG_Refrigerator_v2', 'DoubleDoorFridge', 'washing_machine', 'WashingMachine-01', 'Washer Dryer', 'Dishwasher', 'Pedestal Fan', 'Tower AC', 'Air Cooler', 'Gas range',
      'Modern Chair', 'Accent chair', 'Sofa', 'L-shaped Sofa', 'Dining Table', 'CoffeeTable', 'King bed', 'Wardrobe', 'TV stand', 'TV Unit 02', 'Microwave stand', 'Wall shelf', 'Bookshelf', 'Floor lamp',
    ],
    Wall: ['AC', 'Split_AC_1.5T', 'SplitAC', 'Daikin Air Conditioner', 'Window AC', 'Kitchen Chimney', 'LED TV 55', 'Water Heater', 'Exhaust-Fan', 'Wall fan', 'Air conditioner unit'],
    Ceiling: ['Ceiling Fan', 'CeilingFan_v2', 'ceiling fan with table remote', 'Pendant lamp', 'fan', 'Cassette AC', 'Chandelier'],
    Table: ['Microwave Oven', 'Hand mixer', 'Stand Mixer', 'Air Fryer', 'kettle-01', 'Table fan', 'Table lamp', 'Steam iron', 'Coffee maker'],
  };
  for (const [placement, names] of Object.entries(cases)) for (const name of names) assert.equal(detectProductType(name)?.placement, placement, name);
  for (const name of ['', undefined, 'Untitled', 'model_01', 'Iron man', 'Scooter', 'Accessory', 'Fantastic']) assert.equal(detectProductType(name), null, name);
});

test('an AC goes at the top of the wall, a TV anywhere on it', () => {
  assert.equal(detectProductType('Split AC')?.high, true);
  assert.equal(detectProductType('Smart TV')?.high, undefined);
});

test('the type is fixed by what the product is, not by an old placement setting', () => {
  const floor = { ar: { placement: 'Floor' as const, dims: null } };
  assert.equal(arPlacementOf(floor, 'Split AC'), 'Wall');
  assert.equal(arPlacementOf({ ar: { placement: 'Wall', dims: null } }, 'Fridge'), 'Floor');
  // The creator's own choice wins, and "other" keeps the place chosen by hand.
  assert.equal(arPlacementOf({ ar: { ...floor.ar, productType: 'ceiling-fan' } }, 'Fridge'), 'Ceiling');
  assert.equal(arPlacementOf({ ar: { placement: 'Wall', dims: null, productType: 'other' } }, 'Fridge'), 'Wall');
  assert.equal(arPlacementOf(undefined, 'model_01'), 'Floor');
});

test('an unclear model name falls back to the file, its parts, then the project', () => {
  const cfg = { ar: { placement: 'Floor' as const, dims: null }, variants: [{ id: 'c1', label: '', hex: '', fileName: 'split_ac.glb' }] };
  assert.equal(productTypeOf(cfg as any, 'Model 1')?.id, 'ac');
  assert.equal(productTypeOf({ ar: { placement: 'Floor', dims: null, partsType: 'fridge' } }, 'Model 1', 'Ceiling fans')?.id, 'fridge');
  assert.equal(productTypeOf(null, 'Model 1', 'Ceiling fans range fan')?.id, 'ceiling-fan');
  assert.equal(arPlacementOf({ ar: { placement: 'Wall', dims: null } }, 'Model 1', 'Chairs'), 'Wall');
});

test("parts only count when they name the whole product", () => {
  assert.equal(detectProductTypeFromParts(['Fridge_Door', 'shelf', 'fan', 'drawer_2'])?.id, 'fridge');
  assert.equal(detectProductTypeFromParts(['shelf', 'fan', 'drawer_2']), null);
  assert.equal(detectProductTypeFromParts(['Fridge', 'Sofa']), null);
});
