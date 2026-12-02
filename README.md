# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/sahin99chy/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/sahin99chy/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks pre-token DeFi protocols by peer-calibrated implied launch value, with a farm plan for each. It reads a sealed DefiLlama snapshot, values each protocol at the median market-cap-per-TVL that live tokens in its own category trade at, and hands in a static dashboard: a sortable, filterable board, a detail view per protocol, the live-token set it calibrates against, and the calibration behind the model.

## Run it

```sh
node main.ts --input /input
```

Node 22 or later, standard library only, nothing to install. The program reads the sealed snapshot at `/input/snapshot.json` (or `--input <snapshot.json|directory>`), writes the ranked board to `/output/board.json`, the dashboard data beside it, and the dossier. To write to a local directory instead of `/output`, set `MAKEFUN_OUTPUT_DIR`:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
