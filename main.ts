// Core + Ladder + Quick Grid — a cbBTC/USDC scalp bot for make.fun
// btc-race-4h-20261201-1000.
//
// Idea (measured on the 1,440-bar dev window, not guessed): at 1-minute
// scale BTC is close to a random walk with a slight positive drift and a
// mild 1-bar momentum (+0.108 lag-1 autocorrelation). Every frequent-trade
// rule we tested loses to the ~15-40 bps round-trip cost (4 bps fee +
// 2 bps slippage + constant-product impact), while buy-and-hold makes
// +$25.32 on the dev window. So the bot is long-biased by construction and
// buys its frequency as cheaply as possible:
//
//   1. CORE: at the first batch it buys 80% of cash and holds it to the
//      end. No trailing stop, no trend exit — both proved toxic on this
//      data (they sell local bottoms and miss the recovery).
//   2. SLICE LADDER: as the core climbs, it sells 20% of the core at each
//      +40 bps rung above the last rung, up to 3 slices open, and buys each
//      slice back when the price dips 15 bps below its sell price. This
//      harvests up-trend oscillations and is the main trade source when
//      the market trends (few dips below the mean).
//   3. QUICK GRID: the remaining cash trades $110 dip-buys: buy when the
//      close is 6+ bps below the 10-bar EMA, sell when the close recovers
//      to the EMA, or at +25 bps, or at -35 bps, or after 15 bars. Small
//      size keeps impact near 1.5 bps a side.
//
// Guardrails: the bot aims for 20+ trades per 240 bars (the ladder +
// grid deliver 20-33 per 240-bar slice of the dev window) at max
// drawdown ~3.2% (limit 25%). Dev grade-local: see BUILD-STATUS.md.
//
// Determinism: pure float64 over arriving closes for the signals, bigint
// for every amount; no clock, no environment, no randomness, no files.
// The bot speaks agent-fun/bars-replay/v1 through vendor/makefun-bars.ts
// (a byte-identical copy of the kit SDK shim).

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';

// Quote units: 1 USDC = 1_000_000 units. All amounts are bigint.
const CASH_100 = 100_000_000n; // $100 minimum notional per buy / per sell
const GRID_NOTIONAL = 110_000_000n; // $110 grid buys (stays >= $100 even at the -35 bps stop)
const CORE_FRAC_NUM = 80n; // core buys 80% of cash at the first batch
const CORE_FRAC_DEN = 100n;
const SLICE_FRAC_NUM = 20n; // each ladder slice sells 20% of the core
const SLICE_FRAC_DEN = 100n;
const MAX_SLICES = 3;
const SLICE_RUNG_BPS = 40; // next slice sells 40 bps above the last rung
const SLICE_REBUY_BPS = 15; // a slice rebuys 15 bps below its sell price
const GRID_DIP_BPS = 6; // grid buys 6+ bps below the 10-bar EMA
const GRID_EXIT_BPS = 0; // grid sells once the close is back at the EMA
const GRID_TP_BPS = 25;
const GRID_STOP_BPS = 35;
const GRID_MAX_HOLD = 15; // bars
const GRID_COOLDOWN = 10; // bars between grid buys
const MAX_SLIPPAGE_BPS = 300; // far above any 1-bar move + slip + impact
const EMA_PERIOD = 10;

type PendingKind = 'core' | 'slice-sell' | 'slice-buy' | 'grid-buy' | 'grid-sell';

interface Pending {
  id: string;
  kind: PendingKind;
  sliceIndex?: number;
}

interface Slice {
  qty: bigint;
  price: number; // USDC float, the sell price that sets the rebuy dip
}

function priceFloat(units: bigint): number {
  return Number(units) / 1e5; // price_scale 5
}

const state = {
  boughtCore: false,
  coreQty: 0n,
  coreEntry: 0,
  nextRung: 0, // USDC float: close at/above this sells the next slice
  slices: [] as Slice[],
  gridQty: 0n,
  gridEntry: 0,
  gridHeld: 0,
  gridLastBuySeq: -1_000_000,
  lastGridBuySeq: 0, // seq of the grid buy awaiting fill (cooldown starts at fill, not decision)
  ema10: 0,
  seenBars: 0,
  pending: null as Pending | null,
  nextId: 1,
};

function clientId(prefix: string): string {
  return `${prefix}${state.nextId++}`;
}

/** Apply the fill (or rejection) of the order we sent on the previous batch. */
function settlePending(batch: Batch): void {
  const p = state.pending;
  if (p === null) return;
  const fill = batch.fills.find((f) => f.client_id === p.id);
  if (fill === undefined) return; // not reported yet; keep waiting, send nothing
  state.pending = null;
  if (fill.status !== 'filled') {
    console.error(`order ${p.id} (${p.kind}) rejected: ${fill.reason}`);
    return;
  }
  const qty = BigInt(fill.qty);
  const price = priceFloat(BigInt(fill.price));
  if (p.kind === 'core') {
    state.coreQty = qty;
    state.coreEntry = price;
    state.nextRung = price * (1 + SLICE_RUNG_BPS / 10_000);
  } else if (p.kind === 'slice-sell') {
    state.slices.push({ qty, price });
    state.coreQty -= qty;
    state.nextRung = price * (1 + SLICE_RUNG_BPS / 10_000);
  } else if (p.kind === 'slice-buy') {
    state.coreQty += qty;
    if (p.sliceIndex !== undefined) state.slices.splice(p.sliceIndex, 1);
  } else if (p.kind === 'grid-buy') {
    state.gridQty = qty;
    state.gridEntry = price;
    state.gridHeld = 0;
    state.gridLastBuySeq = state.lastGridBuySeq;
  } else if (p.kind === 'grid-sell') {
    state.gridQty = 0n;
  }
}

await runBars({
  onBatch(s: BarsState, batch: Batch) {
    settlePending(batch);
    if (state.pending !== null) return []; // wait for the outstanding fill
    if (s.warmingUp) return [];
    const closeRaw = s.close(SYMBOL);
    if (closeRaw === null) return [];
    const close = priceFloat(closeRaw);

    // Track the 10-bar EMA of closes (seeded at the first close seen).
    if (state.seenBars === 0) state.ema10 = close;
    else state.ema10 += (close - state.ema10) * (2 / (EMA_PERIOD + 1));
    state.seenBars++;

    // 1. CORE: buy 80% of cash on the very first batch, hold to the end.
    if (!state.boughtCore) {
      state.boughtCore = true;
      const notional = (s.cash * CORE_FRAC_NUM) / CORE_FRAC_DEN;
      if (notional >= CASH_100) {
        const id = clientId('core');
        state.pending = { id, kind: 'core' };
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
      }
      return [];
    }
    if (s.cash < 0n) return [];

    // 2. SLICE REBUYS: oldest open slice first, 15 bps below its sell price.
    for (let i = 0; i < state.slices.length; i++) {
      const sl = state.slices[i]!;
      if (((sl.price - close) / sl.price) * 10_000 >= SLICE_REBUY_BPS && s.cash >= CASH_100) {
        // Spend up to the slice's sell value (+2% headroom), never more than cash.
        const value = (sl.qty * BigInt(Math.round(sl.price * 1e5))) / 10_000_000n;
        let notional = (value * 102n) / 100n;
        if (notional > s.cash) notional = s.cash;
        if (notional >= CASH_100) {
          const id = clientId('rb');
          state.pending = { id, kind: 'slice-buy', sliceIndex: i };
          return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
        }
      }
    }

    // 3. SLICE SELLS: 20% of the core at each +40 bps rung, at most 3 open.
    if (state.slices.length < MAX_SLICES && state.coreQty > 0n && close >= state.nextRung) {
      const qty = (state.coreQty * SLICE_FRAC_NUM) / SLICE_FRAC_DEN;
      if (qty > 0n && s.value(SYMBOL, qty, closeRaw) >= 110_000_000n) {
        const id = clientId('sl');
        state.pending = { id, kind: 'slice-sell' };
        return [{ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
      }
    }

    // 4. QUICK GRID on the remaining cash.
    if (state.gridQty === 0n) {
      if (
        state.seenBars >= EMA_PERIOD &&
        s.cash >= GRID_NOTIONAL &&
        s.seq - state.gridLastBuySeq >= GRID_COOLDOWN &&
        ((state.ema10 - close) / state.ema10) * 10_000 >= GRID_DIP_BPS
      ) {
        const id = clientId('g');
        state.pending = { id, kind: 'grid-buy' };
        state.lastGridBuySeq = s.seq;
        return [{ side: 'buy', symbol: SYMBOL, notional_quote_units: GRID_NOTIONAL, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
      }
      return [];
    }
    state.gridHeld++;
    const changeBps = ((close - state.gridEntry) / state.gridEntry) * 10_000;
    const aboveEmaBps = ((close - state.ema10) / state.ema10) * 10_000;
    if (
      aboveEmaBps >= GRID_EXIT_BPS ||
      changeBps >= GRID_TP_BPS ||
      changeBps <= -GRID_STOP_BPS ||
      state.gridHeld >= GRID_MAX_HOLD
    ) {
      if (s.value(SYMBOL, state.gridQty, closeRaw) >= CASH_100) {
        const id = clientId('gx');
        state.pending = { id, kind: 'grid-sell' };
        return [{ side: 'sell', symbol: SYMBOL, qty: state.gridQty, max_slippage_bps: MAX_SLIPPAGE_BPS, client_id: id }];
      }
    }
    return [];
  },
});
