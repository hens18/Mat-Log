import { SUPPORT_EMAIL } from '@/constants/legal';
import { MIN_AGE } from '@/features/auth/age';
import { LegalPage } from '@/features/legal/LegalPage';

export default function PrivacyScreen() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro="Mat Log helps wrestlers track weight, practices, and food. This page explains what the app stores, who can see it, and how to delete it. In short: your data is used only to run the app. It is never sold, and there are no ads or tracking."
      sections={[
        {
          heading: 'What Mat Log stores',
          bullets: [
            'Your account: your email address, and your birth month and year, which confirm you are old enough and set age-based nutrition targets. Your password is handled by Amazon Cognito; Mat Log never sees or stores it.',
            'Your profile: display name, weight unit, weight class, goal weight, daily calorie goal, and, if you choose to add them, your sex and birth year.',
            'What you log: weigh-ins, practices and their notes, practice reflections, drinks, foods and meals, custom foods, competitions, and the teams you join or coach.',
          ],
        },
        {
          heading: 'What Mat Log does not collect',
          bullets: [
            'No location, contacts, photos, or advertising identifiers.',
            'No ads, no third-party analytics, and no tracking cookies.',
            'The camera is used only to read food barcodes. Images are processed on your device and are never saved or uploaded.',
          ],
        },
        {
          heading: 'Who can see your data',
          body: [
            'Only you, unless you join a team. When you join a team with its join code, that team’s coach can see your display name, weight unit, weight class, goal weight, weigh-ins, practices (including practice notes), and competitions. Coaches can’t see your food logs, drinks, practice reflections, birth year, sex, or calorie goal, and they can’t change anything you log. You can leave a team at any time, and the coach stops seeing your data right away.',
          ],
        },
        {
          heading: 'Services that help run the app',
          bullets: [
            'Amazon Web Services stores your data and runs the app, in the United States (us-east-1). Data is encrypted in transit and at rest.',
            'Amazon Cognito and Amazon email services handle sign-in and send your confirmation and password-reset codes.',
            'USDA FoodData Central receives the words you type into food search. Searches go through Mat Log’s server, so the USDA doesn’t receive your identity.',
            'Open Food Facts receives the barcode number when you scan or type one, and the words you type into food search, through Mat Log\u2019s server.',
            'Sentry receives an error report if the app crashes: what went wrong, which screen it was on, and your device or browser type. Reports never include your email, IP address, or anything you log.',
          ],
        },
        {
          heading: 'Keeping and deleting your data',
          body: [
            'Your data stays until you delete it. Delete any entry from its screen, or delete your whole account under Profile, then Delete account. That removes your account and everything you logged right away. Encrypted database backups are kept for up to 7 days, then removed automatically.',
            'You can download your weigh-ins and practices any time from Profile, then Season summary and export.',
          ],
        },
        {
          heading: 'Age requirement',
          body: [
            `Mat Log is for people ${MIN_AGE} and older, and sign-up checks this. If you are under 18, please use Mat Log with a parent or guardian’s permission. If you believe a child under ${MIN_AGE} has an account, contact us and the account will be deleted.`,
          ],
        },
        {
          heading: 'Changes and contact',
          body: [
            'If this policy changes in a way that matters, the app will tell you before the change takes effect.',
            `Questions, or a request about your data: ${SUPPORT_EMAIL}`,
          ],
        },
      ]}
    />
  );
}
