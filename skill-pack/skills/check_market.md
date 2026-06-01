# check_market

Use this skill before trading to verify whether a market exists and is active on a CEX provider.

## Command

```bash
vara-agent check-market --provider "{{provider}}" --symbol "{{symbol}}"
```

## Required Input

- `provider`: mexc, gateio, or coinbase
- `symbol`: for example VARA/USDT, USDC/USDT, VARA/USDC on Coinbase, or VARA/USD on Coinbase

Coinbase VARA note: `VARA/USDC` and `VARA/USD` are useful Coinbase market examples. `VARA/USDT` was not observed during testing; verify with this command before using a pair in live risk limits.

## Output

Returns JSON with:

- whether the market exists
- whether the market is active
- market limits
- market precision
