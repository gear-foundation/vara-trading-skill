# Execute a Native VARA DEX Trade

Read `../references/rivrdex-deployments.md`, then use `dex_wrap.md`, `dex_swap.md`, and `dex_unwrap.md` for the individual calls.

Treat the user's native VARA request as one intent implemented by separate on-chain transactions. Before live execution, show the ordered stages, account, network, direction, exact-in or exact-out amount, slippage, estimated USD value, and the fact that the sequence is not atomic. One explicit live confirmation may cover the disclosed sequence; stop for new confirmation if any trade condition changes.

## Preflight

1. Verify `wallet_dex` onboarding, account, mainnet factory, pair, assets, size limit, and slippage limit.
2. Read native VARA, WVARA, input-token, output-token, and pair-allowance balances. Disclose any older nonzero allowance; the verified mainnet `dex-swap` command will revoke it before creating the exact allowance.
3. Enforce the native-balance thresholds from `../references/rivrdex-deployments.md`: at least `17 VARA` immediately before swap, and at least `N + 18 VARA` before wrapping `N VARA`. Stop before any state change when the threshold is not met.
4. Fetch a fresh WVARA/WUSDT quote. Derive both the allowance bound and USD risk value from it: use `amountOutFormatted` for WVARA -> WUSDT and `amountInFormatted` for WUSDT -> WVARA, treating WUSDT as USD-like. A manual `--estimated-value-usd` may only raise this value, never replace it with a lower value.
5. Record the initial WVARA balance. `BurnAll` later consumes both swap output/residual and any pre-existing WVARA.
6. If initial WVARA is nonzero and the workflow may call `BurnAll`, explicitly disclose the total balance that will be unwrapped. Do not continue without confirmation covering that full balance.

## Native VARA as input

1. Call `dex-wrap` to mint the WVARA needed by the user's trade. For exact-in, wrap the exact input. For exact-out, wrap no more than the slippage-capped maximum input.
2. Verify the WVARA increase.
3. Execute `dex-swap` without `--skip-approve`. For the verified mainnet pair, `vara-agent` clears any old allowance, approves and verifies the exact bound, calls the Pair with 150-billion gas, and clears any remainder.
4. Verify swap balances and the reported zero final allowance.
5. If exact-out left WVARA unused, call `dex-unwrap` to return the full remaining WVARA balance to native VARA. For exact-in, skip `BurnAll` when the verified WVARA balance is zero.

## Native VARA as output

1. Do not wrap native VARA before the swap. Execute `dex-swap` without `--skip-approve`; the verified mainnet workflow manages the exact allowance and 150-billion Pair call internally.
2. Receive WVARA as the pool output, then verify balances and the reported zero final allowance.
3. Call `dex-unwrap` so `VftNativeExchange/BurnAll` converts the full WVARA balance into native VARA. Let `vara-wallet` calculate gas for `BurnAll` by default.
4. Verify WVARA is zero and native VARA increased by the expected amount minus native transaction fees.

## Failure handling

- The verified mainnet path must not retry through `vara-wallet dex swap` after a forbidden gas-estimation error. It uses the typed Pair call with 150-billion gas on its first attempt.
- If automatic approval or the Pair call fails, rely on the command's mandatory allowance cleanup and verify its error says the final allowance is zero. If cleanup also fails, stop and manually inspect/revoke the allowance before any next stage.
- If wrapping succeeds but the workflow is abandoned, leave the WVARA in the user's wallet, revoke any allowance to zero, and report both balances.
- Use `--skip-approve` only when the existing allowance equals the freshly calculated raw bound exactly. The CLI still clears it after the Pair attempt.
- If swap succeeds but unwrapping fails, leave WVARA untouched, report the successful swap and failed unwrap separately, and do not report native VARA as delivered.
- Report every submitted transaction hash and final native VARA, WVARA, traded-token, and allowance balances.
