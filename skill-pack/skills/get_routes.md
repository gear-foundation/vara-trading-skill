# get_routes

Use this skill when the user wants to know how they can buy or sell an asset through active CEX providers or RivrDEX.

## Command

```bash
vara-agent routes --side "{{side}}" --asset "{{asset}}" --quote "{{quote}}" --amount "{{amount}}"
```

## Required Input

- `side`: buy or sell
- `asset`: base asset, for example VARA, USDC, BTC, ETH
- `quote`: quote asset, for example USDT
- `amount`: amount in quote currency

## Output

Returns available CEX routes plus a RivrDEX route when the pair is in the known deployment registry. The DEX route includes factory, pair, and WVARA addresses plus native-asset handling metadata. For a VARA sell, `wrapRequiredBeforeSwap` is true. For a VARA buy, both `outputIsWrapped` and `unwrapRequiredAfterSwap` are true: the pool output is WVARA, but the user-facing workflow finishes with `VftNativeExchange/BurnAll` so the final asset is native VARA.

Run `check-market` before CEX execution. Run `dex-pool`, `dex-quote`, and the DEX balance preflight before RivrDEX execution. The mainnet native-balance minimum is `17 VARA` immediately before swap; a native-input workflow that wraps `N VARA` starts with at least `N + 18 VARA`.
