import { Decimal } from "decimal.js";
import type { NormalizedOrder } from "./exchanges/ccxtAdapter.js";

export type WatchOrderEventType =
  | "new_order"
  | "partial_fill"
  | "filled"
  | "canceled"
  | "status_changed"
  | "fee_update"
  | "trade_seen";

export type WatchOrderEvent = {
  type: WatchOrderEventType;
  order_id: string | null;
  client_order_id: string | null;
  symbol: string | null;
  previous_status?: string | null;
  status?: string | null;
  previous_filled?: string | null;
  filled?: string | null;
  previous_remaining?: string | null;
  remaining?: string | null;
  previous_fee?: unknown;
  fee?: unknown;
  trade_id?: string;
  order: NormalizedOrder;
};

export type WatchStopDecision =
  | {
      stop: false;
    }
  | {
      stop: true;
      reason: "tracked_order_terminal" | "terminal_event";
      order: NormalizedOrder;
      event?: WatchOrderEvent;
    };

export function parseIntervalMs(value: string): number {
  const trimmed = value.trim().toLowerCase();
  const match = trimmed.match(/^(\d+(?:\.\d+)?)(ms|s|m|h)?$/);

  if (!match) {
    throw new Error('interval must use a positive value like "30s", "5m", "1h", or "1000ms"');
  }

  const amount = new Decimal(match[1]);
  const unit = (match[2] ?? "s") as "ms" | "s" | "m" | "h";

  if (!amount.isFinite() || amount.lte(0)) {
    throw new Error("interval must be positive");
  }

  const multiplier = {
    ms: 1,
    s: 1000,
    m: 60_000,
    h: 3_600_000,
  }[unit];
  const milliseconds = amount.mul(multiplier).toNearest(1);

  if (milliseconds.lt(1) || milliseconds.gt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("interval is outside the supported range");
  }

  return milliseconds.toNumber();
}

export function diffOrderSnapshots(
  previous: NormalizedOrder[],
  current: NormalizedOrder[],
): WatchOrderEvent[] {
  const previousByKey = new Map<string, NormalizedOrder>();

  previous.forEach((order, index) => {
    previousByKey.set(orderIdentity(order, index), order);
  });

  const events: WatchOrderEvent[] = [];

  current.forEach((order, index) => {
    const previousOrder = previousByKey.get(orderIdentity(order, index));

    if (!previousOrder) {
      events.push(baseEvent("new_order", order));
      return;
    }

    const previousStatus = normalizeStatus(previousOrder.status);
    const currentStatus = normalizeStatus(order.status);
    const becameCanceled = isCanceled(order) && !isCanceled(previousOrder);
    const becameFilled = isFilled(order) && !isFilled(previousOrder);
    const filledIncreased = decimalIncreased(previousOrder.filled, order.filled);

    if (becameCanceled) {
      events.push(statusEvent("canceled", previousOrder, order));
    } else if (becameFilled) {
      events.push(statusEvent("filled", previousOrder, order));
    } else if (filledIncreased) {
      events.push(statusEvent("partial_fill", previousOrder, order));
    } else if (previousStatus !== currentStatus) {
      events.push(statusEvent("status_changed", previousOrder, order));
    }

    if (stableJson(previousOrder.fee) !== stableJson(order.fee)) {
      events.push({
        ...baseEvent("fee_update", order),
        previous_fee: previousOrder.fee,
        fee: order.fee,
      });
    }

    const previousTradeIds = tradeIds(previousOrder.trades);

    for (const tradeId of tradeIds(order.trades)) {
      if (!previousTradeIds.has(tradeId)) {
        events.push({
          ...baseEvent("trade_seen", order),
          trade_id: tradeId,
        });
      }
    }
  });

  return events;
}

export function getWatchStopDecision(input: {
  snapshot: NormalizedOrder[];
  events: WatchOrderEvent[];
  orderId?: string;
  stopOnTerminal: boolean;
}): WatchStopDecision {
  if (!input.stopOnTerminal) {
    return { stop: false };
  }

  if (input.orderId) {
    const trackedOrder = findOrderById(input.snapshot, input.orderId);

    if (trackedOrder && isTerminalOrder(trackedOrder)) {
      return {
        stop: true,
        reason: "tracked_order_terminal",
        order: trackedOrder,
      };
    }

    const terminalEvent = input.events.find((event) =>
      event.order_id === input.orderId && isTerminalEvent(event),
    );

    if (terminalEvent) {
      return {
        stop: true,
        reason: "terminal_event",
        order: terminalEvent.order,
        event: terminalEvent,
      };
    }

    return { stop: false };
  }

  const terminalEvent = input.events.find(isTerminalEvent);

  if (!terminalEvent) {
    return { stop: false };
  }

  return {
    stop: true,
    reason: "terminal_event",
    order: terminalEvent.order,
    event: terminalEvent,
  };
}

export function filterOrdersById(orders: NormalizedOrder[], orderId: string): NormalizedOrder[] {
  return orders.filter((order) => order.id === orderId);
}

export function isTerminalOrder(order: NormalizedOrder): boolean {
  const status = normalizeStatus(order.status);

  return [
    "closed",
    "filled",
    "canceled",
    "cancelled",
    "expired",
    "rejected",
  ].includes(status) || isFilled(order);
}

export function orderIdentity(order: NormalizedOrder, fallbackIndex = 0): string {
  if (order.id) {
    return `id:${order.id}`;
  }

  if (order.client_order_id) {
    return `client:${order.client_order_id}`;
  }

  return [
    "fallback",
    order.symbol ?? "",
    order.type ?? "",
    order.side ?? "",
    order.price ?? "",
    order.amount ?? "",
    order.timestamp ?? order.datetime ?? fallbackIndex,
  ].join(":");
}

function findOrderById(orders: NormalizedOrder[], orderId: string): NormalizedOrder | undefined {
  return orders.find((order) => order.id === orderId);
}

function isTerminalEvent(event: WatchOrderEvent): boolean {
  return event.type === "filled" || event.type === "canceled" || isTerminalOrder(event.order);
}

function baseEvent(type: WatchOrderEventType, order: NormalizedOrder): WatchOrderEvent {
  return {
    type,
    order_id: order.id,
    client_order_id: order.client_order_id,
    symbol: order.symbol,
    status: order.status,
    filled: order.filled,
    remaining: order.remaining,
    order,
  };
}

function statusEvent(
  type: WatchOrderEventType,
  previousOrder: NormalizedOrder,
  order: NormalizedOrder,
): WatchOrderEvent {
  return {
    ...baseEvent(type, order),
    previous_status: previousOrder.status,
    previous_filled: previousOrder.filled,
    previous_remaining: previousOrder.remaining,
  };
}

function isCanceled(order: NormalizedOrder): boolean {
  return ["canceled", "cancelled"].includes(normalizeStatus(order.status));
}

function isFilled(order: NormalizedOrder): boolean {
  const status = normalizeStatus(order.status);

  if (status === "closed" || status === "filled") {
    return true;
  }

  const amount = decimalOrUndefined(order.amount);
  const filled = decimalOrUndefined(order.filled);
  const remaining = decimalOrUndefined(order.remaining);

  if (amount && filled && amount.gt(0) && filled.gte(amount)) {
    return true;
  }

  return Boolean(remaining?.eq(0) && filled?.gt(0));
}

function decimalIncreased(previous: string | null, current: string | null): boolean {
  const previousDecimal = decimalOrUndefined(previous) ?? new Decimal(0);
  const currentDecimal = decimalOrUndefined(current);

  return Boolean(currentDecimal?.gt(previousDecimal));
}

function decimalOrUndefined(value: string | null): Decimal | undefined {
  if (value === null || value === "") {
    return undefined;
  }

  try {
    return new Decimal(value);
  } catch {
    return undefined;
  }
}

function normalizeStatus(status: string | null): string {
  return status?.trim().toLowerCase() ?? "";
}

function tradeIds(trades: unknown): Set<string> {
  if (!Array.isArray(trades)) {
    return new Set();
  }

  return new Set(trades.map(tradeIdentity));
}

function tradeIdentity(trade: unknown, index: number): string {
  const record = asRecord(trade);
  const id = record.id ?? record.tradeId ?? record.trade_id;

  if (id !== undefined && id !== null && id !== "") {
    return String(id);
  }

  return [
    "trade",
    record.order ?? "",
    record.timestamp ?? record.datetime ?? index,
    record.side ?? "",
    record.price ?? "",
    record.amount ?? "",
    record.cost ?? "",
  ].join(":");
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

function stableJson(value: unknown): string {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return String(value);
  }
}
