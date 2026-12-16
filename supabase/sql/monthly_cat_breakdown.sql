-- Per-category, per-month spend for the "monthly expenses" group. Deployed in the gastos
-- project; this file is the repo's copy (migrations are not versioned here).
--
-- monthly-actuals uses it to find the LUMPY categories — the ones whose spend arrives in
-- occasional bursts rather than evenly — so it can prorate them over twelve months
-- instead of letting one burst dominate a three-month baseline. Shopping is the live
-- example: $9,257 in October 2026 against a $439 median, which made the reported
-- baseline $9,854/mo with that month in the window and far too little without it.
--
-- ⚠ Lumpiness is MEASURED, never named. The code does not decide that a category "is"
-- discretionary — the owner's standing rule is that nothing here classifies on meaning.
-- It only observes that a category's spend is uneven. On the real ledger the split is
-- unambiguous: Shopping 21.1x and misc fees 9.2x, everything else at or under 3.2x.
--
-- ⚠ EXECUTE revoked from PUBLIC, anon AND authenticated; granted to service_role only.
-- The anon key ships in a public repo, and Supabase grants EXECUTE to anon/authenticated
-- directly, so revoking from PUBLIC alone leaves them with it.

create or replace function public.monthly_cat_breakdown()
returns table(ym text, cat text, usd numeric)
language sql security definer set search_path to 'public'
as $function$
  -- ⚠ Filed rows only. Unfiled rows carry no category by definition, so they can never
  -- belong to a lumpy category; the caller keeps monthly_actuals_agg()'s `usd` as the
  -- anchor total and only SUBSTITUTES the lumpy part. Rebuilding the sum from this
  -- breakdown would silently drop the vendor-precedent inference, which lives only in
  -- the aggregate.
  with grp as (
    select array_agg(c.v) cats
    from settings s,
         lateral jsonb_array_elements(s.groups) g,
         lateral jsonb_array_elements_text(g->'categories') c(v)
    where g->>'name' = 'monthly expenses'
  )
  select t.ym, t.cat, round(sum(abs(t.usd)), 2) as usd
  from transactions t, grp
  where t.deleted_at is null
    and t.usd < 0
    and t.cat = any(grp.cats)
  group by t.ym, t.cat
$function$;

revoke execute on function public.monthly_cat_breakdown() from public, anon, authenticated;
grant  execute on function public.monthly_cat_breakdown() to service_role;
