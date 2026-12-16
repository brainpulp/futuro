import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// How many days short of the month's end still counts as a complete upload. A bank
// statement usually has activity on the last day, but a quiet weekend at month end
// should not condemn an otherwise finished month. Anything cut earlier than this is a
// statement that has not been uploaded in full, and every total built from it
// understates real spending.
const COVERAGE_SLACK_DAYS = 3;

// A month also has to have a plausible NUMBER of movements. The date test alone asks
// only "does the last row reach month end", which one hand-entered line satisfies on its
// own: November 2026 had NINE transactions against a median of 274, passed as complete,
// and dragged the three-month baseline to a figure that meant nothing. Judged against
// the median of the six months before it, so it follows the ledger's own rhythm instead
// of a hardcoded expectation.
const COVERAGE_DENSITY = 0.40;
// Floor for the very quiet months, so a genuinely thin December cannot be condemned by a
// busy November. Below this nothing is a month.
const COVERAGE_MIN_TX = 20;

// Some categories arrive in bursts rather than evenly, and a three-month window on one of
// those reports whatever the window happened to catch. Shopping is the live example:
// $9,257 in October 2026 against a $439 median -- a baseline built on that month reads
// $9,854/mo, and one built on the months either side reads far too little. Neither is
// what the owner spends.
//
// A category is LUMPY when its worst month is this many times its median. Measured, not
// named: the code never decides that a category "is" discretionary, only that its spend
// is uneven. On the real ledger the split is unambiguous -- Shopping 21.1x and misc fees
// 9.2x, everything else at or under 3.2x.
const LUMPY_RATIO = 4;
// Below this many months a category has no shape worth judging.
const LUMPY_MIN_MONTHS = 6;
// How far back the prorated average is taken.
const LUMPY_WINDOW = 12;

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const a = [...xs].sort((x, y) => x - y);
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// All the arithmetic lives in monthly_actuals_agg() -- the category group, the internal
// transfers, the vendor precedent for unfiled rows. Doing it in SQL keeps it to one pass
// and, just as importantly, sidesteps PostgREST's silent 1000-row cap: this used to be
// three paged selects, and before the paging existed it dropped two thirds of the ledger
// without a word, taking the most recent months with it.
//
// This function only reshapes and attaches coverage. Changing the SQL needs no redeploy;
// changing either function's SIGNATURE does.
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  );

  const [agg, cov, cats] = await Promise.all([
    supabase.rpc('monthly_actuals_agg'),
    supabase.rpc('monthly_coverage'),
    supabase.rpc('monthly_cat_breakdown'),
  ]);

  if (agg.error) {
    return new Response(JSON.stringify({ error: agg.error.message }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // How far into each month the upload actually reaches. Measured over EVERY transaction
  // in the month, not the category subset: whether a statement was uploaded in full is a
  // property of the upload, and a month with no groceries in its last week is not the
  // same thing as a month that was cut short.
  const coverage: Record<string, {
    lastDay: number; days: number; nTx: number; medianN: number | null; banksMissing: number;
  }> = {};
  for (const c of ((cov.data ?? []) as Array<Record<string, unknown>>)) {
    coverage[String(c.ym)] = {
      lastDay: Number(c.last_day) || 0,
      days:    Number(c.days_in_month) || 0,
      nTx:     Number(c.n_tx) || 0,
      // ⚠ NULL means "no history to judge against", NOT zero. Coercing it to 0 would
      // make the density test vacuous for the first months instead of skipping it.
      medianN: c.median_n == null ? null : Number(c.median_n),
      banksMissing: Number(c.banks_missing) || 0,
    };
  }

  // Three independent ways a month can be unfinished. Each one alone has let a bad month
  // through: the date test misses a nine-row month, the density test misses a month that
  // is busy but has lost a whole account, and neither sees a statement cut on the 23rd.
  const isComplete = (c: typeof coverage[string] | undefined) => {
    if (!c) return true;                                   // nothing measured: don't condemn it
    if (c.lastDay < c.days - COVERAGE_SLACK_DAYS) return false;
    if (c.medianN != null && c.nTx < Math.max(COVERAGE_MIN_TX, c.medianN * COVERAGE_DENSITY)) return false;
    if (c.banksMissing > 0) return false;
    return true;
  };

  // Which categories are lumpy, and what each one averages over the long window.
  // ⚠ `usd` from monthly_actuals_agg stays the anchor: the lumpy part is SUBTRACTED and
  // the prorated part added back. Rebuilding the total from the breakdown would drop the
  // vendor-precedent inference, which lives only in the aggregate.
  const byCat: Record<string, Record<string, number>> = {};
  const allYm = new Set<string>();
  for (const r of ((cats.data ?? []) as Array<Record<string, unknown>>)) {
    const cat = String(r.cat), ym = String(r.ym);
    (byCat[cat] ??= {})[ym] = Number(r.usd) || 0;
    allYm.add(ym);
  }
  const window = [...allYm].sort().slice(-LUMPY_WINDOW);
  const lumpy: Record<string, number> = {};          // category -> prorated monthly figure
  for (const [cat, months] of Object.entries(byCat)) {
    const vals = window.map(ym => months[ym] ?? 0);
    const present = vals.filter(v => v > 0).length;
    if (present < LUMPY_MIN_MONTHS) continue;
    const med = median(vals.filter(v => v > 0));
    if (!(med > 0) || Math.max(...vals) < med * LUMPY_RATIO) continue;
    lumpy[cat] = vals.reduce((a, b) => a + b, 0) / window.length;
  }
  const lumpyAvgTotal = Object.values(lumpy).reduce((a, b) => a + b, 0);
  const lumpyThisMonth = (ym: string) =>
    Object.keys(lumpy).reduce((a, cat) => a + (byCat[cat]?.[ym] ?? 0), 0);

  const num = (v: unknown) => Math.round((Number(v) || 0) * 100) / 100;

  const result = ((agg.data ?? []) as Array<Record<string, unknown>>)
    .map(r => {
      const ym = String(r.ym);
      const c = coverage[ym];
      return {
        ym,
        usd: num(r.usd),
        // Rows the owner never filed, which count as living costs unless their vendor has
        // a precedent. Reported so a month resting on unfiled spend is legible rather
        // than silently folded into the baseline.
        unfiled:  num(r.unfiled),
        unfiledN: Number(r.unfiled_n) || 0,
        // Unfiled money the owner's own vendor history routed OUT of living costs --
        // project labour, mostly. Worth showing: it is the difference between a baseline
        // and a baseline with someone's construction crew in it.
        inferredOut: num(r.inferred_out),
        // Unfiled and no precedent either: counted, but nothing corroborates it.
        unknown: num(r.unknown),
        // Whether the month's statements reach its end. A partial month is not a cheap
        // month, and both clients skip it rather than report a fraction of real costs.
        complete: isComplete(c),
        lastDay:  c?.lastDay ?? null,
        days:     c?.days ?? null,
        // Why a month was rejected, so a client can say which test failed instead of
        // just refusing to use it. Additive: the previous response shape is unchanged.
        nTx:          c?.nTx ?? null,
        medianN:      c?.medianN ?? null,
        banksMissing: c?.banksMissing ?? null,
        // The same month with its lumpy categories prorated over LUMPY_WINDOW instead of
        // charged where they fell. This is the figure a BASELINE should average; `usd`
        // remains what was actually spent that month. Both are reported, because the
        // difference between them is itself worth seeing.
        smoothedUsd: num(num(r.usd) - lumpyThisMonth(ym) + lumpyAvgTotal),
        lumpyCats:   Object.keys(lumpy).sort(),
      };
    })
    .sort((a, b) => a.ym.localeCompare(b.ym));

  return new Response(JSON.stringify(result), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
