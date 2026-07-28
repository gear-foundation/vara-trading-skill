# RivrDEX Onboarding

Use RivrDEX only through `vara-wallet >= 0.20.3`. Never request or handle a seed, mnemonic, passphrase, or decrypted wallet export.

1. Check `vara-wallet --version` and `vara-wallet wallet list`.
2. Ask permission before installing/upgrading `vara-wallet` or creating/importing a wallet.
3. Read `../references/rivrdex-deployments.md`; have the user verify the known mainnet factory or any override.
4. Run the continuous wizard when possible, or use:

```bash
vara-agent onboarding start
vara-agent onboarding understand
vara-agent onboarding choose-mode --mode wallet_dex
vara-agent onboarding choose-integration --integration rivrdex
vara-agent onboarding checklist --confirm
vara-agent onboarding configure-dex --network "{{network}}" --account "{{account}}"
vara-agent onboarding configure-risk --max-trade-size-usd "{{max_usd}}" --allowed-assets "{{assets}}" --allowed-pairs "{{directed_pairs}}" --max-slippage-percent "{{slippage_percent}}"
vara-agent onboarding validate
vara-agent onboarding dry-run
vara-agent onboarding final-confirm --confirm
```

Require both directions in `allowed-pairs` if the user intends to swap both ways.

`vara-agent onboarding dry-run` must itself fetch the first allowed pool and a read-only quote for `1` human unit of its input token. Treat success as the DEX dry-run proof; do not manually mark it complete. The command must not select an account, approve, sign, or submit.

Explain the fixed mainnet reserve during setup: the verified mainnet Pair call uses 150-billion gas by default and can reserve `15 VARA`; require `17 VARA` immediately before a swap and `N + 18 VARA` before a native-input workflow that wraps `N VARA`. This reserve is separate from the configured USD trade-size limit.

The command may omit `--factory` only for the known mainnet deployment. Add `--factory "{{factory}}"` for testnet, local, or another verified deployment.

The onboarding `final-confirm` step confirms that setup is ready; it does not authorize a future trade. For a live native-VARA trade, follow `dex_trade.md`: one later explicit confirmation may cover the fully disclosed non-atomic wrap/auto-approve/swap/unwrap chain while each state-changing `vara-agent` workflow command keeps its `--confirm` interlock.
