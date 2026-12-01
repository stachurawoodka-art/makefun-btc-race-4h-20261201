// BTC 4h scalp race bot: mean-reversion dip ladder on 1-minute cbBTC bars.
//
// Idea, re-derived from the dev window: after a sharp 5-bar dip the price
// tends to bounce back over the next 10-30 bars (mean reversion), while a
// slow grind down does not. So the bot buys sharp dips in $100 lots (up to
// three, more lots on deeper dips), scales in when the dip deepens, and
// sells the position back in $100 tranches as it recovers (+15 / +30 bps,
// the rest at +45 bps). A fast waterfall (-60 bps within 20 bars of the
// last buy), a -80 bps stop and a 60-bar timeout cut the losers. After a
// partial sale, a -12 bps pullback from the sale price buys the tranche
// back; when flat, a -12 bps pullback from the last exit price re-enters.
// Every decision uses only the bars and fills the harness sent; no clock,
// no network, no randomness, so two runs agree exactly.
//
// Amounts are bigints throughout. Prices are the harness's integer prices
// (price_scale 5), quantities are base units (qty_scale 8), money is
// micro-USDC (quote_scale 6): a quantity Q at price P is worth
// Q * P / 10^7 micro-USDC.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const LOT_MICRO = 100_000_000n; // $100 per lot, in micro-USDC
const MAX_LOTS = 3;
const WINDOW = 5; // bars for the dip signal
const DROP_BPS = -16n; // 5-bar return at or below this buys
const DEEP_BPS = -25n; // at or below this, buy 2 lots at once
const DEEPER_BPS = -35n; // at or below this, buy 3 lots at once
const ADD_DROP_BPS = -18n; // scale in when this far below the last buy
const ADD_GAP = 2; // minimum bars between two buys
const TP_BPS = [15n, 30n, 45n]; // tranche take-profits vs average fill
const STOP_BPS = -80n; // stop-loss vs average fill, sells everything
const WATERFALL_BPS = -60n; // fast-fall cut vs average fill
const WATERFALL_BARS = 20; // ... only within this many bars of the last buy
const TIMEOUT_BARS = 60; // bars from the last buy, then sell everything
const PULLBACK_BPS = -12n; // rebuy / re-enter on a pullback this deep
const MAX_SLIPPAGE_BPS = 100;

// Return in basis points of `now` against `ref`, truncated toward zero.
function bpsChange(now: bigint, ref: bigint): bigint {
  if (ref === 0n) return 0n;
  return ((now - ref) * 10000n) / ref;
}

// Base units (qty_scale 8) worth `valueMicro` micro-USDC at price `price`
// (price_scale 5), rounded up so the value is at least `valueMicro`.
function qtyForValue(valueMicro: bigint, price: bigint): bigint {
  return (valueMicro * 10_000_000n + price - 1n) / price;
}

// --- run state, all of it derived from the harness messages ---

const closes: bigint[] = [];
let avgFill = 0n; // volume-weighted average fill price of the open position
let posQty = 0n; // open position quantity, from confirmed fills
let buys = 0; // lots bought for the current position
let soldCount = 0; // tranches already sold for the current position
let entryBar = -1; // seq of the most recent buy fill
let lastBuyBar = -1; // seq of the most recent buy fill
let lastBuyPrice = 0n; // fill price of the most recent buy
let lastSellPrice = 0n; // fill price of the most recent sell
let lastExitPrice = 0n; // fill price that flattened the last position
let oid = 1; // order id counter (client ids carry the order kind)

function nextId(kind: string): string {
  const id = kind + String(oid);
  oid += 1;
  return id;
}

function buyOrder(kind: string): OrderInput {
  return {
    side: 'buy',
    client_id: nextId(kind),
    symbol: SYMBOL,
    notional_quote_units: LOT_MICRO.toString(),
    max_slippage_bps: MAX_SLIPPAGE_BPS,
  };
}

function sellOrder(kind: string, qty: bigint): OrderInput {
  return {
    side: 'sell',
    client_id: nextId(kind),
    symbol: SYMBOL,
    qty: qty.toString(),
    max_slippage_bps: MAX_SLIPPAGE_BPS,
  };
}

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = BigInt(bar.c);
    closes.push(close);

    // Fold in the fills of the orders decided on the previous batch.
    for (const fill of batch.fills) {
      if (fill.symbol !== SYMBOL) continue;
      const price = BigInt(fill.price);
      const qty = BigInt(fill.qty);
      if (qty === 0n) continue;
      if (fill.side === 'buy') {
        avgFill =
          posQty === 0n
            ? price
            : (avgFill * posQty + price * qty) / (posQty + qty);
        posQty += qty;
        buys += 1;
        entryBar = state.seq;
        lastBuyBar = state.seq;
        lastBuyPrice = price;
        if (fill.client_id.startsWith('r')) soldCount = 0;
      } else {
        posQty -= qty;
        lastSellPrice = price;
        const kind = fill.client_id.charAt(0);
        if (kind === '1') soldCount = 1;
        else if (kind === '2') soldCount = 2;
        if (posQty <= 0n) {
          posQty = 0n;
          avgFill = 0n;
          buys = 0;
          soldCount = 0;
          lastExitPrice = price;
        }
      }
    }

    if (state.warmingUp) return [];
    if (posQty < 0n) posQty = 0n;

    if (posQty > 0n) {
      // Holding: manage the open position.
      const unreal = bpsChange(close, avgFill);
      const held = state.seq - entryBar;
      if (held <= WATERFALL_BARS && unreal <= WATERFALL_BPS) {
        return [sellOrder('x', posQty)];
      }
      if (soldCount < TP_BPS.length && unreal >= TP_BPS[soldCount]) {
        if (soldCount === TP_BPS.length - 1) {
          return [sellOrder('3', posQty)];
        }
        const tranche = qtyForValue(LOT_MICRO, close);
        const qty = tranche < posQty ? tranche : posQty;
        return [sellOrder(soldCount === 0 ? '1' : '2', qty)];
      }
      if (unreal <= STOP_BPS) return [sellOrder('x', posQty)];
      if (held >= TIMEOUT_BARS) return [sellOrder('x', posQty)];
      if (
        buys < MAX_LOTS &&
        state.seq - lastBuyBar >= ADD_GAP &&
        bpsChange(close, lastBuyPrice) <= ADD_DROP_BPS
      ) {
        if (state.cash >= LOT_MICRO) return [buyOrder('a')];
        return [];
      }
      if (
        soldCount >= 1 &&
        buys < MAX_LOTS &&
        lastSellPrice > 0n &&
        state.seq - lastBuyBar >= ADD_GAP &&
        bpsChange(close, lastSellPrice) <= PULLBACK_BPS
      ) {
        if (state.cash >= LOT_MICRO) return [buyOrder('r')];
        return [];
      }
      return [];
    }

    // Flat: look for a dip to buy, or a pullback below the last exit.
    if (closes.length < WINDOW + 1) return [];
    const fiveAgo = closes[closes.length - (WINDOW + 1)];
    const ret5 = bpsChange(close, fiveAgo);
    const pullback =
      lastExitPrice > 0n && bpsChange(close, lastExitPrice) <= PULLBACK_BPS;
    if (ret5 <= DROP_BPS || pullback) {
      let lots = 1;
      if (ret5 <= DEEPER_BPS) lots = 3;
      else if (ret5 <= DEEP_BPS) lots = 2;
      if (lots > MAX_LOTS) lots = MAX_LOTS;
      const affordable = Number(state.cash / LOT_MICRO);
      if (affordable < lots) lots = affordable;
      const room = Number(state.weightRoom(SYMBOL) / LOT_MICRO);
      if (room < lots) lots = room;
      if (lots < 1) return [];
      const orders: OrderInput[] = [];
      for (let i = 0; i < lots; i += 1) orders.push(buyOrder('e'));
      return orders;
    }
    return [];
  },
});
