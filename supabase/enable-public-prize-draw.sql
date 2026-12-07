-- Anyone with the project URL and public key can read and modify this draw.
-- Run only after prize-draw.sql. This preserves existing draw data.
begin;

create or replace function public.public_prize_draw_read()
returns table (version bigint, state jsonb)
language sql
security definer
set search_path = pg_catalog
as $$
    select d.version, d.state
    from prize_draw_private.document as d
    where d.singleton;
$$;

create or replace function public.public_prize_draw_initialize(p_state jsonb)
returns table (version bigint, state jsonb)
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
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

create or replace function public.public_prize_draw_save(p_expected_version bigint, p_state jsonb)
returns table (version bigint, state jsonb)
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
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

revoke all on function public.public_prize_draw_read() from public;
revoke all on function public.public_prize_draw_initialize(jsonb) from public;
revoke all on function public.public_prize_draw_save(bigint, jsonb) from public;
grant execute on function public.public_prize_draw_read() to anon, authenticated;
grant execute on function public.public_prize_draw_initialize(jsonb) to anon, authenticated;
grant execute on function public.public_prize_draw_save(bigint, jsonb) to anon, authenticated;

commit;
