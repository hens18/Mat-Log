import { useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import { normalizeBarcode } from '@/features/nutrition/barcode';
import { lookupBarcode } from '@/features/nutrition/foodDatabase';
import { rememberFoodItem } from '@/features/nutrition/foodSearchHooks';
import { errorMessage } from '@/utils/format';
import { haptics } from '@/utils/haptics';

// Grocery barcodes: UPC in North America, EAN elsewhere.
const BARCODE_TYPES = ['ean13', 'ean8', 'upc_a', 'upc_e'] as const;

type ScanState =
  | { status: 'scanning' }
  | { status: 'typing'; error?: string }
  | { status: 'looking-up'; barcode: string }
  | { status: 'not-found'; barcode: string }
  | { status: 'error'; message: string };

/**
 * Reads a grocery barcode with the camera (on phones, and in browsers, where
 * expo-camera decodes it on the device) or lets you type the number.
 */
export default function ScanBarcodeScreen() {
  const params = useLocalSearchParams<{ meal?: string; date?: string }>();
  const queryClient = useQueryClient();
  const [permission, requestPermission] = useCameraPermissions();
  const [state, setState] = useState<ScanState>({ status: 'scanning' });
  const [typed, setTyped] = useState('');
  const [cameraFailed, setCameraFailed] = useState(false);
  // The camera reports the same code many times a second; handle it once.
  const handling = useRef(false);

  async function lookUp(barcode: string) {
    setState({ status: 'looking-up', barcode });
    try {
      const item = await lookupBarcode(barcode);
      if (!item) {
        setState({ status: 'not-found', barcode });
        return;
      }
      rememberFoodItem(queryClient, item);
      router.replace({
        pathname: '/food/item',
        params: { key: item.key, meal: params.meal, date: params.date },
      });
    } catch (e) {
      setState({ status: 'error', message: errorMessage(e) });
    }
  }

  function onScanned({ data }: BarcodeScanningResult) {
    if (handling.current) return;
    handling.current = true;
    haptics.success();
    lookUp(data);
  }

  function submitTyped() {
    const barcode = normalizeBarcode(typed);
    if (!barcode) {
      setState({
        status: 'typing',
        error: 'That doesn\u2019t look like a full barcode. Check the digits under the bars.',
      });
      return;
    }
    handling.current = true;
    lookUp(barcode);
  }

  function scanAgain() {
    handling.current = false;
    setState({ status: 'scanning' });
  }

  function typeInstead() {
    handling.current = true;
    setState({ status: 'typing' });
  }

  const routeParams = { meal: params.meal, date: params.date };

  if (state.status === 'typing') {
    return (
      <View style={styles.message}>
        <Text style={styles.messageTitle}>Type the barcode</Text>
        <Text style={styles.messageBody}>
          Enter the numbers printed under the bars, including the small ones at each end.
        </Text>
        <View style={styles.typedForm}>
          <TextField
            label="Barcode number"
            value={typed}
            onChangeText={setTyped}
            placeholder="e.g. 049000028911"
            keyboardType="number-pad"
            maxLength={18}
            autoFocus
            returnKeyType="search"
            onSubmitEditing={submitTyped}
            error={state.error}
          />
          <Button title="Look it up" onPress={submitTyped} />
          {!cameraFailed && permission?.granted !== false ? (
            <Button title="Use the camera" variant="secondary" onPress={scanAgain} />
          ) : null}
        </View>
      </View>
    );
  }

  const cameraUnavailable =
    cameraFailed || (permission !== null && !permission.granted && !permission.canAskAgain);
  if (cameraUnavailable && state.status === 'scanning') {
    return (
      <Message
        title={cameraFailed ? 'No camera available' : 'Camera access is off'}
        body={
          cameraFailed
            ? 'This device or browser couldn\u2019t open a camera. You can type the barcode number instead.'
            : Platform.OS === 'web'
              ? 'Allow camera access for this site in your browser settings, or type the barcode number.'
              : 'Turn on camera access for Mat Log in Settings, or type the barcode number.'
        }
        primary={{ title: 'Type the barcode', onPress: typeInstead }}
      />
    );
  }

  if (!permission) {
    return <Message title="Starting camera" loading />;
  }

  if (!permission.granted) {
    return (
      <Message
        title="Camera access needed"
        body="Mat Log uses the camera only to read food barcodes. Images stay on your device and nothing is saved."
        primary={{ title: 'Allow camera', onPress: requestPermission }}
        secondary={{ title: 'Type the barcode instead', onPress: typeInstead }}
      />
    );
  }

  return (
    <View style={styles.screen}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
        onBarcodeScanned={state.status === 'scanning' ? onScanned : undefined}
        onMountError={() => setCameraFailed(true)}
      />
      <View style={styles.overlay} pointerEvents="box-none">
        <View style={styles.frame} />
        <View style={styles.panel}>
          {state.status === 'scanning' ? (
            <>
              <Text style={styles.panelText}>Line up the barcode inside the frame</Text>
              <Button title="Type the number instead" variant="ghost" onPress={typeInstead} />
            </>
          ) : state.status === 'looking-up' ? (
            <View style={styles.row}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.panelText}>Looking up {state.barcode}</Text>
            </View>
          ) : (
            <View style={styles.result}>
              <Text style={styles.panelTitle}>
                {state.status === 'not-found' ? 'Product not found' : 'Lookup failed'}
              </Text>
              <Text style={styles.panelText}>
                {state.status === 'not-found'
                  ? `Barcode ${state.barcode} isn't in Open Food Facts yet. Search for it or add it by hand.`
                  : state.message}
              </Text>
              <View style={styles.row}>
                <Button
                  title="Scan again"
                  variant="secondary"
                  onPress={scanAgain}
                  style={styles.flex}
                />
                <Button
                  title="Quick add"
                  onPress={() => router.replace({ pathname: '/food/quick', params: routeParams })}
                  style={styles.flex}
                />
              </View>
            </View>
          )}
          <Text style={styles.attribution}>Barcode data from Open Food Facts</Text>
        </View>
      </View>
    </View>
  );
}

function Message({
  title,
  body,
  primary,
  secondary,
  loading,
}: {
  title: string;
  body?: string;
  primary?: { title: string; onPress: () => void };
  secondary?: { title: string; onPress: () => void };
  loading?: boolean;
}) {
  return (
    <View style={styles.message}>
      {loading ? <ActivityIndicator color={colors.primary} /> : null}
      <Text style={styles.messageTitle}>{title}</Text>
      {body ? <Text style={styles.messageBody}>{body}</Text> : null}
      {primary ? <Button title={primary.title} onPress={primary.onPress} /> : null}
      {secondary ? (
        <Button title={secondary.title} variant="secondary" onPress={secondary.onPress} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#000',
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: '30%',
    padding: spacing.lg,
  },
  frame: {
    width: '85%',
    aspectRatio: 1.8,
    borderRadius: radius.lg,
    borderWidth: 3,
    borderColor: colors.primary,
  },
  panel: {
    alignSelf: 'stretch',
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(11, 13, 17, 0.88)',
    gap: spacing.sm,
  },
  result: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  panelText: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.regular,
    color: colors.text,
  },
  attribution: {
    fontSize: 11,
    fontFamily: fonts.regular,
    color: colors.textMuted,
    textAlign: 'center',
  },
  typedForm: {
    alignSelf: 'stretch',
    maxWidth: 420,
    width: '100%',
    marginHorizontal: 'auto',
    gap: spacing.md,
  },
  message: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.background,
  },
  messageTitle: {
    fontSize: 20,
    fontFamily: fonts.bold,
    color: colors.text,
    textAlign: 'center',
  },
  messageBody: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: fonts.regular,
    color: colors.textMuted,
    textAlign: 'center',
    maxWidth: 340,
  },
});
