import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MISSING, TOO_YOUNG, handler, signUpAgeError } from '../lambda/pre-signup/index';

const NOV_29_2026 = new Date(Date.UTC(2026, 10, 29));

describe('pre-sign-up age check', () => {
  it('allows 13 and older', () => {
    assert.equal(signUpAgeError('2008-03-01', NOV_29_2026), null);
    assert.equal(signUpAgeError('2013-10-01', NOV_29_2026), null);
  });

  it('refuses under 13, counting the birthday month as not yet passed', () => {
    assert.equal(signUpAgeError('2015-06-01', NOV_29_2026), TOO_YOUNG);
    assert.equal(signUpAgeError('2013-11-01', NOV_29_2026), TOO_YOUNG);
  });

  it('refuses a missing or malformed birthdate', () => {
    for (const value of [undefined, '', '2008', '2008-13-01', 'not-a-date']) {
      assert.equal(signUpAgeError(value, NOV_29_2026), MISSING);
    }
  });

  it('throws from the trigger so Cognito rejects the sign-up', async () => {
    const event = {
      request: { userAttributes: { email: 'kid@example.com', birthdate: '2020-01-01' } },
    };
    await assert.rejects(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (handler as any)(event, {} as never, () => {}),
      { message: TOO_YOUNG },
    );
    const adult = {
      request: { userAttributes: { email: 'a@example.com', birthdate: '2000-01-01' } },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    assert.equal(await (handler as any)(adult, {} as never, () => {}), adult);
  });
});
