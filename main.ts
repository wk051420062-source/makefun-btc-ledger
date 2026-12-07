// BTC Ledger bot — "Trend + trailing stop, drawdown-first".
//
// Protocol agent-fun/btc-ledger/v1: one JSON candle line in per asset on stdin,
// exactly one decision line out per line in. Prices are decimal integer strings
// in pBTC per whole unit. Start 1 BTC of paper money; every trade pays a 0.3%
// fee and fills at the asset's next candle open; score = final BTC x (1 - worst
// drawdown). This bot trades ETH, SOL and RAY against BTC on 15-minute candles.
//
// Strategy (see STRATEGY.md for the full write-up):
//   - Trend buy: close above the fast SMA, fast SMA above the slow SMA, and
//     short- and medium-term momentum positive -> buy BUY_PCT of holdings.
//   - Dip buy (optional): close well below the slow SMA with the latest bar
//     turning up -> buy BUY_PCT.
//   - Trailing stop: once in, exit everything when the close falls STOP_BPS
//     below the highest close since entry. No fast-trend exit: 15-minute
//     noise whipsaws a fast exit into fee-churning (verified in tuning).
//   - Drawdown brake: when the bot's own modelled equity is BRAKE_BPS below its
//     peak, no new buys.
//   - One position per asset at a time; a pending order blocks a new one.
// All math is BigInt (exact integers, no float anywhere), so two runs on the
// same candles give byte-identical answers. No network, no wall clock, no
// randomness. Node 22, standard library only, single file.
//
// Parameters come from BTCLEDGER_* environment variables when set (used for
// local tuning); the sandbox runs with none set, so the defaults below apply.
const STEP_MS = 15 * 60_000;
const PBTC = 10n ** 12n;
const HOLD = { action: 'hold' } as const;

function envInt(name: string, def: number): number {
  const v = process.env[name];
  if (v === undefined) return def;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : def;
}

const P = {
  fast: envInt('BTCLEDGER_FAST', 6), // fast SMA length, bars
  slow: envInt('BTCLEDGER_SLOW', 48), // slow SMA length, bars
  buyMom8Bps: envInt('BTCLEDGER_BUY_MOM8_BPS', 30), // min 8-bar momentum to buy, bps
  buyMom32Bps: envInt('BTCLEDGER_BUY_MOM32_BPS', 0), // min 32-bar momentum to buy, bps
  buyPct: envInt('BTCLEDGER_BUY_PCT', 60), // percent of holdings per buy
  stopBps: envInt('BTCLEDGER_STOP_BPS', 650), // trailing stop below peak since entry, bps
  brakeBps: envInt('BTCLEDGER_BRAKE_BPS', 250), // equity drawdown brake, bps
  dipBps: envInt('BTCLEDGER_DIP_BPS', 0), // dip below slow SMA to dip-buy, bps (0 = off)
  trendExit: envInt('BTCLEDGER_TREND_EXIT', 0), // 1 = exit on fast-trend break
  warmup: envInt('BTCLEDGER_WARMUP', 8), // bars of history before any trade
};

const value = (q: bigint, p: bigint): bigint => (q * p) / PBTC;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface AssetState {
  closes: bigint[]; // closes seen, oldest first
  qty: bigint; // modelled position, 10^-12 units
  pending: { side: 'buy' | 'sell'; amount: bigint; t: number } | null; // spend (buy) or qty (sell)
  peakSinceEntry: bigint; // highest close since the position opened
  entryOpen: bigint; // fill price of the current position
}

const assets = new Map<string, AssetState>();
let btcBal = PBTC; // modelled BTC balance, pBTC
const latest = new Map<string, bigint>();
let peakEquity = PBTC;

function stateFor(asset: string): AssetState {
  let s = assets.get(asset);
  if (s === undefined) {
    s = { closes: [], qty: 0n, pending: null, peakSinceEntry: 0n, entryOpen: 0n };
    assets.set(asset, s);
  }
  return s;
}

function equity(): bigint {
  let e = btcBal;
  for (const [a, s] of assets) if (s.qty > 0n) e += value(s.qty, latest.get(a)!);
  return e;
}

/** SMA of the last n closes (integer division); null when not enough history. */
function sma(closes: bigint[], n: number): bigint | null {
  if (closes.length < n) return null;
  let sum = 0n;
  for (let i = closes.length - n; i < closes.length; i++) sum += closes[i];
  return sum / BigInt(n);
}

/** Momentum of the close vs the close k bars ago, in basis points (signed). */
function momBps(closes: bigint[], k: number): number | null {
  if (closes.length <= k) return null;
  const now = closes[closes.length - 1];
  const ago = closes[closes.length - 1 - k];
  if (ago === 0n) return null;
  return Number(((now - ago) * 10000n) / ago);
}

function decide(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD;
  }
  const a = asset as string;
  const tt = t as number;
  const o = BigInt(open as string);
  const k = BigInt(close as string);
  const s = stateFor(a);

  // Settle this asset's pending order: it filled at this candle's open when
  // this is the very next step; a later line means it was rejected.
  if (s.pending !== null) {
    if (tt === s.pending.t + STEP_MS) {
      if (s.pending.side === 'buy') {
        const q = (afterFee(s.pending.amount) * PBTC) / o;
        if (q > 0n) {
          btcBal -= s.pending.amount;
          s.qty += q;
          s.entryOpen = o;
          s.peakSinceEntry = o;
        }
      } else {
        const q = s.pending.amount;
        if (q > 0n && s.qty >= q) {
          btcBal += afterFee(value(q, o));
          s.qty -= q;
        }
      }
    }
    s.pending = null;
  }

  latest.set(a, k);
  s.closes.push(k);
  if (s.closes.length > 160) s.closes.splice(0, s.closes.length - 160);

  const E = equity();
  if (E > peakEquity) peakEquity = E;
  const ddBps = peakEquity > 0n ? Number(((peakEquity - E) * 10000n) / peakEquity) : 0;

  if (s.qty > 0n) {
    if (k > s.peakSinceEntry) s.peakSinceEntry = k;
    // Trailing stop: close fell STOP_BPS below the peak since entry.
    if (k < (s.peakSinceEntry * BigInt(10000 - P.stopBps)) / 10000n) {
      s.pending = { side: 'sell', amount: s.qty, t: tt };
      return { action: 'sell', pct: 100 };
    }
    // Trend break: close under the fast SMA with negative short momentum.
    if (P.trendExit === 1) {
      const f = sma(s.closes, P.fast);
      const m8 = momBps(s.closes, 8);
      if (f !== null && m8 !== null && k < f && m8 < 0) {
        s.pending = { side: 'sell', amount: s.qty, t: tt };
        return { action: 'sell', pct: 100 };
      }
    }
    return HOLD;
  }

  // Flat: only trade once warmed up, and never while an order is pending.
  if (s.pending !== null) return HOLD;
  if (s.closes.length < P.warmup) return HOLD;
  if (ddBps >= P.brakeBps) return HOLD;

  const f = sma(s.closes, P.fast);
  const sl = sma(s.closes, P.slow);
  const m8 = momBps(s.closes, 8);
  const m32 = momBps(s.closes, 32);
  if (f === null || sl === null || m8 === null || m32 === null) return HOLD;

  // Trend buy: uptrend across both SMAs with positive momentum. The spend
  // must fit the BTC balance less the spend of buys still waiting to fill
  // (the replay rejects a buy that does not); shrink the percent to what
  // fits, and hold when even 20% does not.
  if (k > f && f > sl && m8 >= P.buyMom8Bps && m32 >= P.buyMom32Bps) {
    const reserved = [...assets.values()].reduce(
      (s, st) => s + (st.pending !== null && st.pending.side === 'buy' ? st.pending.amount : 0n),
      0n,
    );
    const afford = btcBal > reserved ? Number(((btcBal - reserved) * 100n) / E) : 0;
    const pct = Math.min(P.buyPct, afford);
    if (pct >= 20) {
      s.pending = { side: 'buy', amount: (E * BigInt(pct)) / 100n, t: tt };
      return { action: 'buy', pct };
    }
    return HOLD;
  }
  // Dip buy: well below the slow SMA with the latest bar turning up.
  if (P.dipBps > 0 && k < (sl * BigInt(10000 - P.dipBps)) / 10000n && m8 > 0) {
    const reserved = [...assets.values()].reduce(
      (s, st) => s + (st.pending !== null && st.pending.side === 'buy' ? st.pending.amount : 0n),
      0n,
    );
    const afford = btcBal > reserved ? Number(((btcBal - reserved) * 100n) / E) : 0;
    const pct = Math.min(P.buyPct, afford);
    if (pct >= 20) {
      s.pending = { side: 'buy', amount: (E * BigInt(pct)) / 100n, t: tt };
      return { action: 'buy', pct };
    }
  }
  return HOLD;
}

async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(`${JSON.stringify(decide(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
