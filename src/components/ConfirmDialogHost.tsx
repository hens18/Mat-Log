import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius, spacing } from '@/constants/theme';
import { registerDialogHost, type DialogRequest } from '@/utils/confirm';

/**
 * Shows confirm() and showMessage() dialogs on the web. Mounted once at the
 * root. Native apps use the system alert instead, so this renders nothing there.
 */
export function ConfirmDialogHost() {
  const [request, setRequest] = useState<DialogRequest | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    return registerDialogHost((next) =>
      setRequest((current) => {
        // A new question replaces an unanswered one, which counts as Cancel.
        current?.resolve(false);
        return next;
      }),
    );
  }, []);

  if (!request) return null;

  function answer(confirmed: boolean) {
    request?.resolve(confirmed);
    setRequest(null);
  }

  const isQuestion = !!request.confirmLabel;

  return (
    <Modal transparent animationType="fade" visible onRequestClose={() => answer(false)}>
      <Pressable style={styles.backdrop} onPress={() => answer(false)} accessibilityLabel="Cancel">
        {/* Taps on the card don't close it. */}
        <Pressable style={styles.card} onPress={() => {}} accessibilityRole="alert">
          <Text style={styles.title}>{request.title}</Text>
          <Text style={styles.message}>{request.message}</Text>
          <View style={styles.buttons}>
            {isQuestion ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => answer(false)}
                style={({ pressed }) => [styles.button, styles.cancel, pressed && styles.pressed]}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => answer(true)}
              style={({ pressed }) => [
                styles.button,
                request.destructive ? styles.destructive : styles.primary,
                pressed && styles.pressed,
              ]}>
              <Text
                style={[
                  styles.confirmText,
                  request.destructive ? styles.onDanger : styles.onPrimary,
                ]}>
                {request.confirmLabel ?? 'OK'}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
  },
  card: {
    width: '100%',
    maxWidth: 400,
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceRaised,
    borderWidth: 1,
    borderColor: colors.border,
  },
  title: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  buttons: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  button: {
    flex: 1,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  cancel: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  primary: {
    backgroundColor: colors.primary,
  },
  destructive: {
    backgroundColor: colors.danger,
  },
  pressed: {
    opacity: 0.8,
  },
  cancelText: {
    fontSize: 16,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  confirmText: {
    fontSize: 16,
    fontFamily: fonts.semibold,
  },
  // Dark text reads better than white on the light red.
  onDanger: {
    color: colors.background,
  },
  onPrimary: {
    color: colors.onPrimary,
  },
});
