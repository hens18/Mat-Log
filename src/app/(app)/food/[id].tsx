import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { colors, fonts, spacing } from '@/constants/theme';
import {
  FoodForm,
  type FoodFormAmount,
  type FoodFormValues,
} from '@/features/nutrition/components/FoodForm';
import { NutrientList } from '@/features/nutrition/components/NutrientList';
import { scaleMicros } from '@/features/nutrition/editAmount';
import { useDeleteFoodLog, useFoodLog, useUpdateFoodLog } from '@/features/nutrition/hooks';
import { parseMicros } from '@/features/nutrition/micros';
import { percentCaption } from '@/features/nutrition/targets';
import { useNutrientTargets } from '@/features/nutrition/useNutrientTargets';
import { confirm } from '@/utils/confirm';
import { errorMessage } from '@/utils/format';
import { haptics } from '@/utils/haptics';
import { notifyError, notifySuccess } from '@/utils/notify';

const gramsText = (value: number | null) => (value == null ? '' : String(value));

export default function EditFoodScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { entry, isPending } = useFoodLog(id);
  const updateFood = useUpdateFoodLog();
  const deleteFood = useDeleteFoodLog();
  const targets = useNutrientTargets();

  const initialValues = useMemo<FoodFormValues | null>(
    () =>
      entry
        ? {
            name: entry.name,
            calories: String(entry.calories),
            protein: gramsText(entry.protein_g),
            carbs: gramsText(entry.carbs_g),
            fat: gramsText(entry.fat_g),
            meal: entry.meal,
          }
        : null,
    [entry],
  );
  const micros = useMemo(() => parseMicros(entry?.micros) ?? {}, [entry]);
  // The amount being edited, so the micronutrients shown and saved follow it.
  const [servings, setServings] = useState<number | null>(null);
  const loggedServings = entry ? Number(entry.servings) : 1;
  const currentServings = servings ?? loggedServings;
  const shownMicros = useMemo(
    () => scaleMicros(micros, loggedServings, currentServings),
    [micros, loggedServings, currentServings],
  );
  // Only foods from a database (or saved ones) know their serving, so only they get an amount.
  const amount = useMemo<FoodFormAmount | undefined>(
    () =>
      entry?.serving_label
        ? {
            initial: Number(entry.servings),
            servingLabel: entry.serving_label,
            totals: {
              calories: entry.calories,
              protein_g: entry.protein_g,
              carbs_g: entry.carbs_g,
              fat_g: entry.fat_g,
            },
            onChange: setServings,
          }
        : undefined,
    [entry],
  );

  if (isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (!entry || !initialValues) {
    return (
      <View style={styles.center}>
        <Text style={styles.message}>This entry no longer exists.</Text>
        <Button
          title="Back to Fuel"
          variant="secondary"
          onPress={() => router.dismissTo('/fuel')}
        />
      </View>
    );
  }

  async function handleDelete() {
    if (!entry) return;
    haptics.warning();
    if (
      !(await confirm('Delete entry?', `${entry.name} will be removed from this day.`, 'Delete'))
    ) {
      return;
    }
    try {
      await deleteFood.mutateAsync(entry.id);
      notifySuccess('Entry deleted');
      // Always land on Fuel, never on this entry's now-empty screen.
      router.dismissTo('/fuel');
    } catch (e) {
      notifyError("Couldn't delete entry", errorMessage(e));
    }
  }

  return (
    <FoodForm
      initialValues={initialValues}
      dateKey={entry.logged_on}
      submitLabel="Save changes"
      submitting={updateFood.isPending}
      amount={amount}
      onSubmit={async (changes) => {
        const amountChanged =
          changes.servings != null && Number(changes.servings) !== loggedServings;
        await updateFood.mutateAsync({
          id: entry.id,
          changes: amountChanged
            ? { ...changes, micros: scaleMicros(micros, loggedServings, Number(changes.servings)) }
            : changes,
        });
        notifySuccess('Entry updated');
        router.dismissTo('/fuel');
      }}
      footer={
        <>
          {Object.keys(shownMicros).length > 0 ? (
            <Card style={styles.microCard}>
              <View style={styles.microHeader}>
                <Text style={styles.microTitle}>Micronutrients</Text>
                <Text style={styles.microCaption}>
                  {`${currentServings === loggedServings ? 'As logged' : 'For this amount'} · ${percentCaption(targets)}`}
                </Text>
              </View>
              <NutrientList micros={shownMicros} />
            </Card>
          ) : null}
          <Button
            title="Delete entry"
            variant="ghost"
            textColor={colors.danger}
            onPress={handleDelete}
            loading={deleteFood.isPending}
          />
        </>
      }
    />
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    backgroundColor: colors.background,
  },
  microCard: {
    gap: spacing.xs,
  },
  microHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  microTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
    color: colors.text,
  },
  microCaption: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  message: {
    fontSize: 16,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
});
