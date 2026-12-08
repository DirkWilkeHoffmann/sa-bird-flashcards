-- Quiz notifications for the iPhone app: an Apple device token instead of a web-push subscription.
-- The token is kept in push_subscriptions (endpoint = 'apns:<token>', kind = 'apns', no keys), so
-- delete_my_account and push_unsubscribe cover it the same way as a web subscription.

alter table public.push_subscriptions add column if not exists kind text not null default 'web'
  check (kind in ('web', 'apns'));

create or replace function public.push_subscribe_native(p_env text, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_token !~ '^[0-9a-fA-F]{32,200}$' then raise exception 'bad token'; end if;
  insert into public.push_subscriptions (endpoint, user_id, env, p256dh, auth, kind)
  values ('apns:' || lower(p_token), auth.uid(), case when p_env = 'dev' then 'dev' else 'main' end, '', '', 'apns')
  on conflict (endpoint) do update set user_id = excluded.user_id, env = excluded.env;
end $$;

revoke execute on function public.push_subscribe_native(text, text) from public, anon;
grant execute on function public.push_subscribe_native(text, text) to authenticated;
