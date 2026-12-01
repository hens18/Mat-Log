import { router, Stack } from 'expo-router';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { colors, fonts, spacing } from '@/constants/theme';
import { LEGAL_UPDATED } from '@/constants/legal';

export type LegalSection = {
  heading: string;
  /** Paragraphs, then an optional bulleted list. */
  body?: string[];
  bullets?: string[];
};

/** A plain, readable page for the privacy policy and terms. Works signed in or out. */
export function LegalPage({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: string;
  sections: LegalSection[];
}) {
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.text,
          headerTitleStyle: { fontFamily: fonts.semibold },
        }}
      />
      <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.updated}>Last updated {LEGAL_UPDATED}</Text>
        <Text style={styles.body}>{intro}</Text>
        {sections.map((section) => (
          <View key={section.heading} style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">
              {section.heading}
            </Text>
            {section.body?.map((paragraph) => (
              <Text key={paragraph} style={styles.body}>
                {paragraph}
              </Text>
            ))}
            {section.bullets?.map((bullet) => (
              <View key={bullet} style={styles.bullet}>
                <Text style={styles.body}>{'•'}</Text>
                <Text style={[styles.body, styles.bulletText]}>{bullet}</Text>
              </View>
            ))}
          </View>
        ))}
        {/* Opened from a link or a home screen shortcut, there may be no screen to go back to. */}
        <Button
          title="Back to Mat Log"
          variant="secondary"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    paddingBottom: spacing.xl * 2,
    gap: spacing.md,
    width: '100%',
    maxWidth: 720,
    alignSelf: 'center',
  },
  title: {
    fontSize: 30,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  updated: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  section: {
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  heading: {
    fontSize: 18,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  body: {
    fontSize: 15,
    lineHeight: 23,
    fontFamily: fonts.regular,
    color: colors.text,
  },
  bullet: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingLeft: spacing.xs,
  },
  bulletText: {
    flex: 1,
  },
});
