-- delete_my_account: the sync code of the phone doing the deleting is only used when it isn't linked to
-- a different account. (A sync code is a long random secret, so this is defence in depth: a signed-in player
-- who somehow held another account's code still can't wipe that account's progress through this function.)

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

  if p_device_key is not null and length(p_device_key) >= 20
     and not exists (select 1 from public.accounts where sync_code = p_device_key and user_id <> uid)
     and not exists (select 1 from public.accounts_dev where sync_code = p_device_key and user_id <> uid) then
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
