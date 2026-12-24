# Futuro — Claude Instructions

## READ MAP.md FIRST
`MAP.md` is the conceptual map: the layers and who owns which number, the exact order of
operations inside one simulated month, the conservation laws, the register of places the
same money can be counted twice, and the units/scope mismatches. Read it before touching
anything that moves money, and check a change against its §7 checklist before claiming a
number is correct. This file is the history of what went wrong; MAP.md is the structure
that must stay true.

⚠ **MAP.md is also the app's own map panel** — the "map" button in the desktop top bar
fetches `MAP.md` and renders it with `_mdRender()`. There is deliberately no second copy:
a map that can drift from the code it certifies is worse than none. Keep MAP.md to the
Markdown subset the renderer handles (h1–h3, paragraphs, `---`, fenced code, ordered and
unordered lists, tables, inline code/bold/italic) — anything else renders as plain text.
`map.js` asserts the section, table and row counts, so adding a section means updating it.
Not in mobile.html: the phone ships no CDN and stays lean, and the map is a desk-side
reference.

## Session start protocol (ALWAYS do this first)
0. **Read `MAP.md` end to end.** Not skimmed, not "I remember it" — the recurring failures
   have all come from working off recollection instead of the structure. Before any change
   that moves a number, name the layer that owns it (§1), locate it in the month (§2), and
   run §7 afterwards. Costs one file read; the alternative has cost far more.
1. Run `_selfTest()` via Chrome MCP on the open Futuro tab (localhost:8765 or GitHub Pages)
2. One call: `mcp__Claude_in_Chrome__javascript_tool` with `text: "_selfTest().summary"`
3. If 59/59 passed → continue. If any fail → fix before touching anything else.

**No browser available?** (remote/CI sessions) Run the suite headlessly with jsdom:
```bash
npm install --no-save jsdom          # once per container
NODE_PATH=$PWD/node_modules node selftest.js index.html
```
The runner loads index.html in jsdom, strips CDN `<script src>` tags, stubs
`getContext()` (jsdom has no canvas backend — without the stub the page script aborts
partway and later `const`s stay in TDZ), then calls `window._selfTest()`.
Note `S`, `EMPTY` and `_DEAL_COLORS` are `let`/`const`, so they are NOT on `window` —
reach them with `window.eval(...)`, not `window.S`.

## What it is
Single-file HTML/JS retirement net-worth projector. No build step.
- Repo: https://github.com/brainpulp/futuro
- Deployed: https://brainpulp.github.io/futuro/
- Local dev: `python3 -m http.server 8765 --directory ~/futuro` (or node save-server.js)
- Edit only: `~/futuro/index.html` (~8000 lines) — plus `mobile.html` (phone view)

## mobile.html — phone view
A separate lightweight page that **reuses index.html as its engine** rather than
duplicating the simulation. It loads `index.html?engineonly=1` in a hidden iframe and
drives it with `contentWindow.eval(...)`.
- `engineonly=1` makes index.html skip `loadScenarios()`, all network sync and UI init,
  and set `window._engineReady`. Nothing then races with or overwrites the injected `S`.
- Never duplicate sim logic into mobile.html — inject `S` and call `runSim()` in the frame.
- Scenario sources, in order: `#s=` URL hash (gzip+base64url) → newest of
  (`futuro_state` in Supabase, `localStorage.futuro_scenarios`) → `EMPTY`.
- No CDN and no chart library: the area chart is hand-rolled inline SVG.
- Controls: spend, return, volatility, early crash, inflation, horizon, median toggle,
  cost toggle, per-asset sale price + year steppers, per-income enable/remove **plus
  name/amount/age-span**, add/remove businesses, per-expense name/amount/date/enable/
  delete + add, a scenario picker when more than one exists, and scenario-level fields
  (liquidBase, startAge, assetAppreciation, sellCostRate, propertyTaxRate, borrowRate).

### mobile.html — base spend from Gastos
"Use what you actually spend" sets monthly spending to the mean of the **last three
complete months** from `monthly-actuals`, which sums only the categories in the
`monthly expenses` group in gastos settings. "Complete" means the month's statements
reach its end — see the `monthly-actuals` section; a month cut short is skipped and named
in the caption, never quietly averaged in.
- Applying it marks `sp` as touched, so the figure PERSISTS and the desktop sees the same
  number. It is not a display-only overlay.
- Dragging the spend slider is an explicit manual override and switches tracking off;
  the choice lives in `localStorage.futuro_mobile_spend_src`.
- The value is clamped to the slider's own min/max/step, so the control and the number it
  reports can never disagree.

### mobile.html — nothing may move while a control is being dragged
Two separate bugs presented identically, as "the page scrolls on its own while I move a
slider". Both are fixed; neither fix should be reverted without reading the other.
- ⚠ **Ranges are `touch-action:none`, NOT `pan-y`.** `pan-y` was added when a scroll
  starting on a slider rewrote the plan, and it does prevent that — by letting the browser
  claim any gesture with a vertical component. A thumb drag always has one, so the browser
  decides mid-drag that you meant to scroll and the slider stops following your finger.
  `none` reserves a gesture that STARTS on the track for the slider; label rows, card
  padding and the 16 px gap under each slider stay scrollable. `zoomtap.js` guards it.
- ⚠ **Nothing above the controls may change height during a render.** `render(false)` runs
  on every slider input and the MC pass is debounced 400 ms behind it, so anything that
  empties on the first pass and fills on the second shoves every control below it — under
  a finger that is mid-drag.
  - `renderMC` must NOT clear the note when bands are absent; it returns and leaves the
    previous text. A stale caption for 400 ms is recoverable, a moving layout is not.
  - The caption is TWO elements: `#mcWhat` never changes (so it can never re-wrap) and
    `#mcNote` carries only the short result line, with its two lines reserved in CSS. As
    one paragraph the wording changed with the result and re-wrapped to a different line
    count, which shifted everything below by ~15 px exactly as the drag ended.
  - `steady.js` measures `body.scrollHeight` and the slider's own `getBoundingClientRect`
    across the whole render cycle and asserts neither moves.

### mobile.html — the market spread on the chart
The verdict counts 150 simulated markets while the curve draws one, so a rising curve sat
above "a meaningful share of market paths do not [survive]" with nothing connecting them.
`simulate()` now passes the MC's own percentile bands through (`band: {ages, p10, p50,
p90}`) and the chart draws the worst tenth as a dashed `--bad` line.
- ⚠ The bands are **yearly** and **liquid-only**; the chart is a **monthly** series of
  cash AND property. They are drawn at integer ages against the CASH area for that reason
  — overlaying them on the stacked total would be a units error.
- The y-scale is widened to include the visible p10, capped at `-hi * 0.55` so a deep
  downside cannot squash the plan into a stripe.
- **p90 is the top of the haze, CLAMPED, never a line.** Over thirty years a good market
  runs far above the projection: as a *line* it sat pinned along the top edge carrying no
  information, and scaling to fit it flattens the plan into a stripe. As the top of a
  filled band, clipping reads correctly as "and higher".
- **The projection itself fades** (`fadeLiq`/`fadeIliq` gradients, left→right). A crisp
  fill out to age 95 claims a certainty nothing here has; the verdict beside it is
  counting 150 markets.
- `#mcNote` states the failing share and the age the worst tenth runs dry. When p10 never
  crosses zero it says the failures are rarer than one in ten, rather than implying the
  band is the worst case.
- Bands only exist on the `withMC` pass (debounced ~400 ms), so every consumer must handle
  their absence.
- ⚠ **No backticks anywhere inside the `win.eval(\`…\`)` template** — including in
  comments. One backtick in a comment ends the template early and the whole injected
  program fails to parse, which presents as the phone hanging on "Starting engine…".

### mobile.html — this month's allowance (`#moCard`)
"Este mes, si retirás menos de tanto, las cosas siguen de acuerdo al plan." The card sits
directly under the verdict and answers exactly that, from `monthPlan()` in index.html —
the simulation's own row for the current calendar month, never a twelfth of a year.
- **It measures a CHOSEN plan, not the active scenario**, picked in `#planRef` and kept in
  `localStorage.futuro_mobile_planref`, defaulting to "Base". ⚠ The active scenario is
  often a what-if: measuring the allowance against one called "crisis 1" quietly turns a
  stress test into a budget — $3,500/mo where the real plan says $7,000. The name is
  always visible on the card for the same reason.
- The split is **yours to choose** vs **already committed** (obra payments, scheduled
  one-offs, property tax). ⚠ `committed` is the REMAINDER (`total − discretionary`), never
  a second sum of its own parts, so the two can never fail to add up.
- ⚠ **Only a DATED balance may be compared.** An undated figure is the scenario's own
  saved `liquidBase`, so "level with the plan" would be the plan measured against itself.
  Worse one level down: a sync WRITES `liquidBase`, so right after one the balance IS the
  plan's opening cash. Equality to the cent is reported as "the figure the plan starts
  from — nothing to be ahead or behind of yet", never as a verdict.
- ⚠ **A surplus is a buffer, not a raise.** The allowance never moves when cash is ahead.
- ⚠ **`fmt()` is wrong for a number you spend against.** It rounds to the nearest thousand,
  so a $451/mo catch-up printed as "$0k/mo" — i.e. as free — and a $6,180 allowance as
  "$6k", which is $180 of permission the plan never gave. `fmtS()` prints the exact value
  under $10k. Use it for allowances, catch-ups, budgets and room; keep `fmt` for balances.
- ⚠ `#moNote` reserves **4** lines (`calc(4 * 1.4em + 9px)`). It sits above every control,
  so a branch that wrapped to a fifth line would shove the sliders mid-drag. `fit.js`
  measures every branch against the reserved height; `mmonth.js` asserts the spend
  slider's document position is identical across all of them.
- `monthStatus(plan, actual)` is the drift: `ahead` / `on` / `behind` against a band of
  `max(month's total, 1% of opening cash)`, plus the per-month cost of closing a shortfall
  over the months the plan has left.

### mobile.html — room left on the obras (`#obraCard`)
"Cuánto más puedo gastar del presupuesto de cada proyecto sin apartarme del plan."
`projectHeadroom()` (index.html) binary-searches each tracked project's `budget` for the
largest addition at which the deterministic line still never runs out of cash.
- An **active project** is an `installments` expense with a `gastosCategory` and a budget —
  the only ones where "what is left" is a measured number rather than a guess.
- ⚠ **ONE POT, not one allowance each.** Every peso comes out of the same cash, so spending
  one project's room spends the others'. Each figure is computed as if that project were
  the only addition; they differ only by TIMING (money due in 2027 costs more forgone
  compounding than the same money in 2031). The card says so in its own hint.
- ⚠ **It is a BREAKING POINT, not a budget**, and it ignores the markets entirely — the
  Monte Carlo already fails a share of paths with none of it spent.
- ⚠ **A project whose payment slots have all elapsed spends nothing** from here on, because
  `_effInstall` spreads `budget − spent` over the slots STILL TO COME. No raise can reach
  it, so the search concluded that nothing ever breaks the plan and printed the entire
  cash floor as headroom — the most generous possible lie. Flagged `spends: false` and
  shown as "schedule": move the dates forward before asking what it costs.
- ⚠ **The search must restore `budget` AND `installTotal` in a `finally`.** A thrown sim
  would otherwise leave the owner's own budget raised by whatever it last probed.
- ⚠ **~25 simulations per project**, so it is lazy: the card is a `<details>` collapsed by
  default, computed on `toggle` and cached against a signature of the inputs it depends
  on. Whether the card EXISTS is decided without simulating anything — a tracked
  installment plan is the whole requirement — or every render would cost 75 sims to
  decide whether to show a collapsed summary.
- Not on the desktop yet. `projectHeadroom()` is engine-side and shared, but
  `renderProjectBudgets()` re-renders on every `go()`, so surfacing it there needs the
  same lazy discipline.
- Tests: `head.js` (engine, 17), `mobra.js` (phone, 17).

### Spending guardrails — adapting to the market
`runSim(_, _, {flex:true})` cuts discretionary spending when the plan falls behind and
restores it when it catches up. Off by default; the phone runs BOTH Monte Carlos and
reports them side by side (`#mcFlex`), because fixed spending is the pessimistic bound.
- Full detail in **MAP.md §2**, including the two references that ratchet to zero and why
  the plan's own per-age withdrawal rate is the one that has an equilibrium.
- Defaults: `flexFloorPct` 70 (floor = 70% of base living cost), `guardBand` 20,
  `guardStep` 10. `S.flexOn` (default false) is the switch; `opts.flex` still overrides it
  per run, which is what lets both readings be computed over one seed.
- UI: phone `#flex` in the chart card, dials in "Everything else"; desktop `#flexOn` plus
  `#flexFloorPct`/`#guardBand`/`#guardStep` in settings.
- ⚠ **`_planWR` strips `crashYears` while building the reference**, restoring it in a
  `finally`. A stress test is a "what if", not an expectation — left in the reference the
  plan *expects* the crash, is never behind schedule, and turning adaptation on during a
  −35% stress test changed nothing at all.
- ⚠ **The toggle cannot move an unstressed deterministic curve.** With no crash set the
  drawn line IS the plan, so it never falls behind itself; only sampled markets and crash
  years diverge from the assumption. It therefore changes every MC-derived figure and
  leaves the solid curve alone. The phone's switch label says so, or it reads as broken.
- ⚠ **Both MC runs must share a `seed`.** Different markets + a ±3pp sampling error at 150
  paths reported adapting as WORSE than not adapting, which is impossible.
- ⚠ Report `flexAvgMult`, not `flexMinMult` — the deepest cut saturates at 100%.
- Measured gain (2M liquid, 6% return, 16% vol, 33 yr): +14pp at $5k/mo, +16pp at $6k,
  +12pp at $7k, ~+1pp at $9k. It rescues borderline plans, not doomed ones.

### mobile.html — withdrawal rate
`#wrCard` shows what the plan draws each year on two denominators, from `cur.wr` (built in
`simulate()`, ALWAYS — unlike the ledger it is not gated on a card being open).
- `net = spending − income`. Sale proceeds are **not** income here: selling a house
  converts illiquid to liquid, it is not a draw on savings.
- ⚠ **The first plan year is partial** (the sim opens at the current month), so its raw
  total is a few months of spending against a full year's portfolio — about 2.5% where the
  truth is 6%. `wr` annualises (`net × 12 / months`) and the card says how many months it
  rests on. Never show the raw figure for that year.
- Denominators are the balances at the START of the year, taken from the preceding month,
  with the first month inferred from its own flows — the same trick the ledger uses, so
  the two can never disagree.
- **"Of everything" is not comparable to the 4% rule.** That rule is about a liquid
  portfolio; property in the denominator makes the rate look lower than what you can
  actually spend. It is a "how much of this depends on selling something" gauge.
- `pctLiq` is null once opening cash ≤ 0. Both the year row and the detail row then render
  **nothing** rather than a dash, which reads as a missing number instead of an undefined
  one.
- ⚠ **`wr` is a PER-MONTH record set, not per year.** `wrAgg(records)` is the single
  aggregation: the card feeds it the first year's months, each ledger row feeds it its own
  (`g.wrSel`). Two derivations of one percentage is how a headline and a ledger come to
  disagree — `wr.js` asserts they match.
- Every grain is **annualised** (`net × 12 / months`), so a month row and a year row are
  directly comparable. Raw, a month's draw against a full portfolio is a twelfth of the
  truth and 0.5% reads as wonderful news.
- ⚠ **One-offs are NOT annualised.** Scaling a lump is a category error: $120k of one-time
  costs inside a five-month stub year, scaled by 12/5, reported 24% where the truth is 18%
  — a car bought once read as a car bought every five months. `wrAgg` annualises
  `net − once` and adds `once` at face value; a full 12-month year is unchanged. The card
  also splits the two, so a high year reads as "6% ongoing plus a car" rather than as a
  spending problem.

### mobile.html ↔ cloud sync
Edits autosave (700 ms debounce) to localStorage **and** to the one `futuro_state` row both
apps share. ⚠ Sign-in, session, merge and saving live in index.html's `_cloud` / `_gate`
(see "Sign-in and cloud" below); the phone reaches them through the engine frame and only
supplies `cloud.hooks` (`local` / `adopt` / `recover`). Never give it a second client.
- ⚠ **Saving uses `materialize()`, NOT `readControls()`.** `readControls()` flattens
  `expMultiplier`, `expenseCurve` and `yieldCurve` so the phone's sliders are the whole
  story — correct for simulating, catastrophic if persisted, since it would wipe a baked
  curve the desktop owns. `materialize()` writes back only fields in the `touched` set,
  so merely opening the phone can never rewrite anything.
- Touching spend clears `expenseCurve`, touching return clears `yieldCurve` — otherwise a
  baked per-age curve overrides the edit on the desktop and the change looks ignored.
- A scenario from `#s=` or an inlined build is `readOnly`: it renders and simulates but
  never saves, so opening someone's shared link cannot overwrite your own plan.
- ⚠ **The built-in `EMPTY` fallback is `readOnly` too, and must stay that way.** It is not
  user data, and merge-by-name means a demo scenario called "Base" outranks the real
  "Base" once it is newer. This is easy to hit: an iOS home-screen app gets a fresh
  storage partition, so the phone legitimately starts with nothing, falls back to the
  sample, and any edit would otherwise publish the sample as the user's plan. It already
  happened once — the cloud row had to be backdated to 2000-01-01 to defuse it.
- ⚠ **index.html's `beforeunload`/`visibilitychange` savers MUST stay inside
  `if (!_engineOnly)`.** In engine-only mode `loadScenarios()` never runs, so `SCENARIOS`
  is `[]` — persisting that writes an empty scenario list over the real one. Because
  mobile.html embeds index.html in a hidden iframe, every navigation away from the phone
  view used to wipe `futuro_scenarios` on that device.
- Detail sections are `<details class="card">`, collapsed by default, each with a `.cnt`
  summary so the closed state still says what is inside. Browser tests must open them
  (`d.open = true`) before interacting, and again after clicking "Undo my changes".
- Browser tests: `#sp` has `step="250"`, so slider values snap — assert on aligned
  numbers. Navigating to `mobile.html#s=…` from `mobile.html` is a same-document hash
  change and does NOT reload; force a `reload()`. Build scenario fixtures from the
  engine's own `EMPTY` — a hand-written sparse scenario makes `runSim()` return a final
  row of `NaN`, which the UI then shows as a plausible-looking `$0k`.
- ⚠ A one-off dated earlier in the START year never fires: the sim opens at the *current*
  month. `renderExpenses` flags those `_past` ("already spent") — without it, editing the
  amount silently does nothing and looks broken. Four of the sample scenario's five
  project costs are in this state.
  - One-offs therefore expose a **month** select as well as an age. Without it every cost
    at the start age lands in January, which is behind the sim's opening month for most of
    the year, and no amount of editing can rescue the money. The desktop shows those costs
    as ordinary future spending while equally never spending them — mobile is the only
    place that says so, which reads as "the phone has the wrong data".
- Chart range buttons (`#zoom`: 5/10/20 yr, All) clip the series to the next N years and
  rescale both axes to that window. It is a VIEW preference: kept in
  `localStorage.futuro_mobile_zoom`, never written into the scenario, and the handler
  redraws via `chart(cur.series)` without re-simulating or calling `markDirty()`.
  ⚠ `visible()` must feed BOTH the drawing and the pointermove readout — if only one uses
  it the tooltip reports a different age than the point under your finger.
- ⚠ **The three head tiles are WHOLE-PLAN figures; the curve below them is windowed.** That
  reads as a contradiction — a curve that never nears zero above "Lowest cash −$3.99M",
  whose trough is simply at age 95 outside a 20-yr view. It was reported three times as a
  bug. Each tile therefore prints the age it refers to (`#kNWAt`/`#kMinAt`/`#kMCAt`), and
  `syncRange()` captions the chart with the visible span vs the plan span, calling out in
  `--warn` when the trough falls outside the window. Floor the ages, never round: the last
  monthly point is age N month 12, and rounding says the plan runs a year past the tiles.
- Dragging the chart pins a crosshair: dashed cross, a dot on the total curve, and the
  amount + age drawn on the curve itself. It deliberately does NOT clear on
  pointerup/pointerleave — reading the value after lifting your finger is the point.
  - `markAge` stores an AGE, not an index, so the pin survives a re-simulation and a zoom
    change. It is drawn inside `chart()`'s single `innerHTML` write, so any redraw keeps
    it; drawing it separately would be wiped by the next `chart()` call.
  - If the pinned age falls outside the zoom window it is hidden rather than clamped —
    clamping would silently point at a different year.
  - Labels use `paint-order="stroke"` with a `--card`-coloured stroke as a halo, otherwise
    they are unreadable over the filled areas.
  - The pointermove guard is `pointerType === 'mouse' || e.buttons`: touch only reports
    moves while in contact, and a mouse should still track on hover. A synthetic
    `PointerEvent` with neither set is correctly ignored — tests must set `pointerType`.
- A condensed result bar (`#stick`) mirrors the verdict + net worth + MC while scrolling.
  It is `position:fixed` (not sticky) so it never occupies layout space, revealed by an
  IntersectionObserver on `#head`, and `aria-hidden` since it duplicates that card.
- ⚠ **`#wrNote` and `#mcFlex` reserve their height** (`min-height` for 3 and 4 lines). Both
  sit ABOVE the controls and both re-wrap with the numbers, so an unreserved line growing
  mid-drag shoves every slider under the moving finger — the same class of bug as the
  `renderMC` blanking. The 4% explainer was split out of `#wrNote` into a static `.wrwhat`
  paragraph for the same reason `#mcWhat` is separate from `#mcNote`.
- ⚠ Text-input handlers must NOT call `renderLists()`: replacing the node that is mid-blur
  throws "node to be removed is no longer a child". Update the field in place, then
  `render(true)`. Only button clicks may re-render the list.
- Sale-year steppers must handle BOTH shapes: plain `S.properties` (`saleAge`/`hold`) and
  migrated deals (`exit.date` as `YYYY-MM`, year 2100 = hold). `assetsOf`/`applyEdits`.
- ⚠ Never commit real scenario data into mobile.html — the repo is public and deployed.
- ⚠ **`engineonly=1` skips `projectActualsSync()`, which the SIMULATION depends on.**
  `runSim` counts installments already paid as `floor(_projActual(cat) / perPayment)` for
  any expense with a `gastosCategory`. With `_projectActuals` empty in the frame that
  returns 0, the engine falls back to counting elapsed *time*, and re-spends budgets
  Gastos shows were spent years ago — Carhué and Arcos alone made the next two years look
  catastrophic. mobile.html therefore fetches `project-actuals` and injects it with
  `win.eval('_projectActuals = …')` BEFORE the first `simulate()`. Anything else added to
  the `if (!_engineOnly)` branch that the engine reads must be injected the same way.
- The chart plots the MONTHLY series (`d.monthly`), not the yearly rows, so ages are
  fractional (month as a twelfth) and points are matched by proximity, never equality.
  `minLiq`/`minAge`/`minMo` are monthly, so a yearly chart could never put the trough
  marker on the line. "Net worth at end" reads the last MONTHLY record for the same
  reason — the yearly roll-up differs from the curve's right-hand end.

### mobile.html — the verdict states an outcome, never an input
The headline read **"Money lasts to 88"** — which is the end age the owner had just typed
into the plan. True, and worth nothing: 88 is where the simulation stops looking, not
something the plan earned.
- `ok` → **"You'd leave $13.3M"** (`fmt(r.finalNW)`). What is left at the end is the thing
  the plan actually produces.
- `bad` → **"Doesn't hold"**. ⚠ The ruin AGE is a real output, so it moved into the
  sub-line ("Cash goes negative at 74 — …") rather than being dropped.
- `warn` → **"Tight but holds"**, unchanged, and deliberately carrying NO leftover figure:
  a quarter or more of its markets fail, so one big number from the single drawn path
  would read as a promise.
- ⚠ The verdict is the topmost element on the page. `verdict.js` asserts all three states
  occupy the same height at 320 px — a state that wrapped would move every control below.
- ⚠ A fixture for the tight band must actually land in it (survives deterministically,
  `mc < 75`). An early one ruined instead and the branch silently skipped while printing
  "ok". `liquidBase 2.6M / $5,000 mo / 5% / σ24` lands there.

### mobile.html — pull to refresh
Dragging down at the top reloads the page. An iOS home-screen app has no browser chrome
and therefore no native pull-to-refresh, which is exactly why it has to be built.
- A **reload** is the honest implementation: it re-reads the cloud scenario, re-runs the
  gastos and project-actuals fetches, and revalidates the page itself — the last of which
  is what fixes "I am looking at a cached copy from yesterday".
- ⚠ **Flush a pending save first.** `markDirty()` debounces 700 ms, so reloading on top of
  an in-flight edit drops it: `clearTimeout(saveTimer); await persist();`.
- ⚠ **Arms only at `scrollY === 0`, and never on something that owns its own gesture**
  (`input[type=range]`, `#chart`, buttons, selects, summaries). Sliders are
  `touch-action:none` precisely so a drag belongs to them, and the chart tracks
  pointermove for its crosshair — stealing either resurrects the "the page moves while I
  drag" bug. `ptr.js` asserts a chart drag and a scrolled-down drag both do nothing.
- `touchmove` is registered **non-passive**: `preventDefault()` is what stops the
  browser's own rubber-band fighting the indicator. `touchstart`/`touchend` stay passive.
- ⚠ The indicator is `position:fixed` — it must never occupy layout space, or it would
  push every control down as it appears, mid-gesture. It reveals from `-44px` to `0` and
  **stops**; letting it travel with the finger walked an opaque bar down over the verdict
  card. Fully visible == "let go", since it reaches 0 exactly at the trigger distance.
- Resistance is `dy * 0.5`, trigger at 70 px of pull.

### Home-screen install (iOS)
`mobile.html` is installable via Safari → Share → Add to Home Screen. It launches
standalone (no browser chrome) because of `apple-mobile-web-app-capable`.
- ⚠ iOS reads **`<link rel="apple-touch-icon">` only** for the home-screen icon — it
  ignores `manifest.icons`, SVG and `data:` URIs. That link must point at a real PNG
  (`icon-180.png`), by RELATIVE path: the site is served from `/futuro/`, so a leading
  slash resolves to the wrong origin root. Icons are generated by hand-written PNG
  encoding (see git history) since no image library is available in this environment.
- `manifest.webmanifest` exists for Android/Chrome; iOS does not use it.
- ⚠ An iOS home-screen app gets its **own storage partition, separate from Safari**, so
  `localStorage` starts empty there and it registers as a NEW device row
  (fresh `futuro_sb_id`). It repopulates from Supabase on first launch — which only works
  because cloud sync exists. Merge-by-name means the extra row is harmless.
- No service worker: with no network the app will not start. Add a network-first one if
  offline launch is ever wanted (network-first, so a stale cache can't pin old code).

## tools/ — the monthly inspection
`tools/inspect.js` is the self-check the owner asked for twice. It runs the REAL engine
against the REAL scenario and reports only what changed or needs a decision. A scheduled
task fires it monthly and pushes the result to his phone.

- `tools/harness.js` loads index.html in jsdom. ⚠ The canvas stub must be installed in
  `beforeParse` — `_initVigBitmaps` builds emoji bitmaps in an IIFE at parse time, so a
  stub applied after `new JSDOM` arrives too late and the script dies on `.font`.
- `node tools/inspect.js entrada.json [--json]`. The input carries the scenario, the
  Gastos aggregates and the IBKR live row; the script invents nothing.
- Checks, in order: **inputs first** (is the cash dated? are the statements complete?),
  then living costs vs plan, unfiled spend, obras, plan health, data defects.
- Three severities: `atencion` (needs a decision) · `nota` (worth knowing) · `ok`.
  The verdict is the count of `atencion`, and **"nothing requires your attention" is a
  valid month** — the whole point is to worry only when it is genuine.
- ⚠ Defects are grouped BY DEFECT, not by property. Fifteen lines saying the same thing
  about fifteen assets do not get read, and what is not read warns of nothing.

### The three rules this file exists to enforce
Each one is the fix for a real wrong answer given to the owner:
1. ⚠ **A Gastos total is a FLOW.** Never a cost basis, a valuation or a price. Taking the
   `carhué operacion` tag ($104,448) as Carhué's purchase price was wrong by $196,000,
   and nothing in the app could contradict it because **there is no field for what a
   property cost**. Where the number is absent the answer is "no consta", never a figure
   that looks close.
2. ⚠ **Check freshness before concluding anything.** A balance with no `liquidAsOf` and a
   month of statements cut short both produce confident, wrong readings.
3. ⚠ **Never classify a transaction from its text.** Standing instruction from the owner.

### Known open defects it reports today
- Seven deals carry `sellingCosts: 0`, which masks the 8% global: ~$220k of commission
  never charged, $773k of overstated final net worth. The `_migSellCosts` migration only
  strips the zero from ids starting `deal_prop_`, and his are `deal_carhue`, `deal_arcos`…
- No deal has an acquisition cost field at all (`acquiredFor` / `acquiredOn`).
- `_ibkrFresh()` (desktop) prefers localStorage unconditionally while `ibkrFresh()`
  (phone) takes the newer of cache and scenario. Two apps, two answers — MAP §1 violation.
  The desktop therefore dates the balance with its own cache's clock.

## Standing instruction from the owner: do not ask about ORDER
*"No me preguntes más el orden en que hacer las cosas, porque eso me obliga a intervenir
inútilmente. Hacer las cosas y punto."* When several agreed items are open, do them all.
Ask only about a decision whose answer CHANGES the work — a price, a threshold, a
trade-off only he can settle — never about sequencing, and never to re-confirm something
he has already said. He has told me twice; the second time he was annoyed, rightly.

Corollary: when he has already given a figure ("Carhué de mínima $650.000"), it is a
decision, not an opinion to check back on. Apply it.

## Pre-commit UI review (ALWAYS before committing any UI change)
Before declaring a UI change done, scan for obvious gaps:
1. **Branch parity** — if one conditional branch (e.g. `type=oneoff`) gets fields A+B, check every other branch has what it needs.
2. **Cross-function parity** — if a parallel function already handles the same case fully (e.g. `_dealCapBlock` for installments), use it as a checklist. Go field by field.
3. **User completeness test** — read the rendered section and ask: "does a user have everything they need to fill this in?"
4. **Render path check** — confirm which function actually renders the visible UI (`_renderDealSubItem` not `_dealCapBlock` for deal expand cards). Editing the wrong function = silent no-op.

## Commit, push & MERGE protocol (ALWAYS after any code change)
1. Run `_selfTest()` → all must pass
2. `git add -A && git commit -m "..." && git push -u origin <branch>`
3. ⚠ **MERGE TO `main` IMMEDIATELY.** Standing instruction from the owner: *"Every change
   should immediately be merged to main always."* A branch is not a delivery — GitHub
   Pages serves `main`, so anything left on a branch is invisible to the user no matter
   how many times it was "pushed". Open the PR, mark it ready (a draft cannot be merged),
   merge it, then reset the working branch onto the new `main`.
4. Never report work as done while it is still only on a branch. Say "merged and live",
   or say plainly that it is not.

## Your age is derived, never typed
`S.birthYear` / `S.birthMonth` own it. `ensureFields()` sets `S.startAge` and
`S.startYear` from them plus today's date, every load — this app is always about the
future, so neither may be entered by hand.
- `ageNow()` (index.html) / `ageFrom()` + `datedNow()` (mobile.html) are the derivations.
  mobile needs its own because it reads `saved.startAge` directly for asset ages, one-off
  dates and the crash-start clamp, before the engine ever sees the scenario.
- UI: desktop `#birthYear` + `#birthMonth` via `setBirth()`, with the derived age beside
  them; phone `#bYear` + `#bMonth` in "Everything else", with `#bAge`.
- ⚠ **A stored `startYear` is the more damaging of the two.** The partial-year loop runs
  the CURRENT month through December but stamps them `S.startYear`, so a scenario saved in
  2026 and opened in 2027 models this year's months under last year's label — the whole
  projection shifts back a year. Deriving it fixes a latent bug, not just a stale label.
- ⚠ **Test fixtures pin the birth date.** `startAge: 57` in a fixture is overwritten by
  the derivation and reads as doing something it does not. `BASE` uses
  `birthYear: thisYear - 57`, which also retires the old hardcoded `startYear: 2026`.
- Migration is automatic: `birthYear` backfills from the scenario's own
  `startYear − startAge` (exact for a January birthday), so nothing had to be re-entered.

## Key globals
```js
S                    // active scenario data object
SCENARIOS            // array of all scenarios
go()                 // main render: runSim() → update ribbon + LW chart
runSim()             // monthly sim engine → data.monthly[] + yearly out[]
ensureFields()       // normalizes S properties — called on load, NOT in go()
markDirty()          // debounces saveActive() at 600ms
upP(id, field, val)  // update property
upD(id, field, val)  // update deal field
upDf(id, block, field, val) // update deal sub-block field (capital/returns/exit)
upE(id, field, val)  // update expense
upI(id, field, val)  // update income
_selfTest()          // 22-assertion in-browser test suite
```

## Render architecture — CRITICAL
- `renderEvents()` — renders the unified events table (expenses, incomes, properties, deals)
- `renderDeals()` — writes to `#deals-list` which does NOT exist; it's a dead stub. Never call it expecting a visible result.
- Deal expand cards render via `_renderDealExpandCard(d)` → `_renderDealSubItem(item, kind)` for tagged sub-items
- All button/input handlers inside deal blocks must call `renderEvents()` not `renderDeals()`
- `openId` — string tracking which row's expand card is open

## Deal expand card structure
```
_renderDealExpandCard(d):
  deal-body: [Out block if cap≠none] [Returns block if ret≠none] [Color]
  subSections: tagged expense sub-items + tagged income sub-items
  deal-body: [Exit/Sale block]   ← always at the bottom
```

## Tagged sub-items pattern (CRITICAL)
Some deals store cashflows in tagged `S.expenses`/`S.incomes` (`item.dealId = deal.id`) with `capital.type='none'` and `returns.type='none'`. These render via `_renderDealSubItem`, not `_dealCapBlock`/`_dealRetBlock`.

## _renderDealSubItem field completeness
Each type must have ALL fields a user needs:
- `oneoff`: Amount, Type, **Date**
- `monthly/annual`: Amount, Type, **From → To**
- `installments`: Amount, Type, **# payments**, **frequency**, **Starts date**

## Exit types
- `none` — no exit event; asset has no illiquid value
- `auto` — appreciates at rate%, sells at date, proceeds = cv × (1 - costs%)
- `auto` + date > simEnd — "Hold" mode, stays illiquid
- `manual` — fixed sale price at date; **cv interpolates linearly from basis → manualPrice over the hold** (no cliff)
- `appreciation` — exit = outflow × (1+rate)^years, base = Out amount or custom

## _dealAssets — illiquid asset tracking
```js
_dealAssets[d.id] = {
  cv,        // current carrying value (updated each month)
  rate,      // annual appreciation % (used for auto/appreciation exits)
  sold,      // true once exit fires
  basis,     // original cost basis
  capDate,   // 'YYYY-MM' string — when capital was committed
  exitDate,  // 'YYYY-MM' string — for manual exits only (else null)
  exitPrice, // Number — for manual exits only (else null)
}
```
- Init: `basis = ex.baseType==='custom' ? ex.basis : (cap.amount || cap.totalAmount || ex.basis || 0)`
  - Already-owned assets (capYear ≤ startYr): cv = basis from sim start
  - Future investments (capYear > startYr): cv = 0 until activation month
- Activation (future oneoff cap): `da.cv = cap.amount || cap.totalAmount || 0` — does NOT use ex.basis (prevents phantom iliq for zero-cost deals like Luisma)
- Monthly: manual exits → linear interp; auto exits → compound at da.rate/12
- Exit (pre-yield): snaps `da.cv = manualPrice` before computing net, marks `da.sold = true`

## Cost & return model (added 2026-08-08)
Scenario-level fields, all with per-asset overrides:
```js
S.sellCostRate      // % lost on every sale. Override: exit.sellingCosts / property.sellCosts
S.propertyTaxRate   // annual % of carrying value, charged monthly. Override: deal.taxRate / property.taxRate
S.mcVol             // assumed annual σ of market returns (was hardcoded 15 inside _mcParams)
S.useMedianReturn   // default TRUE — applies σ²/2 volatility drag to the deterministic line
S.borrowRate        // annual % at which a NEGATIVE liquid balance grows (default 10)
S.crashStartAge     // where the crash lands. Unset = startAge. It used to be pinned to
                    // startAge, which assumed the plan begins when you stop earning —
                    // wrong for anyone who stopped years ago or plans to work again.
S.crashYears        // sequence-of-returns stress: N years from crashStartAge pinned to…
S.crashPct          // …this annual return. crashYears:0 disables. Set together.
property.salePrice  // agreed sale price for a plain property (deals: exit.manualPrice)
```

**`salePrice` mirrors a deal's `manualPrice`, interpolation included.** When set, carrying
value walks linearly from `_basis` to the price over the hold instead of compounding at
`appRate` — otherwise the chart shows a cliff at the sale and `Δ(liq+iliq)` breaks. Uses
the same `-1` month offset so the sale month is a clean iliq→liq swap. `props` carries
`_basis` from init and from the acquisition-year activation. T21 guards it.

**Crash years outrank everything, including the Monte Carlo.** `getYield` checks
`_crashRate(age)` *before* the yield curve, so `runMonteCarlo` — which overwrites
`S.yieldCurve` wholesale on every run — cannot sample the crash away. That is the point:
the MC then measures "bad start, then randomness", which is the actual retirement risk.
`_mcParams` counts pinned years in its mean too. Drag never applies to them (specified
path, not an expectation). T20 guards all of this.

⚠ `Object.assign` only copies keys that are *present*. Clearing a flag between two test
arms needs it set explicitly (`{...FIX, crashYears: 0}`) — omitting it leaks the previous
arm's value and silently makes both arms identical.
Helpers: `_sellCostPct(ex)` / `_netOfSellCosts(gross, ex)` / `_taxPct(obj)` /
`_monthlyPropTax(cv, obj)` / `_propTaxThisMonth(props, dealAssets)` / `_liqMonthlyRate(liq, yld)` / `volDrag()`.

**Override resolution:** unset/`''` → falls through to the global; an explicit `0` is honoured.
So never write `sellingCosts: 0` when you mean "unset" — that masks the global default.
The property→deal migration used to do exactly this; `ensureFields` now strips those
auto-generated zeros once, behind the `S._migSellCosts` flag.

⚠ **An agreed price belongs to a MANUAL exit, never to an `auto` one.** `manualPrice`
used to be tested on its own, ahead of the type, in all THREE places that read it — so a
stray price left on an `auto` exit took over the proceeds while the carrying value kept
compounding at `rate` (the cv path, `isManual`, correctly required `type === 'manual'`).
The halves then disagreed about what the asset was worth and net worth evaporated at the
sale with nothing spent: **$425,452** on the owner's real plan, where Carhué sold for
$322,000 net out of a cv of ~$754,000. All three sites now test the type. T22 guards it.

**Volatility drag applies ONLY to the flat `S.yieldRate`.** A per-age `S.yieldCurve`
value is a *realized* path — its own ups and downs already drag compounding below the
arithmetic mean, so applying σ²/2 on top double-penalizes. `getYield` returns curve
values untouched. T17d guards this.

**`_mcParams` blends, never falls back wholesale.** The MC mean is the average of the
rate the sim would actually use at each age (curve value where present, `S.yieldRate`
where absent). The old version only trusted the curve at *full* coverage, so pushing
`endAge` one year past the end of a 30-year curve silently reverted the whole MC to a
stale `yieldRate` — which is how a scenario with `yieldRate: 20` behind a curve reported
100% success while the deterministic line went bankrupt. T19 guards this.

**Volatility drag must not stack with the Monte Carlo.** MC draws around the *arithmetic*
mean, and its spread already produces the median path. `runMonteCarlo` sets `_mcActive`
so `volDrag()` returns 0 for the duration of the run. Restore it in a `finally`.

**Inflation convention:** everything entered is in TODAY's money.
- Inflated: base spend, trips, recurring (`monthly`/`annual`) expenses AND incomes.
- Nominal: `oneoff` items, `installments`, and deal capital/returns — these are
  contractual amounts fixed at a specific date.
Expenses and incomes MUST be treated symmetrically; T16b enforces it.

## Known bugs fixed (2026-08-08)
| Bug | Root cause | Fix |
|-----|-----------|-----|
| In-progress installments stopped firing | `_installFires` compared `paidSoFar + slot < installN`, but `slot` was already absolute from plan start — so elapsed time counted twice. A >50%-elapsed plan contributed **zero** future outflows | Track `slotAtStart`; re-base to the sim's first month via `_installNum()` |
| Property sales credited 100% of value | Sale did `liq += p.cv` with no transaction costs; `deal_prop_*` exits were stamped `sellingCosts: 0` | `S.sellCostRate` global + per-asset override; migration no longer writes the literal 0 |
| Itemised expenses never inflated | `exp += e.amount` (face value) while incomes used `i.monthly * f` — trips stayed nominal for 30 years too | Recurring expenses and trips now multiply by `f` |
| Headline line overstated the typical outcome | Deterministic sim compounded the arithmetic mean; ~half of real outcomes fall below it | `useMedianReturn` subtracts σ²/2 |
| Shortfalls compounded at the portfolio yield | `liq *= (1 + mYld)` applied the investment return to a negative balance | `_liqMonthlyRate()` switches to `S.borrowRate` when `liq < 0` |
| Gastos actuals double-counted | Past months used the Gastos actual as the base, then added itemised expenses on top | Items with a `gastosCategory` are skipped when an actual exists for that month |
| Expense curve froze at its baking rate | `applyExpenseCeiling` baked with the then-current inflation and was never redone | `S.expenseAnchor` + `rebakeExpenseCurve()` on the inflation slider |
| Sold properties never left the monthly net-worth line | The yearly rows did `props.filter(p => !p.sold)` but BOTH `out.monthly` pushes summed every property, while correctly filtering sold *deals*. A sold property's cv froze and was counted forever, so the monthly chart overstated net worth after every sale | Filter `!p.sold` in both monthly pushes (T21f) |
| T3 silently broke in August | Asserted on a July row; the start-year loop begins at the current month | Assert on December |

## Known bugs fixed (2026-06-10)
| Bug | Root cause | Fix |
|-----|-----------|-----|
| manualPrice exit destroys NW | liq got manualPrice but iliq lost full grown cv | Snap `da.cv = manualPrice` before exit in both pre-yield loop and `_dealCashflow` |
| Phantom iliq for zero-cost future deals | Activation used `cap.amount \|\| ex.basis`, inflating iliq with no cash outflow | Activation now uses only `cap.amount \|\| cap.totalAmount` |
| Cliff in NW chart at manual exit | cv held flat at basis then dropped at exit | cv now linearly interpolates from basis → exitPrice over hold period |

## Net-worth conservation invariant
For any month: `Δ(liq + iliq)` should equal `income - expenses + mktGain`.
At a manual exit: liq += net, iliq -= cv (which was snapped to manualPrice) → Δ = 0. ✓
T12a/T12b regression tests enforce this.

## Self-test suite — 59 assertions
T1–T10: existing (yield, rent, property sale, market, inflation, ensureFields)
T11/T11b: annual tooltip shows full annual amount
T12a: manualPrice exit conserves net worth (Δ(liq+iliq) ≈ 0 at exit month)
T12b: iliq depreciates smoothly before exit (no cliff — checks mid-hold value)
T13a–d: in-progress installment plans fire all REMAINING payments, numbered correctly
T14a–c: selling costs — none / global default / per-asset override
T15a–c: property tax charged while held, stops at sale, silent at 0%
T16a–b: recurring expenses inflate, and identically to recurring incomes
T17a–d: volatility drag puts the median below the mean by ≈σ²/2; an explicit curve is exempt
T18a–b: negative balances accrue at `borrowRate`, not the portfolio yield
T19: MC mean blends a partial yield curve with `S.yieldRate` instead of ignoring one
T20a–e: early-crash years are pinned, recover after the window, and survive the MC
T21a–f: property `salePrice` overrides appreciation, interpolates, conserves net worth,
        and a sold property leaves the MONTHLY iliq total
T22a–d: a stray `manualPrice` on an `auto` exit is ignored; a real `manual` exit still
        uses its price; both conserve net worth
T23a–c: a property with no purchase price returns null rather than a number; the return
        is proceeds minus what went in; `acquiredFor` never moves the projection

**BASE fixture opts out of the new defaults** (`useMedianReturn:false`, `borrowRate:0`,
`sellCostRate:0`, `propertyTaxRate:0`) so T1–T12 keep asserting raw engine mechanics.
Any new test that wants the production defaults must set them explicitly.

⚠ T3 reads a **December** row on purpose: the start-year loop begins at the *current*
month, so any earlier month is simply absent from `out.monthly` once the calendar
passes it. Never assert on a fixed early month in the start year.

## Open / pending
- **Luisma deal**: cap.amount=0, exit.basis=230k, capDate=2036. With the activation fix, da.cv=0 during hold; $230k exits as a windfall via `_dealNetProceeds`. If Luisma represents a pre-existing asset (already paid), cap.type should be 'none' and capDate should be before 2026 so cv initializes at sim start. Needs data review.
- **Tagged sub-items migration**: eventually move tagged S.expenses/S.incomes into deal's own Out/Returns blocks so every deal is self-contained. Not urgent — tagged pattern still works.
- **Gastos spend tracking in Out block**: `_dealCapBlock` has a progress bar vs Gastos actuals. Not yet ported to `_renderDealSubItem`.

## Sign-in and cloud — `_cloud` and `_gate` (index.html)
Since 2026-12-24 the cloud needs a session: once per device, by e-mail link or Google. Both
apps use the same two objects, and the session key is shared with Gastos (same origin), so
being signed into Gastos in a browser signs you into Futuro there.
- **One row per user** (`id` = user id), not one per device. ⚠ So saves are CONDITIONAL on
  `updated_at` being the one last seen; otherwise `_reconcile()` merges per scenario id and
  the local loser goes to `localStorage.futuro_recuperables`, offered back from the account
  panel. Anything else that edits `futuro_state.data` MUST bump `updated_at`.
- ⚠ **Opening is not an edit.** `_applyScenarios` normalises the active scenario;
  `settle()` records that form as equivalent to the cloud's. Without it, opening the desktop
  rewrote the row and bounced the phone's next edit as a conflict.
- ⚠ **Nothing is saved before `_loaded`.** Under the sign-in screen `SCENARIOS` is `[]` and
  following the link unloads the page: the unload saver would empty the device.
- ⚠ **SIGNED_OUT never clears localStorage**, and sign-out uses `scope: 'local'` (the default
  signs out every device).
- ⚠ `shouldCreateUser: false` in the app is not a lock: anyone can still register against
  the Auth API. Authorisation has to name the owner, never just "authenticated".
- An iOS home-screen app cannot receive the e-mail link (it opens in Safari, a separate
  storage), hence the "paste the copied link" box, which posts its token to `verifyOtp`.
- The edge functions with personal totals are called with `_cloud.headers()` and skipped
  when signed out. `market-outlook` stays public.
- Other callers of those functions: the iPhone Scriptable widget (`get-ibkr-liquid`) and the
  monthly inspection task (REST + both actuals). Both must move to a key before anon closes.

## Persistence
- localStorage key: `futuro_scenarios`
- Supabase: project `fnzdkqrkranedtgysqcf` (**gastos**), table `futuro_state`
  - ⚠ Scenario sync and the Gastos actuals share ONE project on purpose. `futuro_state`
    used to live in `alphabiotec` (`kbatdnrxfrltcmqvsmyy`); creating a third project
    crossed the free-tier cap of two, so alphabiotec was auto-paused and sync died
    **silently** — the app kept serving localStorage, so nothing looked broken.
    Never split them back apart.
  - ⚠ `futuro_state` is STILL readable and writable by anon until the final lock is applied
    (after every device has signed in). It is the only such table in gastos. Everything else is
    `auth.uid() = user_id`, and the app reads actuals through Edge Functions
    (`/functions/v1/monthly-actuals`, `/functions/v1/project-actuals`), never
    PostgREST — so anon has no path to `transactions`. Verified with `set local role anon`.
- `saveActive()` → deepCopy(S) into SCENARIOS → lsSave() → `_cloud.store()` + `_cloud.save()`

## Gastos actuals — `project_actuals_agg()`
`renderProjectBudgets()` compares budgeted project costs against this function, via the
`project-actuals` Edge Function (which only reshapes `(tag,ym,amount)` into
`{tag:{byMonth}}` — so changing the SQL needs no redeploy, but changing its SIGNATURE does).

- **`tag` = `project` if non-empty, else `cat`.** The `project` column is empty on all
  10,485 rows today, so in practice every tag is a *category*. Set `gastosCategory` on an
  expense to the category name, not to some project label that exists only in your head.
- ⚠ **`xfer` means "paid by bank transfer", NOT "internal movement".** Contractors are paid
  by transferencia, so filtering `xfer = false` deleted most construction spend — Arcos
  read $206 for 2026 against a true $9,167, and ~$52k of 2026 project spend was invisible.
  Internal movement is identified by CATEGORY instead: `interbank outgoing` ($8.59M),
  `transfers` ($965k), `interbank incoming`. Those three stay excluded; nothing else does.
- **Amounts are GROSS outflows — inflows are deliberately not netted off.** `roca deptos`
  has $35.5k of inflows that are rental revenue, not cost refunds; subtracting them would
  understate budget consumed.
- Blind spot: ~$31k of 2026 outflows (156 rows) have neither `cat` nor `project` and so
  appear under no tag at all. Categorize them in Gastos, not here.

### Installments vs Gastos: the budget is the WHOLE project
`budget` (or `installTotal`) is the total for the project **including what has already
been spent**. Future spend must therefore be `budget - _projActual(gastosCategory)`.
- ⚠ Counting whole payment-sized chunks (`floor(spent / perPayment)`) throws the
  part-payment away and spends it twice. Carhué at 150,000 over 8 payments with 102,017
  spent left 3 x 18,750 = 56,250 against a true 47,983 remaining — an 8,267 overshoot.
- `_effInstall` therefore re-bases the MONEY, not the count: whatever is left is spread
  over the payments still scheduled (`installN - slotAtStart`), so the future total is
  exactly `budget - spent`. Plans with no `gastosCategory` keep the timing-only path.
- Payment labels count within the REMAINING run (`_installLabel`), not the original
  schedule. "11 of 11" described money already spent, at a payment size no longer being
  charged; the remaining payments cover only the remaining budget, so they read 1..N of
  what is actually left.
- The phone's per-cost field edits `budget`/`installTotal` only. It must NOT write
  `amount` as well: for installments the engine reads `budget || installTotal` and
  `amount` is a separate contractual figure, so writing all three collapses them.

## What a property COST — `deal.acquiredFor` / `acquiredOn`
`exit.basis` is what an asset is worth TODAY. What was PAID for it had nowhere to live at
all, and that absence caused the three worst answers this app has given — a Gastos tag
total ($104,448) used as Carhué's purchase price, wrong by $196,000, with nothing in the
app able to contradict it.
- ⚠ **A RECORD, not a simulation input.** `runSim()` never reads them: the money left the
  account before the plan starts, so feeding it in would spend it twice. T23c guards it.
- `dealReturn(deal)` returns `null` when there is no price — "no consta" has to be a state
  the code can return, or someone infers one. `_dealBasisBlock` says so in amber.
- Reform spend comes from Gastos (`_projActual`), and is never allowed to stand in for
  what was paid. Two different numbers with two different owners (MAP §1).
- On record today: **Carhué $304,000**, **Arcos $474,000**, both costs included.

## Lumpy categories — the baseline is prorated, the past is not
Some categories arrive in bursts. Shopping ran **$9,257 in October 2026 against a $439
median**, so a three-month baseline reported $9,854/mo with that month in the window and
far too little without it. Neither is what he spends.
- `monthly_cat_breakdown()` gives per-category, per-month spend; `monthly-actuals`
  decides which categories are lumpy (worst month ≥ `LUMPY_RATIO` × median, ≥6 months of
  data) and returns **`smoothedUsd`** with those prorated over 12 months.
- ⚠ **Lumpiness is MEASURED, never named.** The code never decides a category "is"
  discretionary — that would be classifying on meaning, which the owner has forbidden. It
  only observes that spend is uneven. The real split is unambiguous: Shopping 21.1×,
  misc fees 9.2×, everything else ≤3.2×.
- ⚠ **`usd` stays the anchor.** The lumpy part is subtracted and the prorated part added
  back; rebuilding the total from the breakdown would drop the vendor-precedent inference,
  which lives only in the aggregate.
- ⚠ **Past months use `usd`; the baseline uses `smoothedUsd`.** `gastosSync()` replaces a
  past month's modelled spend with what was ACTUALLY spent — smoothing it would misstate
  history. `gastosAvg()` is a forecast, so it prorates. Measured effect: $9,854 → $7,632.

## Gastos actuals — `monthly-actuals` Edge Function
Feeds the baseline "what do I actually spend" line for past months. Sums outflows whose
`cat` is in the **`monthly expenses`** group defined in `settings.groups` (gastos).
- It carried the SAME `xfer` bug as `project_actuals_agg` (`if (tx.xfer) continue`), which
  dropped living costs paid by transferencia — healthcare, boat maintenance, sports, pets.
  Historical baseline was understated by ~$8.2k; recent months were off by far more in
  relative terms (2026-06: $2,912 → $5,286; 2026-04: $3,659 → $6,455). Fixed in v5.
- ⚠ **PostgREST caps a select at 1000 rows and says nothing about the rest.** This filter
  matches ~3,006, and rows come back roughly oldest-first, so a single `.select()` dropped
  exactly the RECENT months the three-month average is built from — the baseline read
  $1,495/mo against a true $5,026. v6 pages explicitly (`.order('id').range(...)`, loop
  until a short page). Verified against SQL: 2026-05 $8,306 · 2026-06 $5,286 ·
  2026-07 $1,487 → mean $5,026 (the phone clamps to the slider's $250 step → $5,000).
- ⚠ **A month is only usable once its statements reach the end of the month.** An upload
  cut on the 23rd is not a cheap month, it is an unfinished one, and BOTH consumers
  replace projection with the actual — so a partial month silently claims you lived on a
  fraction of your real costs. v7 attaches `complete`/`lastDay`/`days` per month from
  `monthly_coverage()`; `gastosSync()` skips incomplete months (falling back to modelled
  spend) and mobile's `gastosAvg()` averages the last three COMPLETE months, naming what
  it skipped. 2026-06 is the live example: 140 rows, last one on the 23rd.
  - Coverage is measured over EVERY transaction in the month, not the category subset —
    "no groceries in the last week" is not the same as "the statement was cut short".
  - Slack is 3 days (`COVERAGE_SLACK_DAYS`), so a quiet month-end weekend still counts.
  - Rows are FLAGGED, not dropped: dropping them would have changed the response shape
    under the copy of the desktop already deployed on Pages. Both clients filter.
  - `monthly_coverage()` is SECURITY DEFINER, EXECUTE revoked from `public`, `anon` AND
    `authenticated`. ⚠ Supabase's default privileges grant EXECUTE to anon/authenticated
    *directly*, so `REVOKE ... FROM PUBLIC` alone leaves `has_function_privilege('anon',…)`
    true. Name all three roles, then check.
- **Uncategorized outflows do NOT count as monthly expenses.** They used to (nobody files
  every transaction), but the owner's own reading is that untagged spend is typically
  construction, so it is allocated to the obras instead — see the section below. Counting
  it in both places would be the same money spent twice. A vendor **precedent** still
  applies first: an untagged row whose vendor history points at a monthly-expenses
  category counts as that category. It lives in `monthly_actuals_agg()`; the edge
  function only reshapes.
  - ⚠ **Never classify a row from its text.** An earlier version held back rows that
    "obviously" were not consumption (a supplier run, a transfer to an investment vehicle,
    a card bill). That is this code inventing a category the owner never assigned, which
    is exactly what it must not do. Every category comes from a row filed by hand.
  - **Vendor identity** = the 11-digit CUIT in `raw_desc` when present, else `merchant`.
    Covers 83% of untagged rows. Nothing else is a stable key.
  - **Precedent is RECENCY-weighted**: dominant category among that vendor's last FIVE
    filed rows, ties to the newest. ⚠ Frequency alone gets it backwards for anyone whose
    role changed — CUIT 20274569736 has 53 old `Mocoreta` rows, 14 `El Dorado`, 7 `Arcos`
    and 110 recent `Carhué obra`; most-frequent still resolves him to a project he left
    in 2024, and no single category reaches an 80% share.
  - Effect on 2026-07 (212 rows, 115 untagged): $7,504 routed out as project labour,
    $1,481 folded in as living costs, $11,090 left with no precedent at all — of which
    $10,000 is one untagged "Transfer to Lucord strategic". Tag that row in Gastos and
    precedent handles it and every future one.
  - Reported per month as `unfiled` / `unfiledN` / `inferredOut` / `unknown`, shown in the
    phone caption and the desktop badge tooltip. Never silent.
  - Doing the whole aggregation in SQL also retires the PostgREST 1000-row hazard for this
    path — there is no `.select()` to truncate any more.

### Untagged spend → the obras (`project_actuals_agg`)
Rows with neither a category nor a vendor precedent are split **half and half between
`carhué obra` and `arcos`**, on the owner's instruction that untagged spend is typically
construction.
- ⚠ **Windowed to `alloc_from` (2026-01), and that narrowing is deliberate.** Over all
  history the untagged-no-precedent pool is $221k, but **$156k of it is 2021 and a single
  row in that year is $90,000** — a purchase, not an obra payment. Allocating the lot
  pushes both budgets past $150k and reports **zero** remaining construction spend, which
  destroys the very number this connection exists to produce. Widen the window in the SQL
  if that is ever wanted.
- Effect: Carhué $102,017 → $112,640 spent ($37,360 left), Arcos $116,335 → $126,958
  ($23,042 left). The phone's three-month baseline drops from ~$10,100 to **~$5,927**.
- ⚠ The allocation feeds `_effInstall`, so it directly reduces future obra spend in the
  projection. Anything added here changes the plan, not just a report.
- `.in('cat', cats)` is **case-sensitive**. It currently matches (0 rows lost), because the
  strings in `settings.groups` match the stored case exactly. Renaming a category in one
  place and not the other will silently drop it from the baseline — check both.
- ⚠ Both actuals functions are deployed `verify_jwt: false` **on purpose**. With it enabled
  the gateway rejects the CORS preflight `OPTIONS` (no Authorization header) before the
  function's own CORS handler runs, so the browser call fails. Do not "harden" this.

## Market outlook — `market-outlook`
A forward-looking base return built from a PRICE, not a forecast: the 10-yr TIPS real
yield from the US Treasury's keyless XML feed, plus `S.erp` (equity premium, default 4.5)
plus `S.inflationRate`. Cached a month in `localStorage['futuro-outlook']`.
- ⚠ **It proposes; it never writes.** `applyOutlook()` runs only on a click, and stamps
  `S.yieldSource` with the reading, the premium and the inflation used. IBKR auto-applies
  because a balance is a FACT; a forward return is an OPINION, and MAP §1 gives one number
  one owner.
- ⚠ **Writes `S.yieldRate`, never a `yieldCurve`.** A curve value is a realized path and
  is drag-exempt, so a forecast routed through it would skip the mean→median correction —
  1.13%/yr at σ=15%, ≈1.4× overstated wealth over 30 years, presenting as good news. It
  does *shift* an existing curve by the delta, exactly as typing in the return box does.
- ⚠ **Every term is ARITHMETIC**, matching what `getYield` expects. A geometric premium
  would be penalised twice.
- **No sentiment on purpose.** VIX/AAII carry nothing past a few weeks against a 40-year
  plan; refreshing weekly would move the headline for reasons that say nothing about age
  95. Monthly cadence for the same reason.
- Deployed `verify_jwt: false`, same CORS-preflight reason as the actuals functions.
- Untested against the live Treasury feed — the sandbox proxy 403s every market data host.
  `outlook.js` covers the client, `parse.js` the feed parser against a synthetic document.

## IBKR sync — `get-ibkr-liquid`
`ibkrSync()` pulls Net Liquidation Value and writes it to `S.liquidBase`, caching it in
`localStorage['futuro-ibkr-liquid']`. That cache is applied on EVERY load in
`_applyScenarios` — IBKR is treated as the source of truth for current liquid, and the
scenario's saved `liquidBase` is only a fallback.
- The function lives in **gastos** (`SB_URL`), alongside everything else. It was in
  `alphabiotec` and died when that project was paused; repointing `SB_URL` to gastos
  without moving it left the call 404ing, so it was redeployed here. Source of truth for
  the code is `supabase/functions/get-ibkr-liquid/index.ts` in this repo.
- ⚠ Needs the `IBKR_FLEX_TOKEN` secret set **in gastos**. Without it the function returns
  a 500 whose body names the missing secret. `QUERY_ID` is hardcoded (`1510170`).
- `verify_jwt: false`, same CORS-preflight reason as the actuals functions.
- Auto-sync only runs when `localStorage['futuro-ibkr-auto'] === '1'` (the "auto"
  checkbox), then every 4h — the Flex API rate-limits frequent calls.
- A manual click alerts on failure; an auto-sync does not interrupt, but no longer hides
  either — the button turns amber and its tooltip carries the reason plus the age of the
  figure still on screen (`_ibkrWhy` / `_ibkrAge`).
- ⚠ **`ibkrSync` must NOT be gated on `_sb`.** It used to open with `if (!_sb) return;`,
  though the call is a plain `fetch` with the anon key and never touches supabase-js. Any
  failure to load `./index_files/supabase-js@2` therefore made the button return instantly
  and silently: no request, no error, no label change, and nothing in the function logs to
  show for it.
- `QUERY_ID` defaults to `1510170` but is overridable by the `IBKR_QUERY_ID` secret — a
  wrong query id fails as an IBKR error code, which reads like a bad token.
- ⚠ **The host is `ndcdyn…/AccountManagement/FlexWebService/`, not the legacy
  `gdcdyn…/Universal/servlet/`.** In Sep 2026 the old host answered **error 1001** to most
  requests while this one kept working. A 1001 with a valid token means the host, not the
  credentials.
- ⚠ **Rows dated today (New York) are dropped** (`dropTodayRows`). IBKR publishes a
  preliminary intraday row that it revises at night; those were off by ~1% on crypto
  valuation. Only final closes are used.
- Three response shapes from one function:
  - bare → `{liquid, live}` — unchanged behaviour plus the live value.
  - `?p=<1..365>` → adds `history` (daily `{date, nav, idx}`) and `withdrawals`
    (`{net, days}`). `idx` is a **time-weighted** index: daily return is
    `(NAV_t − NAV_{t−1} − F_t) / NAV_{t−1}`, chained from 1, where `F` is external
    deposits/withdrawals only. ⚠ Dividends, interest and fees are NOT external flows —
    they are part of the return, and netting them out would understate it. Polls 10× for
    a year of rows instead of 6× — IBKR takes longer to generate it.
  - `?live=1` → only `{live}` from the `ibkr_live` table, no IBKR call at all. Cheap, for
    polling. `null` once the row is older than `LIVE_MAX_AGE_MIN` (30), so a dead pusher
    reads as absent rather than as a stale number.
- **`ibkr-live-push`** takes the live NAV from the script running beside IB Gateway at
  home: `POST {net_liq, currency}` with header `x-push-key` = secret `IBKR_PUSH_KEY`.
  Inserts into `ibkr_live` and prunes rows older than 30 days on every push.
  `verify_jwt: false`, same CORS-preflight reason as the others.
- ⚠ Migrations are NOT versioned in this repo — the `ibkr_live` table lives only in the
  `ibkr_live_table` migration inside the gastos project.
- ⚠ **The cash figure carries its own age, always.** `_applyScenarios` writes the cached
  IBKR value into `S.liquidBase` on EVERY load with no age check, and a sync is only
  *attempted* when auto is on — so "no attempt" produces no error, no amber button, and a
  six-month-old balance that renders identically to a fresh one. That is the failure the
  button's tooltip cannot catch, because it only appears on hover after a sync has run.
  - `_ibkrFresh()` (index.html) / `ibkrFresh()` (mobile.html) return `{level, days, ts}`.
    Thresholds: `ok` ≤7d, `warn` >7d, `bad` >30d, `never` when nothing has ever synced.
    A week barely moves a 30-year projection; a month can, and the plan is anchored to it.
  - UI: `#ibkr-badge` beside the gastos badge in the desktop top bar, `#ibkrChip` on the
    build row at the top of the phone. Both read `ibkr $1.43M · 45d` — **value first**, so
    the balance can be read without opening IBKR, with the age qualifying it.
    ⚠ Two decimals (`_ibkrMoney`, matching mobile's `fmt`), NOT `fmtM` — `$1.4M` rounds
    away $30k of the number the whole projection is anchored to. Both always visible — the phone's older line inside
    "Everything else" stayed, but that card is collapsed by default, so it was the only
    honest signal about the number the whole projection rests on and nobody opens it.
  - ⚠ **Both are tappable, and the phone's one had to be.** It is red and names a problem,
    so an inert span reads as the app being broken rather than the figure being old — and
    the ↓ IBKR button it otherwise depends on lives inside a `<details>` collapsed by
    default. The chip carries its own "…" progress and its own error text for the same
    reason: `#ibkrMsg` is behind that card. Tap target grown with padding + negative
    margin, so the row's height does not change.
  - ⚠ The phone's chip shares a fixed-height row with the build stamp (`.buildrow`,
    `min-height`, `white-space:nowrap`). It sits above every control, so a state that
    wrapped would shove the sliders mid-drag. `mfresh.js` asserts the slider's document
    position is identical across never / today / 7d / 10d / 200d.
  - ⚠ **`S.liquidAsOf` is the primary source, NOT localStorage.** `ibkrSync()` stamps the
    scenario alongside `liquidBase`, so the date travels with the number to every device.
    Reading only localStorage reported **"never synced" in red over a balance pulled an
    hour earlier**: an iOS home-screen app gets its own storage partition, so the phone's
    cache is empty while the figure it renders came from the desktop's pull via cloud sync.
    The local cache only wins when it is strictly newer than the scenario's stamp.
  - Four levels, not three. `never` means no value anywhere; a value with no stamp is
    `unknown` (**"no date"**, amber) — pre-dating `liquidAsOf`, or typed in by hand. Calling
    an undated real number "never synced" is the same mistake in a different costume.
    ⚠ It said "age ?" first, which was jargon nobody could read. Say what it means.
  - The phone's chip is **12.5 px with the amount bold**, not the 9.5 px of the build
    stamp beside it: it is a balance, not a debug stamp, and at 9.5 px it was unreadable.
    The build stamp yields instead (`text-overflow:ellipsis`, `flex:0 1 auto`) so the
    balance never shrinks or wraps. Both stay `nowrap` — a second line here shoves every
    slider mid-drag. Verified no overflow at 320 px and 390 px.

## Supabase security posture (gastos)
- `project_actuals_agg()` is SECURITY DEFINER. EXECUTE is revoked from `PUBLIC`/`anon` —
  the anon key ships in a public repo, so that path let anyone dump spend-by-category.
  ⚠ A role-level `REVOKE ... FROM anon` is a NO-OP while PUBLIC still holds the grant;
  revoke from `PUBLIC`, then re-`GRANT` to `service_role` (the Edge Function path).
- `authenticated` deliberately keeps EXECUTE — a real login, not a public exposure, and
  other clients in this project can't be inspected from here. Lint 0029 stays by choice.
- `upwork_staging` has RLS on with no policy = deny-all except service_role. That is the
  correct state for a service-role-only staging table; lint 0008 is a false positive here.
