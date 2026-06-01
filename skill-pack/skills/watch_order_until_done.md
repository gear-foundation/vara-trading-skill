# watch_order_until_done

Use this skill after an order has been created and the user wants the agent to monitor that exact order until it is finished.

This is a read-only polling workflow. It does not place, cancel, or modify orders.

## Required Input

- `provider`: `mexc`, `gateio`, or `coinbase`
- `symbol`: market symbol, for example `VARA/USDT`
- `order_id`: exchange order id returned by the order command
- `interval`: polling interval, for example `30s`, `5m`, or `1h`
- `limit`: recent order count to search, for example `50`

## Command

```bash
vara-agent watch --orders --provider "{{provider}}" --symbols "{{symbol}}" --order-id "{{order_id}}" --interval "{{interval}}" --limit "{{limit}}"
```

## Workflow

1. Extract the exchange order id from the order result, usually `result.id`.
2. Start the watcher with `--order-id`.
3. Report meaningful events to the user: `partial_fill`, `filled`, `canceled`, and `watch_stopped`.
4. Do not repeat every `heartbeat` unless the user asks for verbose output.
5. Stop naturally when the CLI emits `watch_stopped`.

## Terminal States

The watcher stops automatically when the tracked order becomes:

- `closed`
- `filled`
- `canceled`
- `cancelled`
- `expired`
- `rejected`

Use `--keep-running` only if the user explicitly asks to continue polling after the tracked order is finished.

## Safety

Do not start an unbounded watcher for a specific placed order without `--order-id`.

Watcher output is not permission to place a new order, cancel an order, or withdraw funds. Any follow-up action requires a separate explicit user request.
