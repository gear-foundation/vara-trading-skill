# Unwrap WVARA to Native VARA

Read `../references/rivrdex-deployments.md`. Keep unwrapping separate from the DEX swap.

Check the account's WVARA balance first. `VftNativeExchange/BurnAll` consumes the full WVARA balance; it does not accept an amount.

Start with a payload-only dry-run:

```bash
vara-agent dex-unwrap --network mainnet --mode dry-run
```

The command must encode `VftNativeExchange/BurnAll` with `args: []` and no attached value. Dry-run must not select an account, burn WVARA, or submit a message.

For live unwrapping, require completed `wallet_dex` onboarding, WVARA in the allowed assets, the exact onboarded account, a fresh WVARA -> WUSDT quote for the full balance, enough native VARA for the automatically calculated BurnAll gas, and the user's explicit confirmation that all WVARA will be converted. The CLI reads the full balance and derives its USD value from quoted `amountOutFormatted`. An explicit live native-VARA trade may cover this confirmation only when the full `dex_trade.md` sequence and the `BurnAll` scope were disclosed before execution:

```bash
vara-agent dex-unwrap --network mainnet --account "{{account}}" --mode live --confirm
```

Omit `--gas-limit` by default so `vara-wallet` calculates gas for `BurnAll`. Use an explicit gas limit only as a reviewed fallback if automatic calculation fails. Do not reuse the pair swap's 150-billion limit automatically.

Use the bundled `assets/vft_vara.idl`. Pass `--idl` only when the user explicitly supplies and verifies an override. After live execution, verify that WVARA is zero and native VARA increased before reporting success.
