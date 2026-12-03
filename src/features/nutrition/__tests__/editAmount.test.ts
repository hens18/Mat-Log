import { gramsInLabel, isGramEntry, maxServingsFor, scaleMicros, scaleTotals } from '../editAmount';

describe('editing the amount of a logged food', () => {
  const thighs = { calories: 200, protein_g: 47, carbs_g: 0, fat_g: 22.3 };

  it('scales calories and macros from the amount that was logged', () => {
    expect(scaleTotals(thighs, 1, 2)).toEqual({
      calories: 400,
      protein_g: 94,
      carbs_g: 0,
      fat_g: 44.6,
    });
    expect(scaleTotals(thighs, 2, 1)).toEqual({
      calories: 100,
      protein_g: 23.5,
      carbs_g: 0,
      fat_g: 11.2,
    });
  });

  it('keeps missing macros missing', () => {
    expect(scaleTotals({ calories: 90, protein_g: null, carbs_g: null, fat_g: 3 }, 1, 3)).toEqual({
      calories: 270,
      protein_g: null,
      carbs_g: null,
      fat_g: 9,
    });
  });

  it('works in grams', () => {
    // Logged as 185 g; really ate 250 g.
    expect(
      scaleTotals({ calories: 481, protein_g: 35.2, carbs_g: 0, fat_g: 37 }, 185, 250).calories,
    ).toBe(650);
  });

  it('scales micronutrients too', () => {
    expect(scaleMicros({ sodium: 268, iron: 1.25 }, 1, 2)).toEqual({ sodium: 536, iron: 2.5 });
  });

  it('reads grams from serving labels', () => {
    expect(gramsInLabel('1 serving, 1 scoop (28.5 g)')).toBe(28.5);
    expect(gramsInLabel('1 Shake · 330 g')).toBe(330);
    expect(gramsInLabel('1 g')).toBe(1);
    expect(gramsInLabel('1 cup')).toBeNull();
    expect(isGramEntry('1 g')).toBe(true);
    expect(isGramEntry('1 scoop (28.5 g)')).toBe(false);
  });

  it('caps an entry at 5 kg when the label gives grams, else 100 servings', () => {
    expect(maxServingsFor('1 g')).toBe(5000);
    expect(maxServingsFor('1 scoop (50 g)')).toBe(100);
    expect(maxServingsFor('1 Shake · 330 g')).toBe(15.15);
    expect(maxServingsFor('1 cup')).toBe(100);
  });
});
