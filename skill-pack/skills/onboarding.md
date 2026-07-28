# onboarding

Use this skill before live trading setup or when the user asks how to connect the trading agent.

Do not ask for API keys or wallet secrets in chat. Configure CEX credentials locally and keep DEX signing inside `vara-wallet`.

Local setup files live in the user's home directory:

- `~/.vara-trading-agent/.env`
- `~/.vara-trading-agent/onboarding.json`

If you mention file mode `600`, explain that it means only the local OS user can read and write the file. Do not describe the config as a project-local `./trading-agent` directory.

## Command

Preferred continuous setup:

```bash
vara-agent onboarding interactive
```

Keep this command running and answer prompts from the user's choices. For example, choose MEXC for a CEX request or Wallet / DEX Trading for a RivrDEX request.

At the risk warning step, show the full warning before asking for `1` or `2`:

```text
This agent can analyze spot markets and execute trades on supported CEXs and RivrDEX after setup.

Crypto trading is risky. Start with dry-run or small amounts.
```

Use current-step output only as a fallback when interactive terminal control is unavailable:

```bash
vara-agent onboarding
```

For JSON output:

```bash
vara-agent onboarding --json
```

## Active Flow

1. Welcome / Risk Warning
2. Choose mode: CEX exchange or RivrDEX wallet trading
3. Choose the exchange/DEX and show its setup instructions
4. Confirm safety checklist
5. Confirm credentials or configure an encrypted local wallet account
6. Configure risk limits
7. Validate setup
8. Dry-run
9. Final confirmation
10. Ready

The flow should be continuous until either the user cancels or the wizard reaches an external setup task, such as creating API keys and saving them in `~/.vara-trading-agent/.env`.

When showing `Custom selection`, explain that the next answer must be comma-separated exchange IDs, for example `mexc,coinbase`, `gateio,coinbase`, or `mexc,gateio`.

Validation must test configured CEX API credentials by loading markets and fetching balances. Do not describe validation as only checking that env variables exist.

For RivrDEX, validation must check `vara-wallet >= 0.20.3`, the selected local account, network connectivity, and the verified factory. The following `vara-agent onboarding dry-run` step must automatically fetch the first allowed pool and a read-only quote for 1 unit of its input token; it must not merely mark a checkbox. Use `WVARA` on mainnet and `WTVARA` on testnet; bare `VARA` is native value, not a `vara-wallet` VFT alias. Explain that native VARA must be wrapped with a separate `dex-wrap` transaction before selling, and that mainnet needs `17 VARA` native before swap or input plus `18 VARA` before wrap. One explicit confirmation may cover the fully disclosed wrap/auto-approve/swap/unwrap chain, while every state-changing `vara-agent` workflow command still carries `--confirm`. Use the bundled WVARA IDL.

When the wizard pauses for MEXC credentials, make the local fields explicit:

```bash
MEXC_API_KEY=<paste MEXC API Key / Access Key here>
MEXC_API_SECRET=<paste MEXC Secret Key here>
```

When the wizard pauses for Gate.io credentials, make the local fields explicit:

```bash
GATEIO_API_KEY=<paste Gate.io API Key here>
GATEIO_API_SECRET=<paste Gate.io Secret Key here>
```

When the wizard pauses for Coinbase credentials, make the local fields explicit:

```bash
COINBASE_API_KEY=<paste Coinbase API Key name here>
COINBASE_API_SECRET=<paste Coinbase API Secret here>
```

Do not ask the user to paste key values into chat. Do not add old withdrawal-disabled wording to the MEXC or Gate.io setup checklist; withdrawal setup is a separate explicit opt-in flow.

If the user chooses multiple exchanges, show the full setup instructions for each selected exchange before asking the user to confirm the checklist. Do not summarize them as a short generic checklist.

For Gate.io, explicitly say that the API key is created in API Key Management. Mention withdrawal only as a separate high-risk opt-in capability that should use a dedicated withdrawal key if the user explicitly wants withdrawal automation.

For Coinbase, explicitly say that the API key is created in Coinbase Developer Platform / Advanced Trade API key management, scoped to one portfolio, and should have View + Trade only. Transfer permission is not part of normal trading setup.

Coinbase VARA note: `VARA/USDC` and `VARA/USD` are useful Coinbase market examples. `VARA/USDT` was not observed during testing; always run `check-market` before adding a Coinbase pair to live risk limits.

## Safety

- Trading API keys must have read and spot trade permissions only.
- Withdrawal keys are separate and require explicit opt-in configuration.
- Credentials must be stored in `~/.vara-trading-agent/.env`.
- Live trading requires onboarding to be ready and the user to explicitly request live execution.
- Live DEX swaps require the exact onboarded network, factory, account, directed pair, size limit, slippage limit, and `--confirm`.
