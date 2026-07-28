# trade_guidance

Use this skill when the user asks for trading guidance, market-making ideas, order placement strategy, or a comparison of possible execution choices.

This skill is for explanation and planning only. It must not place orders.

## Allowed Actions

Use read-only data commands when useful:

```bash
vara-agent check-market --provider "{{provider}}" --symbol "{{symbol}}"
vara-agent ticker --provider "{{provider}}" --symbol "{{symbol}}"
vara-agent orderbook --provider "{{provider}}" --symbol "{{symbol}}" --limit "{{limit}}"
vara-agent balance --provider "{{provider}}"
vara-agent open-orders --provider "{{provider}}" --symbols "{{symbols}}" --limit "{{limit}}"
```

For RivrDEX, use only read-only discovery, pool, quote, and balance calls:

```bash
vara-agent dex-pairs --network mainnet
vara-agent dex-pool --token0 WVARA --token1 WUSDT --network mainnet
vara-agent dex-quote --token-in "{{token_in}}" --token-out "{{token_out}}" --amount "{{amount}}" --units human --network mainnet
vara-wallet --network mainnet --account "{{account}}" --json balance
vara-wallet --network mainnet --account "{{account}}" --json vft balance WVARA
vara-wallet --network mainnet --account "{{account}}" --json vft balance WUSDT
```

## Guidance Rules

- Do not provide investment advice.
- Do not say the user should buy, sell, hold, or market-make.
- Explain tradeoffs using current market data, fees, spread, liquidity, order size, and risk limits.
- Present options, not instructions.
- Prefer dry-run as the next step when the user is exploring.
- For DEX comparisons, explain pool price impact, slippage, non-atomic wrap/approve/swap/unwrap stages, the full-balance scope of `BurnAll`, and the native gas reserve. Do not call a quote field a fee when `vara-wallet` did not return one.
- Derive the WVARA/WUSDT USD risk value from the fresh quote's WUSDT side. A manual estimate must not lower it.
- Switch to `buy_spot`, `sell_spot`, `limit_buy_spot`, or `limit_sell_spot` only after the user explicitly asks to place or simulate a specific order.
- Switch to `dex_trade.md` or `dex_swap.md` only after the user explicitly asks to execute or simulate a specific swap.
- Never infer a live order from analysis or discussion.
- Never ask for API secrets in chat.

## Market-Making Guidance

When discussing maker-style trading:

- Explain that maker fee can be lower than taker fee, but fee savings do not remove price risk.
- Explain inventory risk: one side can fill while the opposite side does not.
- Explain adverse selection: passive orders often fill when the market moves against them.
- Check whether the current CLI can enforce maker-only/post-only. If it cannot, warn that a limit order can still execute as taker.
- Recommend small size, explicit risk limits, order monitoring, and cancel rules as safeguards.

## Suggested Response Shape

1. State what market data was checked.
2. Summarize best bid, best ask, spread, fees, and relevant liquidity.
3. List possible execution choices:
   - market order: fast, higher taker/slippage risk
   - passive limit order: may save fees/spread, may not fill
   - maker-style two-sided plan: can capture spread, has inventory risk
   - wait/no trade: avoids execution risk
4. State what dry-run command could be used next.
5. Ask for explicit confirmation only if the user wants an order or swap placed.
