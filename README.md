[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/wk051420062-source/makefun-btc-ledger/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/wk051420062-source/makefun-btc-ledger/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger bot — trend + trailing stop, drawdown-first

A trading bot for make.fun's [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) bounty ($50 in USDC, 3 places paid). It starts with 1 BTC of paper money and trades ETH, SOL and RAY against BTC on 15-minute candles, paying a 0.3% fee per trade. Score is final BTC × (1 − worst drawdown).

## Strategy

Trend-following with a trailing stop and an equity drawdown brake — see [STRATEGY.md](STRATEGY.md) for the full write-up:

- **Buy** when the close is above the fast SMA, the fast SMA is above the slow SMA, and 8-bar and 32-bar momentum are positive.
- **Exit** everything on a trailing stop (close falls 6.5% below the highest close since entry). No fast-trend exit: 15-minute noise whipsaws it into fee-churning.
- **Brake**: no new buys while the bot's own modelled equity is more than a fixed percent below its peak.
- One position per asset at a time; all math is exact BigInt, so two runs on the same candles give byte-identical answers.

## Practice-window result (kit's local grader)

| Metric | Value |
| --- | --- |
| Score | 1,067,825,126,857 pBTC |
| Final BTC | 1,089,766,068,913 pBTC (~1.0898 BTC) |
| Worst drawdown | 2.01% |
| Trades | 2 (ETH 1, RAY 1), 0 of 864 decisions rejected |

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/btc-ledger/v1` on stdin/stdout (newline-delimited JSON, one candle in, one decision out). Node 22; no dependencies, no network, no wall clock, no randomness.

## Files

- `main.ts` — the whole bot (Node 22, standard library only).
- `STRATEGY.md` — how the bot decides.
- `README.md` — this file.
- `LICENSE` — MIT.
- `.makefun/owner.json` — claim file naming the payout wallet.

MIT licensed (see `LICENSE`).
