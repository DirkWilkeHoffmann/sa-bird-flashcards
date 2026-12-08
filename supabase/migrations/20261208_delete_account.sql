-- Delete my account (the App Store and Google Play both require this inside the app).
-- Called by a signed-in player from the progress screen. It removes:
--   * everything kept under the account's sync code(s) (live and Dev) and under the code on
--     the phone doing the deleting: progress, mixups, hidden photos, learner profile, usage events;
--   * the sign-in itself (auth.users), which cascades to the account link, quiz name and friends,
--     quizzes they sent and all quiz entries, quiz stickers and push subscriptions.
-- Flagged photos and name reports carry nothing about the player and stay.

create or replace function public.delete_my_account(p_device_key text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  codes text[];
  c text;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;

  select coalesce(array_agg(sync_code), '{}') into codes from (
    select sync_code from public.accounts where user_id = uid
    union
    select sync_code from public.accounts_dev where user_id = uid
  ) t;
  if p_device_key is not null and length(p_device_key) >= 20 then
    codes := codes || p_device_key;
  end if;

  foreach c in array codes loop
    delete from public.progress         where key_hash = public.sync_key_hash(c);
    delete from public.mixups           where key_hash = public.sync_key_hash(c);
    delete from public.hidden_photos    where key_hash = public.sync_key_hash(c);
    delete from public.learner_profiles where key_hash = public.sync_key_hash(c);
    delete from public.events           where key_hash = public.sync_key_hash(c);
  end loop;

  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;
