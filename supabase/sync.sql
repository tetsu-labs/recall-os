-- RecallOS v0.10. Run once in the SQL Editor of a dedicated Supabase project.
-- No app service-role key is needed; data is isolated by auth.uid().
begin;
create table if not exists public.recall_sync_clock (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null default 0 check (revision >= 0)
);
create table if not exists public.recall_sync_cards (
  user_id uuid not null references auth.users(id) on delete cascade,
  card_id text not null check (length(card_id) between 1 and 2048),
  version bigint not null check (version > 0),
  card jsonb,
  primary key(user_id,card_id),
  unique(user_id,version),
  check (card is null or (jsonb_typeof(card)='object' and card->>'id'=card_id))
);
alter table public.recall_sync_clock enable row level security;
alter table public.recall_sync_cards enable row level security;
drop policy if exists recall_own_clock on public.recall_sync_clock;
create policy recall_own_clock on public.recall_sync_clock for select to authenticated using ((select auth.uid())=user_id);
drop policy if exists recall_own_cards on public.recall_sync_cards;
create policy recall_own_cards on public.recall_sync_cards for select to authenticated using ((select auth.uid())=user_id);
revoke all on public.recall_sync_clock,public.recall_sync_cards from public,anon,authenticated;
grant select on public.recall_sync_clock,public.recall_sync_cards to authenticated;

create or replace function public.recall_sync_pull(p_after bigint,p_user uuid)
returns jsonb language sql stable security invoker set search_path=''
as $$
 select coalesce(jsonb_agg(to_jsonb(t) order by t.version),'[]'::jsonb)
 from (select card_id,version,card from public.recall_sync_cards
       where user_id=(select auth.uid()) and user_id=p_user and version>p_after
       order by version limit 250) t;
$$;
revoke all on function public.recall_sync_pull(bigint,uuid) from public,anon,authenticated;
grant execute on function public.recall_sync_pull(bigint,uuid) to authenticated;

-- All changes in one batch are CAS-checked, then committed atomically.
-- Only this RPC may write. The identity is always derived from the JWT.
create or replace function public.recall_sync_apply(p_changes jsonb,p_user uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare
 uid uuid := auth.uid();
 rev bigint;
 change jsonb;
 cid text;
 expected bigint;
 actual bigint;
 payload jsonb;
 result jsonb := '[]'::jsonb;
begin
 if uid is null or uid is distinct from p_user then raise exception 'Authentication required'; end if;
 if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes)>100 or pg_column_size(p_changes)>4194304 then raise exception 'Invalid batch'; end if;
 if (select count(*) from jsonb_array_elements(p_changes))<>(select count(distinct c->>'card_id') from jsonb_array_elements(p_changes) c) then raise exception 'Duplicate card IDs'; end if;
 insert into public.recall_sync_clock(user_id) values(uid) on conflict do nothing;
 select revision into rev from public.recall_sync_clock where user_id=uid for update;
 for change in select value from jsonb_array_elements(p_changes) loop
  cid := change->>'card_id'; expected := (change->>'expected_version')::bigint; payload := nullif(change->'card','null'::jsonb);
  if cid is null or length(cid) not between 1 and 2048 or expected is null or expected<0 or not (change ? 'card') then raise exception 'Invalid change'; end if;
  if payload is not null and (jsonb_typeof(payload)<>'object' or payload->>'id' is distinct from cid or pg_column_size(payload)>524288) then raise exception 'Invalid card'; end if;
  select version into actual from public.recall_sync_cards where user_id=uid and card_id=cid;
  if coalesce(actual,0)<>expected then raise exception 'RECALL_CONFLICT' using errcode='40001'; end if;
 end loop;
 for change in select value from jsonb_array_elements(p_changes) loop
  cid := change->>'card_id'; payload := nullif(change->'card','null'::jsonb); rev := rev+1;
  insert into public.recall_sync_cards(user_id,card_id,version,card) values(uid,cid,rev,payload)
   on conflict(user_id,card_id) do update set version=excluded.version,card=excluded.card;
  result := result || jsonb_build_array(jsonb_build_object('card_id',cid,'version',rev));
 end loop;
 update public.recall_sync_clock set revision=rev where user_id=uid;
 return result;
end;
$$;
revoke all on function public.recall_sync_apply(jsonb,uuid) from public,anon,authenticated;
grant execute on function public.recall_sync_apply(jsonb,uuid) to authenticated;
commit;
