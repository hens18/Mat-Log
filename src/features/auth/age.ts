// The minimum age for an account. US law (COPPA) requires verified parental
// consent to collect data from children under 13, so Mat Log doesn't allow them.
// infra/lambda/pre-signup enforces the same rule on the server.

export const MIN_AGE = 13;

export type AgeCheck =
  | { ok: true; birthdate: string; birthYear: number }
  | { ok: false; reason: 'invalid' | 'too-young' };

/**
 * Checks a birth month (1 to 12) and year. Without a day, the birthday month is
 * treated as not yet passed, so nobody is let in a few weeks early.
 * `birthdate` is the OIDC format Cognito stores (YYYY-MM-DD, day fixed to 01).
 */
export function checkAge(monthText: string, yearText: string, now: Date = new Date()): AgeCheck {
  const month = Number(monthText.trim());
  const year = Number(yearText.trim());
  const thisYear = now.getFullYear();
  if (!/^\d{1,2}$/.test(monthText.trim()) || month < 1 || month > 12) {
    return { ok: false, reason: 'invalid' };
  }
  if (!/^\d{4}$/.test(yearText.trim()) || year < 1900 || year > thisYear) {
    return { ok: false, reason: 'invalid' };
  }
  const thisMonth = now.getMonth() + 1;
  const age = thisYear - year - (thisMonth <= month ? 1 : 0);
  if (age < MIN_AGE) return { ok: false, reason: 'too-young' };
  return { ok: true, birthdate: `${year}-${String(month).padStart(2, '0')}-01`, birthYear: year };
}

/** True when a birth year alone shows someone is under the minimum age. */
export function isDefinitelyTooYoung(birthYear: number, now: Date = new Date()): boolean {
  // Even with a January birthday, someone born after this year is under 13.
  return now.getFullYear() - birthYear < MIN_AGE;
}
