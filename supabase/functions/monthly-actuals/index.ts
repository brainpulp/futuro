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

  const [agg, cov] = await Promise.all([
    supabase.rpc('monthly_actuals_agg'),
    supabase.rpc('monthly_coverage'),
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
      };
    })
    .sort((a, b) => a.ym.localeCompare(b.ym));

  return new Response(JSON.stringify(result), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
