import { checkAge, isDefinitelyTooYoung } from '../age';

const NOV_29_2026 = new Date(2026, 10, 29);

describe('checkAge', () => {
  it('lets in someone clearly over 13', () => {
    expect(checkAge('3', '2008', NOV_29_2026)).toEqual({
      ok: true,
      birthdate: '2008-03-01',
      birthYear: 2008,
    });
  });

  it('turns away someone under 13', () => {
    expect(checkAge('6', '2015', NOV_29_2026)).toEqual({ ok: false, reason: 'too-young' });
  });

  it('counts a 13th birthday only once its month has passed', () => {
    expect(checkAge('10', '2013', NOV_29_2026).ok).toBe(true);
    // Born November 2013: may still be 12 this month.
    expect(checkAge('11', '2013', NOV_29_2026)).toEqual({ ok: false, reason: 'too-young' });
    expect(checkAge('12', '2013', NOV_29_2026)).toEqual({ ok: false, reason: 'too-young' });
  });

  it('rejects months and years that are not real', () => {
    for (const [m, y] of [
      ['0', '2000'],
      ['13', '2000'],
      ['', '2000'],
      ['5', '99'],
      ['5', '1850'],
      ['5', '2027'],
      ['May', '2000'],
    ]) {
      expect(checkAge(m, y, NOV_29_2026)).toEqual({ ok: false, reason: 'invalid' });
    }
  });
});

describe('isDefinitelyTooYoung', () => {
  it('flags birth years that make someone under 13 whatever the month', () => {
    expect(isDefinitelyTooYoung(2014, NOV_29_2026)).toBe(true);
    expect(isDefinitelyTooYoung(2013, NOV_29_2026)).toBe(false);
  });
});
