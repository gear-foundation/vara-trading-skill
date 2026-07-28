# get_balance

Use this skill when the user asks to check balances on a configured CEX provider or the onboarded RivrDEX wallet.

## Command

For a CEX:

```bash
vara-agent balance --provider "{{provider}}"
```

For the RivrDEX wallet, use read-only `vara-wallet` calls:

```bash
vara-wallet --network mainnet --account "{{account}}" --json balance
vara-wallet --network mainnet --account "{{account}}" --json vft balance WVARA
vara-wallet --network mainnet --account "{{account}}" --json vft balance WUSDT
```

The native balance response also supplies the 32-byte `.address` needed for allowance queries. Do not substitute `.addressSS58` where a Sails ActorId is required.

## Required Input

- CEX: `provider` is mexc, gateio, or coinbase.
- DEX: use the exact account and network recorded by `wallet_dex` onboarding.

## Output

For CEX, return only non-zero balances as a compact summary. For DEX, report native VARA, WVARA, WUSDT, and the owner ActorId only when it is needed for a subsequent allowance check. Do not expose wallet secrets.

## Safety

- Do not request API keys in chat.
- CEX credentials must already exist in local config.
- Never request a seed, mnemonic, passphrase, or decrypted `vara-wallet` export.
- Before a mainnet swap, require at least `17 VARA` native. Before wrapping `N VARA` for a full native-input workflow, require at least `N + 18 VARA`.
