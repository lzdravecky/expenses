alter table public.regular_items
  add column if not exists notify_time text not null default '09:00';

alter table public.regular_items
  drop constraint if exists regular_items_notify_time_format;
alter table public.regular_items
  add constraint regular_items_notify_time_format
  check (notify_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

update public.regular_items
   set notify_time = '09:00'
 where notify_time is null or notify_time = '';

do $$
declare
  v_job_id bigint;
begin
  select jobid into v_job_id from cron.job where jobname = 'expenses-push-reminders' limit 1;
  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;
  perform cron.schedule(
    'expenses-push-reminders',
    '* * * * *',
    $job$
      select net.http_post(
        url := 'https://lwbozxgrfkrcnhqntlba.supabase.co/functions/v1/expenses-push',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'x-expenses-cron-secret', (select cron_secret from public.push_vapid_config where id = true)
        ),
        body := '{"action":"send-due"}'::jsonb
      );
    $job$
  );
end $$;
