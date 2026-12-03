import { Alert, Platform } from 'react-native';

// On the web, questions like "Delete entry?" are shown by the app's own dialog
// (ConfirmDialogHost) rather than window.confirm: in-app browsers, such as the
// one inside a chat or social app, often block browser pop-ups, which silently
// counts as Cancel, so Delete or Sign out did nothing.

export type DialogRequest = {
  title: string;
  message: string;
  /** The confirming button. With none, the dialog only has an OK button. */
  confirmLabel?: string;
  /** Shows the confirming button in red, for actions that remove something. */
  destructive?: boolean;
  resolve: (confirmed: boolean) => void;
};

type Listener = (request: DialogRequest) => void;
let listener: Listener | null = null;

/** Called by ConfirmDialogHost when it mounts; returns the unsubscribe. */
export function registerDialogHost(show: Listener): () => void {
  listener = show;
  return () => {
    if (listener === show) listener = null;
  };
}

const DESTRUCTIVE = /delete|remove|leave|sign out/i;

/** Yes/no confirmation that works in native apps, browsers, and in-app browsers. */
export function confirm(title: string, message: string, confirmLabel = 'OK'): Promise<boolean> {
  if (Platform.OS === 'web') {
    const show = listener;
    if (show) {
      return new Promise((resolve) =>
        show({
          title,
          message,
          confirmLabel,
          destructive: DESTRUCTIVE.test(confirmLabel),
          resolve,
        }),
      );
    }
    return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: confirmLabel, style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** One-button message that works in native apps, browsers, and in-app browsers. */
export function showMessage(title: string, message: string): void {
  if (Platform.OS === 'web') {
    const show = listener;
    if (show) {
      show({ title, message, resolve: () => {} });
      return;
    }
    window.alert(`${title}\n\n${message}`);
    return;
  }
  Alert.alert(title, message);
}
