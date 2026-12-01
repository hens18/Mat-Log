import AsyncStorage from '@react-native-async-storage/async-storage';
import { Link, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { TextField } from '@/components/TextField';
import { colors, fonts, spacing } from '@/constants/theme';
import { checkAge, MIN_AGE } from '@/features/auth/age';
import { AuthForm } from '@/features/auth/AuthForm';
import { AuthShell } from '@/features/auth/AuthShell';
import { useAuth } from '@/features/auth/AuthProvider';

// Remembers an under-13 answer on this device, so going back and entering an
// older age doesn't get around the screen (the FTC's guidance for age screens).
const AGE_BLOCK_KEY = 'matlog.signup.ageBlocked';

export default function SignUpScreen() {
  const { signUp } = useAuth();
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(AGE_BLOCK_KEY)
      .then((value) => setBlocked(value === '1'))
      .catch(() => {});
  }, []);

  if (blocked) {
    return (
      <AuthShell
        title="Sorry, you can't sign up"
        subtitle={`Mat Log is for wrestlers ${MIN_AGE} and older.`}>
        <Link href="/sign-in" replace style={styles.link}>
          Back to sign in
        </Link>
      </AuthShell>
    );
  }

  return (
    <AuthForm
      title="Create your account"
      subtitle="Track your weight through the season."
      submitLabel="Sign up"
      passwordAutoComplete="new-password"
      extraFields={
        <View style={styles.birth}>
          <Text style={styles.birthLabel}>Date of birth</Text>
          <View style={styles.birthRow}>
            <TextField
              label="Month"
              value={month}
              onChangeText={setMonth}
              placeholder="MM"
              keyboardType="number-pad"
              maxLength={2}
              autoComplete="birthdate-month"
              style={styles.month}
            />
            <TextField
              label="Year"
              value={year}
              onChangeText={setYear}
              placeholder="YYYY"
              keyboardType="number-pad"
              maxLength={4}
              autoComplete="birthdate-year"
              style={styles.year}
            />
          </View>
        </View>
      }
      validateExtra={() => {
        const age = checkAge(month, year);
        if (age.ok) return null;
        if (age.reason === 'invalid') return 'Enter your birth month (1 to 12) and year.';
        AsyncStorage.setItem(AGE_BLOCK_KEY, '1').catch(() => {});
        setBlocked(true);
        return null;
      }}
      onSubmit={async (email, password) => {
        const age = checkAge(month, year);
        if (!age.ok) return;
        const { needsEmailConfirmation } = await signUp(email, password, age.birthdate);
        if (needsEmailConfirmation) {
          router.push({ pathname: '/confirm-email', params: { email } });
        }
      }}
      note={
        <Text style={styles.note}>
          By signing up you agree to the{' '}
          <Link href="/terms" style={styles.noteLink}>
            Terms
          </Link>{' '}
          and{' '}
          <Link href="/privacy" style={styles.noteLink}>
            Privacy Policy
          </Link>
          . Mat Log is a tracking tool, not medical advice: check weight plans with your coach or
          athletic trainer.
        </Text>
      }
      footerText="Already have an account?"
      footerLinkLabel="Sign in"
      footerHref="/sign-in"
    />
  );
}

const styles = StyleSheet.create({
  birth: {
    gap: spacing.xs,
  },
  birthLabel: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  birthRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  month: {
    width: 88,
  },
  year: {
    width: 120,
  },
  note: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fonts.regular,
    color: colors.textMuted,
    textAlign: 'center',
  },
  noteLink: {
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
  link: {
    alignSelf: 'center',
    fontSize: 15,
    fontFamily: fonts.semibold,
    color: colors.primary,
  },
});
