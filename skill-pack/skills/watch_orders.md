# watch_orders

Use this skill when the user explicitly asks to monitor their exchange orders for fills, cancellations, or status changes.

This is a read-only polling workflow. It does not place, cancel, or modify orders.

## Command

```bash
vara-agent watch --orders --provider "{{provider}}" --symbols "{{symbols}}" --interval "{{interval}}" --limit "{{limit}}"
```

When watching a specific order after creating it, pass the exchange order id. The watcher stops automatically when that tracked order becomes closed/filled/canceled:

```bash
vara-agent watch --orders --provider "{{provider}}" --symbols "{{symbols}}" --order-id "{{order_id}}" --interval "{{interval}}" --limit "{{limit}}"
```

## One-Shot Snapshot

Use `--once` when the user asks to test the watcher without keeping a long-running process open:

```bash
vara-agent watch --orders --provider "{{provider}}" --symbols "{{symbols}}" --interval "{{interval}}" --limit "{{limit}}" --once
```

## Required Input

- provider: `mexc`, `gateio`, or `coinbase`
- symbols: comma-separated market symbols, for example `VARA/USDT,USDC/USDT`
- interval: polling interval, for example `30s`, `5m`, or `1h`
- limit: recent order count per symbol, for example `50`
- order_id: optional exchange order id to track until terminal status

If `symbols` is omitted, the CLI uses onboarding allowed pairs.

## Output

The command prints JSON lines:

- `snapshot`: first read of current orders
- `heartbeat`: no changes since the previous read
- `new_order`: a new order appeared
- `partial_fill`: filled amount increased
- `filled`: order became closed/filled
- `canceled`: order became canceled
- `status_changed`: other status transition
- `fee_update`: fee data changed
- `trade_seen`: a new trade/fill record appeared
- `watch_stopped`: watcher stopped because the tracked order became terminal

## Safety

This command is read-only. It still requires exchange credentials with order-read permissions.

Do not treat watcher events as permission to trade. Any buy, sell, cancel, or withdrawal action still requires a separate explicit user request.
