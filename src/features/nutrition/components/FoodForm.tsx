import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Button } from '@/components/Button';
import { TextField } from '@/components/TextField';
import { colors, fonts, radius, spacing } from '@/constants/theme';
import { fromDateKey } from '@/utils/dates';
import { errorMessage } from '@/utils/format';
import { haptics } from '@/utils/haptics';

import type { FoodInput } from '../api';
import { MACRO_COLORS } from '../colors';
import {
  gramsInLabel,
  isGramEntry,
  maxServingsFor,
  scaleTotals,
  type EntryTotals,
} from '../editAmount';
import { parseQuantity } from '../foodItem';
import { parseCalories, parseGrams, type FoodTemplate, type MealType } from '../summary';
import { MealPicker } from './MealPicker';

export type FoodFormValues = {
  name: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  meal: MealType;
};

const gramsText = (value: number | null) => (value == null ? '' : String(value));

/**
 * For an entry logged from a food database: how much was logged, so the form
 * can change the amount and rescale calories and macros from it.
 */
export type FoodFormAmount = {
  /** Servings as logged (grams, when the serving is "1 g"). */
  initial: number;
  servingLabel: string;
  /** Totals as logged, for `initial` servings. */
  totals: EntryTotals;
  /** Called with each valid new amount, so the screen can rescale other values. */
  onChange?: (servings: number) => void;
};

type FoodFormProps = {
  initialValues: FoodFormValues;
  /** YYYY-MM-DD the entry belongs to. */
  dateKey: string;
  recents?: FoodTemplate[];
  submitLabel: string;
  submitting: boolean;
  onSubmit: (values: FoodInput) => Promise<void>;
  footer?: React.ReactNode;
  amount?: FoodFormAmount;
};

export function FoodForm({
  initialValues,
  dateKey,
  recents = [],
  submitLabel,
  submitting,
  onSubmit,
  footer,
  amount,
}: FoodFormProps) {
  const [name, setName] = useState(initialValues.name);
  const [calories, setCalories] = useState(initialValues.calories);
  const [protein, setProtein] = useState(initialValues.protein);
  const [carbs, setCarbs] = useState(initialValues.carbs);
  const [fat, setFat] = useState(initialValues.fat);
  const [meal, setMeal] = useState(initialValues.meal);
  const [error, setError] = useState<string | null>(null);
  const [amountText, setAmountText] = useState(amount ? String(amount.initial) : '');
  const inGrams = !!amount && isGramEntry(amount.servingLabel);
  const maxAmount = amount ? maxServingsFor(amount.servingLabel) : 0;
  const servingGrams = amount ? gramsInLabel(amount.servingLabel) : null;
  const amountValue = amount ? parseQuantity(amountText, maxAmount) : null;

  /** Sets the amount and, when it's valid, rescales calories and macros to match. */
  function applyAmount(text: string) {
    setAmountText(text);
    if (!amount) return;
    const servings = parseQuantity(text, maxAmount);
    if (servings === null) return;
    const scaled = scaleTotals(amount.totals, amount.initial, servings);
    setCalories(String(scaled.calories));
    setProtein(gramsText(scaled.protein_g));
    setCarbs(gramsText(scaled.carbs_g));
    setFat(gramsText(scaled.fat_g));
    amount.onChange?.(servings);
  }

  function changeAmountBy(delta: number) {
    haptics.selection();
    const step = Math.abs(delta);
    const next = Math.max(step, Math.round(((amountValue ?? 0) + delta) * 100) / 100);
    applyAmount(String(Math.min(next, maxAmount)));
  }

  function applyTemplate(food: FoodTemplate) {
    haptics.selection();
    setName(food.name);
    setCalories(String(food.calories));
    setProtein(gramsText(food.protein_g));
    setCarbs(gramsText(food.carbs_g));
    setFat(gramsText(food.fat_g));
  }

  async function handleSubmit() {
    if (!name.trim()) {
      setError('Give the food a name.');
      return;
    }
    const kcal = parseCalories(calories);
    if (kcal === null) {
      setError('Calories must be a whole number, like 350.');
      return;
    }
    const macros = [parseGrams(protein), parseGrams(carbs), parseGrams(fat)];
    if (macros.includes('invalid')) {
      setError('Macros must be grams, like 24 or 12.5.');
      return;
    }
    const [protein_g, carbs_g, fat_g] = macros as (number | null)[];
    if (amount && amountValue === null) {
      setError(
        Number(amountText.replace(',', '.')) > maxAmount
          ? "That's more than 5 kg of food. Check the amount."
          : inGrams
            ? 'Enter how many grams, like 185.'
            : 'Enter how many servings, like 1 or 1.5.',
      );
      return;
    }
    setError(null);
    try {
      await onSubmit({
        logged_on: dateKey,
        meal,
        name: name.trim(),
        calories: kcal,
        protein_g,
        carbs_g,
        fat_g,
        ...(amount && amountValue !== null ? { servings: amountValue } : {}),
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const dateLabel = fromDateKey(dateKey).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.date}>Logging for {dateLabel}</Text>

        {recents.length > 0 ? (
          <View style={styles.field}>
            <Text style={styles.label}>Recent</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chips}
              keyboardShouldPersistTaps="handled">
              {recents.map((food) => (
                <Pressable
                  key={food.name}
                  accessibilityRole="button"
                  accessibilityLabel={`Use ${food.name}, ${food.calories} calories`}
                  onPress={() => applyTemplate(food)}
                  style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}>
                  <Text style={styles.chipName} numberOfLines={1}>
                    {food.name}
                  </Text>
                  <Text style={styles.chipKcal}>{food.calories} kcal</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        <TextField
          label="Food"
          value={name}
          onChangeText={setName}
          placeholder="Grilled chicken and rice"
          maxLength={120}
          autoFocus={!initialValues.name && recents.length === 0}
        />

        {amount ? (
          <View style={styles.field}>
            <Text style={styles.label}>
              {inGrams ? 'Amount in grams' : `Servings of ${amount.servingLabel}`}
            </Text>
            <View style={styles.amountRow}>
              <AmountButton
                icon="remove"
                label={inGrams ? '10 grams less' : 'Fewer servings'}
                onPress={() => changeAmountBy(inGrams ? -10 : -0.5)}
              />
              <TextInput
                value={amountText}
                onChangeText={applyAmount}
                keyboardType="decimal-pad"
                selectTextOnFocus
                accessibilityLabel={inGrams ? 'Amount in grams' : 'Number of servings'}
                style={styles.amountInput}
              />
              <AmountButton
                icon="add"
                label={inGrams ? '10 grams more' : 'More servings'}
                onPress={() => changeAmountBy(inGrams ? 10 : 0.5)}
              />
            </View>
            <Text style={styles.hint}>
              {!inGrams && servingGrams && amountValue !== null
                ? `About ${Math.round(amountValue * servingGrams)} g. `
                : ''}
              Calories and macros update to match.
            </Text>
          </View>
        ) : null}

        <TextField
          label="Calories"
          value={calories}
          onChangeText={setCalories}
          keyboardType="number-pad"
          placeholder="450"
          selectTextOnFocus
          style={styles.calories}
        />

        <View style={styles.field}>
          <Text style={styles.label}>Meal</Text>
          <MealPicker value={meal} onChange={setMeal} />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Macros (optional, grams)</Text>
          <View style={styles.macros}>
            {(
              [
                ['Protein', protein, setProtein, MACRO_COLORS.protein],
                ['Carbs', carbs, setCarbs, MACRO_COLORS.carbs],
                ['Fat', fat, setFat, MACRO_COLORS.fat],
              ] as const
            ).map(([label, value, setValue, color]) => (
              <View key={label} style={styles.macro}>
                <TextField
                  label={label}
                  value={value}
                  onChangeText={setValue}
                  keyboardType="decimal-pad"
                  placeholder="0"
                  style={{ borderColor: `${color}66` }}
                />
              </View>
            ))}
          </View>
        </View>

        {error ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        ) : null}

        <Button title={submitLabel} onPress={handleSubmit} loading={submitting} />
        {footer}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function AmountButton({
  icon,
  label,
  onPress,
}: {
  icon: 'add' | 'remove';
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.amountButton, pressed && styles.chipPressed]}>
      <Ionicons name={icon} size={22} color={colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  amountButton: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  amountInput: {
    flex: 1,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    fontSize: 24,
    fontFamily: fonts.display,
    textAlign: 'center',
  },
  hint: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    width: '100%',
    maxWidth: 560,
    alignSelf: 'center',
  },
  date: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textMuted,
  },
  field: {
    gap: spacing.sm,
  },
  label: {
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textMuted,
  },
  chips: {
    gap: spacing.sm,
  },
  chip: {
    maxWidth: 180,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipPressed: {
    backgroundColor: colors.surfaceRaised,
  },
  chipName: {
    fontSize: 14,
    fontFamily: fonts.semibold,
    color: colors.text,
  },
  chipKcal: {
    fontSize: 12,
    fontFamily: fonts.regular,
    color: colors.textMuted,
  },
  calories: {
    minHeight: 64,
    fontSize: 34,
    fontFamily: fonts.display,
  },
  macros: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  macro: {
    flex: 1,
  },
  error: {
    fontSize: 14,
    fontFamily: fonts.regular,
    color: colors.danger,
  },
});
