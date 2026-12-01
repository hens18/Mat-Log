// Cognito pre-sign-up trigger: refuses accounts for anyone under 13, the same
// rule the app checks (src/features/auth/age.ts). Without this, someone could
// skip the app's age screen by calling Cognito's API directly.

import type { PreSignUpTriggerHandler } from 'aws-lambda';

export const MIN_AGE = 13;
export const TOO_YOUNG = 'You must be 13 or older to use Mat Log.';
export const MISSING = 'Enter your birth month and year to sign up.';

/** Null when the birthdate (YYYY-MM-DD) is old enough, else the message to show. */
export function signUpAgeError(
  birthdate: string | undefined,
  now: Date = new Date(),
): string | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(birthdate ?? '');
  if (!match) return MISSING;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12 || year < 1900) return MISSING;
  // Without a reliable day, the birthday month counts as not yet passed.
  const thisMonth = now.getUTCMonth() + 1;
  const age = now.getUTCFullYear() - year - (thisMonth <= month ? 1 : 0);
  return age < MIN_AGE ? TOO_YOUNG : null;
}

export const handler: PreSignUpTriggerHandler = async (event) => {
  const error = signUpAgeError(event.request.userAttributes.birthdate);
  // Cognito shows the thrown message to the app as a UserLambdaValidationException.
  if (error) throw new Error(error);
  return event;
};
