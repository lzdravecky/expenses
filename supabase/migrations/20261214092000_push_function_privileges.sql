revoke all on function public.handle_auth_user_delete_households() from public, anon, authenticated;
grant select, insert, update, delete on public.push_vapid_config to service_role;
grant select, insert, update, delete on public.push_notification_log to service_role;
grant select, insert, update, delete on public.push_subscriptions to service_role;
grant select on public.regular_items, public.household_members to service_role;
