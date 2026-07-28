# Swap on RivrDEX

Require an explicit request to swap now. Start with dry-run:

```bash
vara-agent dex-swap --token-in "{{token_in}}" --token-out "{{token_out}}" --amount "{{amount}}" --units human --slippage-bps "{{slippage_bps}}" --mode dry-run --network mainnet
```

Dry-run must return a quote only. It must not approve tokens, select a signing account, or submit a transaction.

Reject bare native `VARA` at this low-level command boundary. If the user's requested trade has native VARA as input or output, read `dex_trade.md` and execute the required wrap/swap/unwrap stages with WVARA at the pool boundary.

For live execution, verify completed `wallet_dex` onboarding, exact network/factory/account, directed pair allowlist, USD-size limit, slippage limit, at least `17 VARA` of free native balance on mainnet, and the user's explicit confirmation. Then run:

```bash
vara-agent dex-swap --token-in "{{token_in}}" --token-out "{{token_out}}" --amount "{{amount}}" --units human --account "{{account}}" --slippage-bps "{{slippage_bps}}" --mode live --network mainnet --confirm
```

The live command fetches a fresh quote before its risk check. For WVARA -> WUSDT it uses quoted `amountOutFormatted`; for WUSDT -> WVARA it uses quoted `amountInFormatted`. A supplied `--estimated-value-usd` can raise this value but cannot lower it. Require that option only if neither quote side is USD-like.

For the verified mainnet pair, the command performs the full approval and Pair-call sequence internally. It reads the owner ActorId from the native-balance response's 32-byte `.address`, revokes any older nonzero allowance, approves and verifies the exact raw bound, invokes the typed Pair method with `150000000000` gas, then verifies and revokes any residual allowance. Exact-in approves `quote.amountIn`; exact-out approves `ceil(quote.amountIn * (10000 + slippage_bps) / 10000)`.

The Pair call uses the bundled `assets/rivrdex_pair.idl` and never estimates gas or sends a raw payload. On mainnet runtime spec 11000, 150 billion gas can reserve up to `15 VARA`; the `17 VARA` preflight threshold also preserves the `1 VARA` existential deposit and fee headroom. Unused gas is returned according to runtime execution.

Omit `--gas-limit` for the reviewed mainnet default. Pass it only to override the default with another explicitly reviewed Pair limit; the CLI then raises the native-balance threshold to `gas_limit * valuePerGas / 10^12 + 2 VARA` when needed.

Omit `--skip-approve` for normal use. With `--skip-approve`, the CLI requires the current allowance to equal the freshly derived raw bound exactly; it still verifies and clears the allowance after the Pair attempt. It rejects zero, insufficient, or broader allowances before submission.

If approval or the Pair call fails, require the CLI to clear and verify the allowance before returning the error. If cleanup itself fails, stop and report that the allowance may remain; do not continue to unwrap or another trade. After a successful swap, verify the input/output balances before continuing.

For another network or deployment, add its explicitly verified `--factory` and bind onboarding to the same address. Unless that pair is in the deployment registry, the CLI uses the normal `vara-wallet dex swap` path and automatic gas behavior.
