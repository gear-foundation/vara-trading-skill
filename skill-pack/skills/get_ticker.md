# get_ticker

Use this skill when the user asks for current market data for a spot pair on a CEX provider.

## Required Input

- `provider`: mexc, gateio, or coinbase
- `symbol`: spot market symbol, for example VARA/USDT, VARA/USDC on Coinbase, or VARA/USD on Coinbase

Coinbase VARA note: `VARA/USDC` and `VARA/USD` are useful Coinbase market examples. `VARA/USDT` was not observed during testing.

## Command

```bash
vara-agent ticker --provider "{{provider}}" --symbol "{{symbol}}"
```
