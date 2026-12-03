import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { notifySignUp, signUpMessage } from '../lambda/post-confirmation/index';

const TOPIC = 'arn:aws:sns:us-east-1:123456789012:alerts';
const DEC_3_2026_6PM_UTC = new Date(Date.UTC(2026, 11, 3, 18, 0));

describe('sign-up notification', () => {
  it('emails the owner when a new account is confirmed', async () => {
    const sent: unknown[] = [];
    const ok = await notifySignUp(
      'PostConfirmation_ConfirmSignUp',
      TOPIC,
      async (input) => sent.push(input),
      DEC_3_2026_6PM_UTC,
    );
    assert.equal(ok, true);
    assert.deepEqual(sent, [
      {
        TopicArn: TOPIC,
        Subject: 'New Mat Log sign-up',
        Message: signUpMessage(DEC_3_2026_6PM_UTC).body,
      },
    ]);
  });

  it('shows the time in Eastern time and no personal details', () => {
    const { body } = signUpMessage(DEC_3_2026_6PM_UTC);
    assert.match(body, /Dec 3, 2026, 1:00\sPM ET/);
    assert.doesNotMatch(body, /@/);
  });

  it('stays quiet after a password reset or without a topic', async () => {
    let calls = 0;
    const publish = async () => calls++;
    assert.equal(await notifySignUp('PostConfirmation_ConfirmForgotPassword', TOPIC, publish), false);
    assert.equal(await notifySignUp('PostConfirmation_ConfirmSignUp', undefined, publish), false);
    assert.equal(calls, 0);
  });

  it('never fails the sign-up when the email cannot be sent', async () => {
    const original = console.error;
    console.error = () => {};
    try {
      const ok = await notifySignUp('PostConfirmation_ConfirmSignUp', TOPIC, async () => {
        throw new Error('SNS down');
      });
      assert.equal(ok, false);
    } finally {
      console.error = original;
    }
  });
});
