# STRATEGY.md — BTC Ledger bot: trend + trailing stop, drawdown-first

## Idea

Score = final BTC × (1 − worst drawdown). A bot that rides a trend but gives
back 5% in a drawdown scores worse than a bot that gains less and never dips.
So this bot is picky about entries, sizes positions so one bad asset cannot
sink the ledger, and exits on a trailing stop the moment a trend turns — it
would rather bank a small gain and sit in BTC than ride a position down.

## Signals (per asset, ETH / SOL / RAY, 15-minute candles quoted in BTC)

All prices are exact integers (BigInt, pBTC per whole unit); no float is used
anywhere, so two runs on the same candles give byte-identical answers.

- **Trend buy.** Buy when the close is above the fast SMA, the fast SMA is
  above the slow SMA, and 8-bar and 32-bar momentum are both positive. The
  trend must be confirmed on two timeframes before any money moves.
- **Dip buy (off by default).** Optionally buy when the close is well below
  the slow SMA and the latest bar turns up.
- **Trailing stop.** Once in a position, track the highest close since entry.
  Sell everything when the close falls a fixed percent below that peak.
- **Trend-break exit.** Sell everything when the close drops under the fast
  SMA while 8-bar momentum is negative.
- **Drawdown brake.** The bot models its own ledger (BTC balance, positions,
  pending fills, fees) exactly as the replay does. When modelled equity is
  more than a fixed percent below its peak, it makes no new buys.
- **Sizing.** Each buy spends a fixed percent of total holdings; the spend is
  shrunk to what the BTC balance can cover less the spend of buys still
  waiting to fill, and the bot holds when even the 20% minimum does not fit.
  One position per asset at a time; a pending order blocks a new one.

## Parameters (defaults; tuned on the practice window, see below)

| Parameter | Value | Meaning |
| --- | --- | --- |
| fast SMA | 6 bars | Fast trend average |
| slow SMA | 48 bars | Slow trend average |
| Buy momentum (8-bar) | 30 bps | Minimum short momentum to buy |
| Buy momentum (32-bar) | 0 bps | Minimum medium momentum to buy |
| Buy size | 60% | Percent of holdings per buy |
| Trailing stop | 650 bps | Exit below peak since entry |
| Drawdown brake | 250 bps | Equity drawdown that blocks new buys |
| Warm-up | 8 bars | History needed before any trade |
| Fast-trend exit | off | Exits happen only on the trailing stop |
| Dip buy | off | Never fires in tuning; left off to avoid catching a falling knife |

## Why this should travel to the final window

The practice window (Dec 1–4) was a strong alt uptrend (BTC −11% in USD,
ETH/SOL/RAY +7–10% vs BTC), so a bot tuned only to it would just buy and
hold alts. This bot was instead checked for robustness: parameters were
chosen from a neighbourhood that scores well across the whole practice
window and on each half of it separately, and the trailing stop + drawdown
brake are regime-independent — if alts fall against BTC in the final window,
the bot exits early, sits in BTC, and its score stays near 1.0 instead of
riding the fall down.

## Practice-window result (kit's local grader)

- Score **1,067,825,126,857 pBTC** (1.0678 BTC after the drawdown factor)
- Final **1,089,766,068,913 pBTC** (~1.0898 BTC), worst drawdown **2.01%**
- **2 trades** (ETH 1, RAY 1), 0 of 864 decisions rejected, fees 6,270,174,643 pBTC
- L1 regrade reproduced byte for byte (deterministic)
- Split-half check: first half 0.9783 BTC score, second half 1.0634 BTC score —
  the bot breaks roughly even in the flat half and rides the rally half; the
  parameter neighbourhood (not a single sharp peak) scores 1.062–1.068 across
  the grid, so the choice is robust rather than overfit to one point.
