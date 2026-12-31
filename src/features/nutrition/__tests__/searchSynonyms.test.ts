import { withSynonyms } from '../searchSynonyms';

describe('withSynonyms', () => {
  it('turns everyday names into label wording', () => {
    expect(withSynonyms('Happy Farms cheese sticks')).toBe('happy farms string cheese');
    expect(withSynonyms('cheese stick')).toBe('string cheese');
    expect(withSynonyms('Kraft mac & cheese')).toBe('kraft macaroni and cheese');
    expect(withSynonyms('mac n cheese')).toBe('macaroni and cheese');
    expect(withSynonyms('OJ')).toBe('orange juice');
  });

  it('prefers the longest phrase and never replaces twice', () => {
    expect(withSynonyms('pb&j')).toBe('peanut butter and jelly');
    expect(withSynonyms('pb')).toBe('peanut butter');
  });

  it('only matches whole words', () => {
    expect(withSynonyms('pb2 powder')).toBe('pb2 powder');
    expect(withSynonyms('mozzarella cheese sticks breaded')).toBe(
      'mozzarella string cheese breaded',
    );
    expect(withSynonyms('ojibwe rice')).toBe('ojibwe rice');
  });

  it('leaves other searches alone, apart from case and spacing', () => {
    expect(withSynonyms('  Chicken   Thighs ')).toBe('chicken thighs');
  });
});
