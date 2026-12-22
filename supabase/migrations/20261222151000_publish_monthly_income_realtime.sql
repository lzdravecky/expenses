do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'income_months'
  ) then
    alter publication supabase_realtime add table public.income_months;
  end if;
end
$$;
