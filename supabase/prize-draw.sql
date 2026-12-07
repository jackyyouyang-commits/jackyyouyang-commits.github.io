-- Run in the Supabase SQL editor as the project database owner.
-- Re-running preserves the organizer list and the shared document.
begin;

create schema if not exists prize_draw_private;
revoke all on schema prize_draw_private from public, anon, authenticated, service_role;

create table if not exists prize_draw_private.organizers (
    user_id uuid primary key references auth.users (id) on delete cascade
);

create table if not exists prize_draw_private.document (
    singleton boolean primary key default true check (singleton),
    version bigint not null check (version > 0),
    state jsonb not null
);

revoke all on table prize_draw_private.organizers, prize_draw_private.document
    from public, anon, authenticated, service_role;
alter table prize_draw_private.organizers enable row level security;
alter table prize_draw_private.document enable row level security;

-- These restrictive policies deny client access even if a permissive policy
-- is later added. The function owner must be able to bypass RLS.
drop policy if exists prize_draw_deny_clients on prize_draw_private.organizers;
create policy prize_draw_deny_clients on prize_draw_private.organizers
    as restrictive for all to public using (false) with check (false);
drop policy if exists prize_draw_deny_clients on prize_draw_private.document;
create policy prize_draw_deny_clients on prize_draw_private.document
    as restrictive for all to public using (false) with check (false);

create or replace function prize_draw_private.require_organizer()
returns void
language plpgsql
set search_path = pg_catalog
as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null
       or coalesce(auth.jwt() ->> 'is_anonymous', 'false') <> 'false'
       or not exists (
           select 1 from prize_draw_private.organizers as o
           where o.user_id = caller
       ) then
        raise exception 'Organizer authorization required' using errcode = '42501';
    end if;
end;
$$;

create or replace function prize_draw_private.validate_state(p_state jsonb)
returns void
language plpgsql
set search_path = pg_catalog
as $$
declare
    draw_index numeric;
begin
    if jsonb_typeof(p_state) is distinct from 'object'
       or jsonb_typeof(p_state -> 'participants') is distinct from 'array'
       or jsonb_typeof(p_state -> 'prizes') is distinct from 'array'
       or jsonb_typeof(p_state -> 'drawnPrizes') is distinct from 'array'
       or jsonb_typeof(p_state -> 'currentDrawIndex') is distinct from 'number' then
        raise exception 'Invalid prize draw state' using errcode = '22023';
    end if;

    draw_index := (p_state ->> 'currentDrawIndex')::numeric;
    if draw_index < 0 or draw_index > 2147483647 or draw_index <> trunc(draw_index) then
        raise exception 'Invalid currentDrawIndex' using errcode = '22023';
    end if;
end;
$$;

revoke all on function prize_draw_private.require_organizer() from public, anon, authenticated, service_role;
revoke all on function prize_draw_private.validate_state(jsonb) from public, anon, authenticated, service_role;

create or replace function public.prize_draw_read()
returns table (version bigint, state jsonb)
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
    perform prize_draw_private.require_organizer();
    return query
        select d.version, d.state
        from prize_draw_private.document as d
        where d.singleton;
end;
$$;

create or replace function public.prize_draw_initialize(p_state jsonb)
returns table (version bigint, state jsonb)
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
    perform prize_draw_private.require_organizer();
    perform prize_draw_private.validate_state(p_state);

    return query
        insert into prize_draw_private.document as d (singleton, version, state)
        values (true, 1, p_state)
        on conflict (singleton) do nothing
        returning d.version, d.state;
    if not found then
        raise exception 'Prize draw already initialized' using errcode = '23505';
    end if;
end;
$$;

create or replace function public.prize_draw_save(p_expected_version bigint, p_state jsonb)
returns table (version bigint, state jsonb)
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
    perform prize_draw_private.require_organizer();
    if p_expected_version is null or p_expected_version < 1 then
        raise exception 'Invalid expected version' using errcode = '22023';
    end if;
    perform prize_draw_private.validate_state(p_state);

    return query
        update prize_draw_private.document as d
        set version = d.version + 1, state = p_state
        where d.singleton and d.version = p_expected_version
        returning d.version, d.state;
    if not found then
        raise exception 'Prize draw missing or version conflict' using errcode = '40001';
    end if;
end;
$$;

revoke all on function public.prize_draw_read() from public, anon, authenticated, service_role;
revoke all on function public.prize_draw_initialize(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.prize_draw_save(bigint, jsonb) from public, anon, authenticated, service_role;

-- Remove any other explicit grants left by default privileges or an earlier run.
do $$
declare
    entry record;
begin
    for entry in
        select distinct p.oid::regprocedure as signature, r.rolname
        from pg_catalog.pg_proc as p
        cross join lateral pg_catalog.aclexplode(
            coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
        ) as acl
        join pg_catalog.pg_roles as r on r.oid = acl.grantee
        where p.oid in (
            'public.prize_draw_read()'::regprocedure,
            'public.prize_draw_initialize(jsonb)'::regprocedure,
            'public.prize_draw_save(bigint,jsonb)'::regprocedure
        )
        and acl.grantee <> p.proowner
    loop
        execute format('revoke all on function %s from %I', entry.signature, entry.rolname);
    end loop;
end;
$$;

grant execute on function public.prize_draw_read() to authenticated;
grant execute on function public.prize_draw_initialize(jsonb) to authenticated;
grant execute on function public.prize_draw_save(bigint, jsonb) to authenticated;

commit;
