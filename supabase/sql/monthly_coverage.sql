-- Whether a month's upload is COMPLETE. Deployed in the gastos project; this file is the
-- repo's copy so the definition is not lost (migrations are not versioned here).
--
-- ⚠ EXECUTE is revoked from PUBLIC, anon AND authenticated, and granted to service_role
-- only: the anon key ships in a public repo. Supabase's default privileges grant EXECUTE
-- to anon/authenticated DIRECTLY, so revoking from PUBLIC alone leaves them with it.
-- Name all three, then check has_function_privilege for each.
--
-- This function only MEASURES. monthly-actuals decides what counts as complete, so the
-- thresholds live in one place and can move without a migration.

drop function if exists public.monthly_coverage();

create function public.monthly_coverage()
returns table(ym text, last_day integer, days_in_month integer, n_tx bigint,
              uncat_n bigint, uncat_usd numeric,
              median_n numeric, banks_missing integer, banks text[])
language sql security definer set search_path to 'public'
as $function$
  -- Coverage is a property of the UPLOAD, so every test looks at every transaction in the
  -- month, never at the subset that happens to fall in one category group. Three tests,
  -- because each one alone has let a bad month through:
  --
  -- 1. last_day / days_in_month -- does the statement reach the end of the month? A
  --    statement cut on the 23rd is not a cheap month, it is an unfinished one.
  -- 2. n_tx vs median_n -- does it have a plausible NUMBER of movements, judged against
  --    the six months before it? ⚠ The date test alone asks only whether the LAST row
  --    reaches month end, which a single hand-entered line satisfies on its own:
  --    November 2026 had NINE rows against a median of 274, passed as complete, and
  --    dragged the three-month baseline to a figure that meant nothing.
  -- 3. banks_missing -- has every bank that reported in each of the three preceding
  --    months reported in this one? A month can be dense and still have lost a whole
  --    account; Citibank stopped reporting after October 2026 while Santander kept going.
  with m as (
    select t.ym,
           max(extract(day from t.date))::int                             as last_day,
           extract(day from (date_trunc('month', to_date(t.ym,'YYYY-MM'))
                             + interval '1 month - 1 day'))::int          as days_in_month,
           count(*)::bigint                                               as n_tx,
           count(*) filter (where coalesce(t.cat,'') = '' and t.usd < 0)  as uncat_n,
           coalesce(sum(abs(t.usd)) filter
                    (where coalesce(t.cat,'') = '' and t.usd < 0), 0)     as uncat_usd,
           array_agg(distinct t.bank) filter
                    (where coalesce(t.bank,'') <> '')                     as banks
    from transactions t
    where t.deleted_at is null and t.date is not null
    group by t.ym
  )
  select m.ym, m.last_day, m.days_in_month, m.n_tx, m.uncat_n, m.uncat_usd,
         -- ⚠ NULL for the first months, where there is no history to judge against. The
         -- caller must treat NULL as "cannot tell", never as zero, or the density test
         -- becomes vacuous exactly where the ledger is thinnest.
         (select round(percentile_cont(0.5) within group (order by p.n_tx))
            from m p
           where p.ym < m.ym
             and p.ym >= to_char(to_date(m.ym,'YYYY-MM') - interval '6 months','YYYY-MM')
         )::numeric                                                       as median_n,
         (select count(*)::int from (
              select unnest(p.banks) b from m p
               where p.ym < m.ym
                 and p.ym >= to_char(to_date(m.ym,'YYYY-MM') - interval '3 months','YYYY-MM')
               group by 1 having count(*) >= 3
            ) req
            where not (req.b = any(coalesce(m.banks, array[]::text[])))
         )                                                                as banks_missing,
         m.banks
  from m
$function$;

revoke execute on function public.monthly_coverage() from public, anon, authenticated;
grant  execute on function public.monthly_coverage() to service_role;
