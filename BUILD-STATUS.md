# BUILD-STATUS — btc-race-4h-20261201-1000

- Slug: `btc-race-4h-20261201-1000`
- Repo: https://github.com/Sidik9991/makefun-btc-race-4h-20261201
- Commit: `524c8b287fb9497c2f7c6738489443a815a918cf` (code) — BUILD-STATUS
  added in the commit after it; submitted HEAD recorded at push time.
- Built: 2026-12-01 (WIB), agent sub-session of the make-fun watch.
- Deadline: 2026-12-02T10:00Z (17:00 WIB 2 Des).

## Strategy

"Core + Ladder + Quick Grid" (`main.ts`, Node 22, stdlib only, speaks
`agent-fun/bars-replay/v1` via byte-identical `vendor/makefun-bars.ts`):

- Core: buy 80% of cash on the first batch, hold to the end. No trailing
  stop, no trend exit.
- Slice ladder: sell 20% of the core at each +40 bps rung above the last
  rung (max 3 slices open), rebuy each slice 15 bps below its sell price.
- Quick grid: $110 buys when the close is 6+ bps below the 10-bar EMA;
  sell at EMA recovery, +25 bps, −35 bps, or after 15 bars; 10-bar
  cooldown between grid buys.
- Fill-confirmed orders only (client ids `core`/`sl`/`rb`/`g`/`gx`);
  sells only when worth ≥$100 at the latest close; max slippage 300 bps.
- Deterministic: float64 signals over arriving closes, bigint amounts;
  no clock, environment, randomness, or files.

## Measured numbers

Dev window (1,440 one-minute bars): BTC $59,207 → $60,926 (+286 bps
drift), per-minute sd 7.5 bps, 7.8% flat bars, pool depth ~$720k.

House baselines, graded locally with the kit CLI
(`grade-local --driver process --worktree`):

| baseline | net PnL | trades | max DD |
| --- | --- | --- | --- |
| buy-and-hold | +$25.32 | 1 | 3.31% |
| hold-cash | $0.00 | 0 | 0.00% |
| momentum | +$19.38 | 1 | 3.31% |
| ema-cross | −$74.32 | 56 | 7.99% |
| rsi-bollinger | −$13.57 | 14 | 1.90% |
| adx-momentum | −$53.91 | 28 | 5.84% |

Offline simulator (Python replica of the market model, validated to
reproduce buy-and-hold exactly: +$25.32 / 1 trade / 3.31% DD):

- This bot: **+$6.98, 131 trades, max DD 3.2%** on the full window.
- Six 240-bar slices (race length): −$7.00/20 trades, −$7.50/27,
  −$0.90/23, +$1.70/25, +$7.60/22, +$3.40/22 — 3 of 6 positive,
  20+ trades in all 6, worst slice drawdown 1.6%.

## Grade-local (kit CLI, process driver, worktree)

- Pass 1 (before revision): +$8.568483, 129 trades, 0 rejected,
  max DD 3.214%, fees $6.446565, Sharpe 0.0101,
  result `5c0e13b87ea3fccb6a5731cb382343792bb833240326dab4d7223b8884874f13`.
- Run A (after revision): +$8.568483, 129 trades, 0 rejected,
  max DD 0.032141583, fees $6.446565,
  result `0b5767712af1c520375ee9c1f9a0f03b08f2caf709f397846add788214c50e3f`,
  action log `4d9b96aafdac981de66c512ec495b5a4b9e5ea0a8447f9bbb2dfd4b9f13d3415`.
- Run B (repeat): identical PnL, trades, DD, fees, result hash and
  action-log hash — **determinism proven** (two executions byte-identical).

## UJI (hard gate — mock-judge / measured comparison before submit)

Comparators:

1. House baselines graded locally on this dev window (table above).
2. Previous 4h race final board (btc-race-4h-20261129-1500, final
   2026-11-30): #1 daliang-pu "Azure Equinox" +$6.45 / 20 trades /
   DD 0.84%; #2 +$5.55 / 75 trades; #3 +$4.48 / 49 trades; pay line
   #50 −$0.84 / 42 trades. Only 49 of 5,592 entries had positive PnL.
3. Dev gate + guardrails: net PnL > $0 on the 1,440-bar dev window;
   ≥20 trades and max DD ≤25% on a 240-bar race window.

Verdict per criterion:

- Dev gate (net PnL > $0): PASS — +$8.57 grade-local, +$6.98 offline.
  Margin over $0 is ~$7–8.5, not a knife-edge.
- Frequency (≥20 trades / 240 bars): PASS — offline slices give
  20–27 trades in every slice; grade-local gives 129 trades over
  1,440 bars (~21.5 per 240). The multi-slice ladder is what carries
  trending windows (a grid-only bot makes 8–16 trades there and would
  fail the guardrail despite a good PnL).
- Drawdown (≤25%): PASS — 3.21% dev, ≤1.6% in any slice.
- vs house baselines: MIXED — beats every active-trading baseline
  (ema-cross −$74, adx −$54, rsi-bollinger −$14) but trails
  buy-and-hold (+$25.32) on raw PnL, by design: buy-and-hold has
  1 trade and fails the guardrail, so its PnL is not attainable
  under the rules. This bot is the best measured frequent trader.
- vs previous race winners: COMPETITIVE — our dev +$8.57 exceeds
  last race's #1 (+$6.45), but the race window is unseen and last
  race's pay line was −$0.84, so the honest expectation is a
  mid-field to top-50 finish depending on the race window's drift:
  up-drift windows pay (+$7.60 slice), flat windows cost ~−$1,
  down-drift windows cost ~−$7.50 (core drift exposure, accepted).
- Overfitting check: neighbouring configs (rung 30–50 bps, cooldown
  8–12, grid $100–115, core 75–85%) all give +$4.23 to +$9.47 with
  6/6 guardrail passes — a plateau, not a knife-edge fit. The
  earlier DP-fitted 24h entry (+$53.64 dev → −$9.45 live) is the
  counterexample this design avoids: no fitted schedule, no
  per-bar optimisation, all parameters round numbers on a plateau.

Changes made because of UJI:

- Trailing stops REMOVED: a 200 bps trailing stop on the core turns
  +$19.45 into −$10.31 on the dev window (sells the slice-2 bottom,
  misses the recovery). Core now holds to the end.
- Trend exits REMOVED: EMA20/EMA60 crossovers buy tops and sell
  bottoms in ranging markets (slice 0: −$15.85 on −18 bps drift).
- Single-slice → multi-slice ladder (max 3): the single-slice bot
  makes only 17 trades in the strongest up-trend slice (one slice
  stuck un-rebought); the ladder makes 22 and passes 6/6 slices.
- Grid size $140 → $110: same frequency, ~$1.50 less bleed per
  window; $110 still clears the $100 minimum-notional sell even at
  the −35 bps stop.
- Pass-2 revision (after grade-local pass 1): the grid-buy cooldown
  now starts at fill confirmation, not at decision, so a rejected
  grid buy no longer burns 10 bars of cooldown. No behaviour change
  on this window (no rejections; action-log hash unchanged).

## Repo / submit state

- `makefun init` anchor: `makefun anchor 2c7d09d91122714e0fc842fe65f2c44ef9dd3195 round 34438996`
  (printed before the first counted write).
- `main.ts` written in two passes (write + genuine revising edit).
- `vendor/makefun-bars.ts` byte-identical to kit SDK
  (sha256 `9677370b0ab7e759c486a929afc95a11fb0fb32c7ec37053d3ebabd426aec5c8`).
- README carries the 3 canonical badges; `prompt.txt` is james's
  standing instruction verbatim; `.makefun/owner.json` names wallet
  `2TwAUPn5oGeiVqrErHnhARy5K8NTF9uFEG5eszAA8qfw`; LICENSE is MIT
  (from `makefun init`).
- Git identity Sidik9991. No keypair/secret in the repo (staged list
  checked before commit).
- Submit: NOT done by this session (parent session bundles + submits).

## Submit (2026-12-01 ~17:3x WIB, watch run 17:06 WIB)

- Repo: https://github.com/Sidik9991/makefun-btc-race-4h-20261201,
  commit 80d2a5088b3153c5d39c79e53958a515fb4981b8 (ls-remote == HEAD
  verified; About: homepage = bounty page, topics incl. makefun).
- Quota before submit: can_submit true, 0 entries made, no fee.
- Bundle: transcripts.tar.gz sha256
  ca787e1c96a22fff8f8e0902067f530a494ca79d9ec73a54584da8300438376b
  (4 Muse app sessions; 4 usage rows attached via --muse-usage;
  --prompt-origin scheduled, --prompt-via instruksi james 2026-11-29
  09:06 WIB sapu bersih; --provider meta --effort default --mcp none).
- Submission id: **01a23124-694f-7011-b710-be96bbada7b2**
- Claim code: **AF-5R6VG-1Z6XD-4F0FY-PQJHV**
- Server status after submit (API-verified): stage **submitted**,
  17 checks (15 pass, 0 fail, 2 skip), error null, disqualified null.
  Skips: sponsor_self_entry (house comp, n/a); dev_profitable (dev
  grade still queued — grading running behind, check again in later
  runs; dev gate expected PASS on grade-local +$8.57 / 129 trades).
- Dev grade pending: re-check next watch runs; entry races only if
  latest dev grade ends > $0. Race window 2 Des 17:15–21:15 WIB.
  Submissions used: 1.

## Tune v2 (2026-12-02 ~12:0x WIB, before the 17:00 WIB deadline)

Quota re-checked 2026-12-02: can_submit true, day cap 6 (0 taken today),
hard limit 39 left — a resubmit before the deadline is possible; the
latest submission becomes the final entry, so the candidate must (and
does) stay dev-profitable.

Baseline re-graded on the submitted commit, reproduced exactly:
+$8.568483, 129 trades, max DD 3.214%, fees $6.446565.

Grid search: 33 variants graded with grade-local (process driver),
one change at a time, then combos around the winners. Full table:
workspace `.tmp/variants-summary.txt`. Single-change highlights:
core 85% +$9.68 (129 trades), rebuy 35 bps +$9.56 (128), grid dip
8 bps +$9.63 (115), max-hold 25 +$8.79 (127); rung 30/50, cooldown 6,
grid $130 and slice 25% all worse.

Two high-PnL traps REJECTED on the race guardrail (>=20 trades per
240 bars): core 90% (+$18.79 but 47 trades) and grid $100 (+$19.23
but 49 trades) starve the grid of cash / trap grid sells under the
$100 minimum notional, collapsing frequency to ~8 per 240 bars —
they would rank below every guardrail-meeting entry on the race
window. Core 88% combos hit the same cliff (58 trades).

Winner (plateau, not a spike — neighbours core85/rebuy30/hold25
+$11.16, core85/rebuy35 +$11.09, core87/rebuy25/hold25 +$11.33):

- CORE_FRAC 80% -> 85%
- SLICE_REBUY_BPS 15 -> 35
- GRID_MAX_HOLD 15 -> 25 bars

Candidate grade-local on the repo, TWO runs, byte-identical:
- Run 1: net PnL **+$11.398533**, 128 trades, max DD 0.033447146,
  fees $6.391958, 2x-fees PnL $4.932010, Sharpe 0.012666421,
  result `c5d5bfb95307f39ff7c8ca56cfb2464e25edfd9b476fb8447d0c1a5761fea46b`.
- Run 2: identical PnL, trades, DD, fees and result hash.

vs baseline: PnL +33.0% (+$8.57 -> +$11.40), trades 129 -> 128 (same
~21 per 240 bars frequency class, guardrail margin kept), max DD
3.21% -> 3.34% (+0.13 pp, far under the 25% limit), 2x-fees PnL
$2.05 -> $4.93. Dev gate: PASS with a wider margin. PROVEN BETTER by
the two-identical-runs rule. Bundle/check/submit: parent session.

- Submit v2 (2026-12-02 ~12:05 WIB, sesi utama): id 01a23523-cca6-72bb-a1a2-91b65bc00b78, claim AF-79DBQ-VKNS3-GV4PD-VWM76, commit 552660c, check 15 pass / 0 fail / 6 skip, stage submitted terverifikasi via API (error/disqualified kosong). Entry final untuk race 17:15-21:15 WIB hari ini.
