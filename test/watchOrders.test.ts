import assert from "node:assert/strict";
import test from "node:test";

import type { NormalizedOrder } from "../src/exchanges/ccxtAdapter.ts";
import {
  diffOrderSnapshots,
  filterOrdersById,
  getWatchStopDecision,
  isTerminalOrder,
  parseIntervalMs,
} from "../src/watchOrders.ts";

test("parseIntervalMs accepts common watch interval formats", () => {
  assert.equal(parseIntervalMs("5m"), 300_000);
  assert.equal(parseIntervalMs("30s"), 30_000);
  assert.equal(parseIntervalMs("1000ms"), 1_000);
  assert.equal(parseIntervalMs("1h"), 3_600_000);
  assert.equal(parseIntervalMs("2"), 2_000);
});

test("parseIntervalMs rejects invalid intervals", () => {
  assert.throws(() => parseIntervalMs("0s"), /interval must be positive/);
  assert.throws(() => parseIntervalMs("abc"), /interval must use a positive value/);
});

test("diffOrderSnapshots emits new_order for unseen orders", () => {
  const events = diffOrderSnapshots([], [
    order({ id: "1", status: "open" }),
  ]);

  assert.deepEqual(events.map((event) => event.type), ["new_order"]);
  assert.equal(events[0]?.order_id, "1");
});

test("diffOrderSnapshots emits partial_fill when filled increases on an open order", () => {
  const events = diffOrderSnapshots([
    order({ id: "1", status: "open", filled: "0", remaining: "100" }),
  ], [
    order({ id: "1", status: "open", filled: "25", remaining: "75" }),
  ]);

  assert.deepEqual(events.map((event) => event.type), ["partial_fill"]);
  assert.equal(events[0]?.previous_filled, "0");
  assert.equal(events[0]?.filled, "25");
});

test("diffOrderSnapshots emits filled when an order closes", () => {
  const events = diffOrderSnapshots([
    order({ id: "1", status: "open", amount: "100", filled: "25", remaining: "75" }),
  ], [
    order({ id: "1", status: "closed", amount: "100", filled: "100", remaining: "0" }),
  ]);

  assert.deepEqual(events.map((event) => event.type), ["filled"]);
  assert.equal(events[0]?.previous_status, "open");
  assert.equal(events[0]?.status, "closed");
});

test("diffOrderSnapshots emits canceled when an order is canceled", () => {
  const events = diffOrderSnapshots([
    order({ id: "1", status: "open", filled: "0", remaining: "100" }),
  ], [
    order({ id: "1", status: "canceled", filled: "0", remaining: "100" }),
  ]);

  assert.deepEqual(events.map((event) => event.type), ["canceled"]);
});

test("diffOrderSnapshots emits fee_update and trade_seen", () => {
  const events = diffOrderSnapshots([
    order({
      id: "1",
      status: "closed",
      filled: "100",
      fee: null,
      trades: [{ id: "t1", amount: "50" }],
    }),
  ], [
    order({
      id: "1",
      status: "closed",
      filled: "100",
      fee: { currency: "USDT", cost: "0.01" },
      trades: [
        { id: "t1", amount: "50" },
        { id: "t2", amount: "50" },
      ],
    }),
  ]);

  assert.deepEqual(events.map((event) => event.type), ["fee_update", "trade_seen"]);
  assert.equal(events[1]?.trade_id, "t2");
});

test("isTerminalOrder recognizes filled and canceled exchange states", () => {
  assert.equal(isTerminalOrder(order({ status: "open", filled: "0", remaining: "100" })), false);
  assert.equal(isTerminalOrder(order({ status: "closed", filled: "100", remaining: "0" })), true);
  assert.equal(isTerminalOrder(order({ status: "canceled" })), true);
  assert.equal(isTerminalOrder(order({ status: "expired" })), true);
  assert.equal(isTerminalOrder(order({ status: "open", amount: "100", filled: "100", remaining: "0" })), true);
});

test("filterOrdersById returns only the tracked order", () => {
  assert.deepEqual(
    filterOrdersById([
      order({ id: "tracked" }),
      order({ id: "other" }),
    ], "tracked").map((trackedOrder) => trackedOrder.id),
    ["tracked"],
  );
});

test("getWatchStopDecision stops when the tracked order is terminal in the snapshot", () => {
  const trackedOrder = order({ id: "tracked", status: "closed", filled: "100", remaining: "0" });
  const decision = getWatchStopDecision({
    snapshot: [trackedOrder, order({ id: "other", status: "open" })],
    events: [],
    orderId: "tracked",
    stopOnTerminal: true,
  });

  assert.equal(decision.stop, true);

  if (decision.stop) {
    assert.equal(decision.reason, "tracked_order_terminal");
    assert.equal(decision.order.id, "tracked");
  }
});

test("getWatchStopDecision does not stop for terminal orders outside the tracked order id", () => {
  const decision = getWatchStopDecision({
    snapshot: [
      order({ id: "tracked", status: "open" }),
      order({ id: "other", status: "closed", filled: "100", remaining: "0" }),
    ],
    events: [],
    orderId: "tracked",
    stopOnTerminal: true,
  });

  assert.deepEqual(decision, { stop: false });
});

test("getWatchStopDecision stops on a terminal event when no order id is tracked", () => {
  const [event] = diffOrderSnapshots([
    order({ id: "1", status: "open", amount: "100", filled: "0", remaining: "100" }),
  ], [
    order({ id: "1", status: "closed", amount: "100", filled: "100", remaining: "0" }),
  ]);

  const decision = getWatchStopDecision({
    snapshot: [],
    events: [event],
    stopOnTerminal: true,
  });

  assert.equal(decision.stop, true);

  if (decision.stop) {
    assert.equal(decision.reason, "terminal_event");
    assert.equal(decision.order.id, "1");
  }
});

function order(overrides: Partial<NormalizedOrder>): NormalizedOrder {
  return {
    id: null,
    client_order_id: null,
    timestamp: null,
    datetime: null,
    symbol: "VARA/USDT",
    type: "limit",
    side: "buy",
    price: "0.0006",
    amount: "100",
    filled: "0",
    remaining: "100",
    cost: "0",
    average: null,
    status: "open",
    fee: null,
    trades: null,
    ...overrides,
  };
}
