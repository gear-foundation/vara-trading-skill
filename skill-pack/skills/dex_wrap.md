# Wrap Native VARA

Read `../references/rivrdex-deployments.md`. Keep wrapping separate from the DEX swap.

Start with a payload-only dry-run:

```bash
vara-agent dex-wrap --amount "{{vara_amount}}" --units human --network mainnet --mode dry-run
```

The command must encode `VftNativeExchange/Mint` with `args: []` and the requested amount as attached native value. Dry-run must not select an account, transfer VARA, or submit a message.

For live wrapping, require completed `wallet_dex` onboarding, WVARA in the allowed assets, the exact onboarded account, a fresh WVARA -> WUSDT quote within the configured USD limit, native balance of at least `wrapped amount + 18 VARA`, and the user's explicit confirmation. The CLI derives the USD value from quoted `amountOutFormatted`; a manual value may only raise it:

```bash
vara-agent dex-wrap --amount "{{vara_amount}}" --units human --network mainnet --account "{{account}}" --mode live --confirm
```

Do not infer consent from a quote or discussion. An explicit live native-VARA DEX trade may authorize wrapping as the first stage only when the agent has shown the full multi-transaction workflow from `dex_trade.md` and the amount/slippage terms have not changed. Verify the WVARA increase before approval or swap.
Never use a raw payload.
Use the bundled `assets/vft_vara.idl`. Pass `--idl` only when the user explicitly supplies and verifies an override.
