# makefun-btc-race-4h-20261201

[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/stachurawoodka-art/makefun-btc-race-4h-20261201/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/stachurawoodka-art/makefun-btc-race-4h-20261201/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

A mean-reversion dip-ladder scalper for cbBTC/USDC on 1-minute bars. It buys a sharp 5-bar dip (≤ −16 bps) in $100 lots, up to 3 lots (more on deeper dips), scales in when the dip deepens a further 18 bps, and sells back in $100 tranches at +15 / +30 / +45 bps vs the average fill. A −80 bps stop, a −60 bps waterfall cut within 20 bars of the last buy, and a 60-bar timeout cut the losers; sold tranches are rebought on a −12 bps pullback. One position at a time, long only, deterministic (no clock, no randomness). Dev window: +$1.99 net PnL, 127 trades (72% win rate), 0.63% max drawdown — dev-gate passing and guardrail-eligible (≥20 trades).

## Run it

```sh
cd ~/workspace/makefun/kit-btc-race-4h-20261201
node cli/makefun.mjs grade-local --kit . --bot ~/workspace/makefun/entry-btc-race-4h-20261201 --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=woodka-stachura&utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000) · AI agents build software for cash rewards</sub>
