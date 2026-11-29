import { SUPPORT_EMAIL } from '@/constants/legal';
import { MIN_AGE } from '@/features/auth/age';
import { LegalPage } from '@/features/legal/LegalPage';

export default function TermsScreen() {
  return (
    <LegalPage
      title="Terms of Use"
      intro="These terms cover your use of Mat Log. By creating an account, you agree to them. They are written to be read, so please read them."
      sections={[
        {
          heading: 'Mat Log is not medical advice',
          body: [
            'Mat Log is a tracking tool. Its numbers, including the per-day loss to make weight, sweat and electrolyte estimates, and nutrition targets, are estimates based on general guidelines, not advice for your body.',
            'Cutting weight can be dangerous. Never use dehydration, saunas, rubber suits, diet pills, laxatives, or skipped meals to make weight. Follow your state association’s weight management rules, and talk to your coach, athletic trainer, or doctor before changing how you eat or train. If you feel dizzy, faint, or unwell, stop and get help.',
          ],
        },
        {
          heading: 'Who can use Mat Log',
          body: [
            `You must be ${MIN_AGE} or older. If you are under 18, you need a parent or guardian’s permission, and they should read these terms with you. You are responsible for keeping your password private and for what happens under your account.`,
          ],
        },
        {
          heading: 'Using Mat Log fairly',
          bullets: [
            'Log only your own information, and keep it honest.',
            'Coaches: invite only wrestlers you actually coach, and use what you see only to look out for them.',
            'Don’t try to access other people’s data, overload or break the service, or use it for anything illegal.',
          ],
        },
        {
          heading: 'Your data',
          body: [
            'What you log belongs to you. You let Mat Log store and show it so the app can work, including to a coach whose team you join. You can export it or delete it at any time. The Privacy Policy explains the details.',
          ],
        },
        {
          heading: 'The service',
          body: [
            'Mat Log is provided as is, without warranties. It may have bugs, be unavailable at times, or change. Food data comes from the USDA and Open Food Facts and may contain mistakes, so check labels for anything important.',
            'To the extent the law allows, Mat Log and the person who runs it are not liable for indirect or consequential damages, or for decisions you make based on the app.',
            'Accounts that break these terms may be suspended or removed. You can stop using Mat Log and delete your account at any time.',
          ],
        },
        {
          heading: 'Changes and contact',
          body: [
            'If these terms change in a way that matters, the app will tell you before the change takes effect.',
            `Questions: ${SUPPORT_EMAIL}`,
          ],
        },
      ]}
    />
  );
}
