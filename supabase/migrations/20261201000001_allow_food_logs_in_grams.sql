-- Logging food by the gram means amounts like 185 servings of "1 g", which the
-- old limit of 100 servings refused. The app now caps one entry at 5 kg of
-- food instead (src/features/nutrition/foodItem.ts, MAX_ENTRY_GRAMS), so allow
-- up to 5000 servings here; numeric(6, 2) already holds that.

alter table public.food_logs drop constraint if exists food_logs_servings_check;
alter table public.food_logs
  add constraint food_logs_servings_check check (servings > 0 and servings <= 5000);
