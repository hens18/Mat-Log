// Cognito post-confirmation trigger: emails the owner (through the alerts SNS
// topic) whenever someone finishes signing up. The message carries no personal
// details, only that a new account exists and when. Most users are minors.

import { PublishCommand, SNSClient } from '@aws-sdk/client-sns';
import type { PostConfirmationTriggerHandler } from 'aws-lambda';

const sns = new SNSClient({});

/** The email's subject and body for a sign-up at `when`. */
export function signUpMessage(when: Date): { subject: string; body: string } {
  const time = when.toLocaleString('en-US', {
    timeZone: 'America/New_York',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return {
    subject: 'New Mat Log sign-up',
    body: `Someone just created a Mat Log account (${time} ET).\n\nSee every account in the AWS console: Cognito, user pool mat-log-users, Users.`,
  };
}

/** Sends the email, or skips it; returns whether it sent. Never blocks a sign-up. */
export async function notifySignUp(
  triggerSource: string,
  topicArn: string | undefined,
  publish: (input: { TopicArn: string; Subject: string; Message: string }) => Promise<unknown>,
  now: Date = new Date(),
): Promise<boolean> {
  // The same trigger also runs after a password reset; only new accounts count.
  if (triggerSource !== 'PostConfirmation_ConfirmSignUp' || !topicArn) return false;
  const { subject, body } = signUpMessage(now);
  try {
    await publish({ TopicArn: topicArn, Subject: subject, Message: body });
    return true;
  } catch (error) {
    // The account is already confirmed; a failed email must not show the user an error.
    console.error('Sign-up notification failed', error);
    return false;
  }
}

export const handler: PostConfirmationTriggerHandler = async (event) => {
  await notifySignUp(event.triggerSource, process.env.TOPIC_ARN, (input) =>
    sns.send(new PublishCommand(input)),
  );
  return event;
};
