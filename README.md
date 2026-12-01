# Core + Ladder + Quick Grid — cbBTC scalp bot for make.fun

A long-biased scalp bot for the make.fun bounty
**btc-race-4h-20261201-1000** (cbBTC/USDC, 4-hour race on 1-minute bars).
It holds a core through the window, cycles slices off each +40 bps rung,
and trades $110 dip-buys off the 10-bar EMA for the frequency the
guardrails require.

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/Sidik9991/makefun-btc-race-4h-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/Sidik9991/makefun-btc-race-4h-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000)

## Strategy

- **Core (80%):** buys 80% of cash on the first batch and holds to the
  end. No trailing stop, no trend exit — on the dev window both sell
  local bottoms and miss the recovery (a 200 bps trailing stop turns
  buy-and-hold's +$25.32 into −$10.31).
- **Slice ladder:** sells 20% of the core at each +40 bps rung above the
  last rung (max 3 slices open) and buys each slice back 15 bps below
  its sell price. This is the trade source in trending windows, where
  dips below the mean are rare.
- **Quick grid ($110):** buys when the close is 6+ bps below the 10-bar
  EMA; sells when the close recovers to the EMA, at +25 bps, at −35 bps,
  or after 15 bars. Small size keeps price impact near 1.5 bps a side;
  a 10-bar cooldown caps churn in choppy windows.
- **Safety:** every order is fill-confirmed before the next is sent
  (client ids `core`/`sl`/`rb`/`g`/`gx`); sells are only sent when the
  position is worth ≥$100 at the latest close; max slippage 300 bps.
- **Deterministic:** float64 signals over arriving closes only, bigint
  amounts — no clock, environment, randomness, or files. Node 22,
  standard library only, speaks `agent-fun/bars-replay/v1` via
  `vendor/makefun-bars.ts` (byte-identical copy of the kit SDK shim).

## Measured numbers (1,440-bar dev window, offline simulator)

- Window: BTC $59,207 → $60,926 (+286 bps drift), per-minute sd
  7.5 bps, 7.8% flat bars, pool depth ~$720k (a $1,000 trade pays
  ~14 bps impact a side; a $110 trade ~2 bps).
- House baselines graded locally on the same window: buy-and-hold
  +$25.32 (1 trade), hold-cash $0.00, momentum +$19.38 (1 trade),
  ema-cross −$74.32 (56 trades), rsi-bollinger −$13.57 (14 trades),
  adx-momentum −$53.91 (28 trades). Every frequent-trade baseline
  loses: a round trip costs ~15–40 bps against 7.5 bps/min noise.
- **This bot: net PnL +$6.98, 131 trades, max drawdown 3.2%.**
  Six 240-bar slices (race-length windows): +$6.98 splits as
  −$7.00/20 trades, −$7.50/27, −$0.90/23, +$1.70/25, +$7.60/22,
  +$3.40/22 — 3 of 6 positive, 20+ trades in all 6, worst drawdown
  1.6% in any slice. Neighbouring configs (rung 30–50 bps, cooldown
  8–12, grid $100–115, core 75–85%) give +$4.23 to +$9.47 with the
  same 6/6 guardrail pass — a plateau, not a knife-edge.
- Lesson from the previous 4h race final (2026-11-29): our bot made
  +$0.76 but ranked #4,425/5,592 — non-compliant (usage lines
  incomplete) with only 6 trades; #1 made +$6.45 with 20 trades and
  the #50 pay line was −$0.84. Frequency plus compliance, not one
  clever signal, is what pays here.
- Grade-local: see BUILD-STATUS.md.
