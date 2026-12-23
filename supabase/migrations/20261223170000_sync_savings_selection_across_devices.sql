alter table public.household_settings
  add column if not exists selected_saving_ids jsonb;

alter table public.household_settings
  drop constraint if exists household_settings_selected_saving_ids_array;

alter table public.household_settings
  add constraint household_settings_selected_saving_ids_array
  check (
    selected_saving_ids is null
    or jsonb_typeof(selected_saving_ids) = 'array'
  );
