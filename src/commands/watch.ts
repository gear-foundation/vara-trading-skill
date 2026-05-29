import { createExchange } from "../exchanges/exchangeFactory.js";
import { CcxtAdapter, type NormalizedOrder } from "../exchanges/ccxtAdapter.js";
import { printJsonLine } from "../json.js";
import {
  diffOrderSnapshots,
  filterOrdersById,
  getWatchStopDecision,
  orderIdentity,
  parseIntervalMs,
} from "../watchOrders.js";
import type { CexProvider } from "../types.js";
import { positiveInteger, resolveSymbols } from "./orderUtils.js";

export type WatchOrdersOptions = {
  provider: CexProvider;
  orders: boolean;
  symbols?: string;
  interval?: string;
  limit?: string;
  orderId?: string;
  once?: boolean;
  maxIterations?: string;
  stopOnTerminal?: boolean;
  keepRunning?: boolean;
};

export async function watchOrders(options: WatchOrdersOptions): Promise<void> {
  if (!options.orders) {
    throw new Error("Only --orders is supported by watch in this release");
  }

  const symbols = resolveSymbols(options.symbols);
  const intervalMs = parseIntervalMs(options.interval ?? "5m");
  const limit = positiveInteger(options.limit ?? "50", "limit");
  const trackedOrderId = options.orderId?.trim();
  const stopOnTerminal = options.keepRunning
    ? false
    : trackedOrderId
      ? true
      : options.stopOnTerminal === true;
  const maxIterations = options.once
    ? 1
    : options.maxIterations
      ? positiveInteger(options.maxIterations, "max-iterations")
      : Number.POSITIVE_INFINITY;

  const exchange = createExchange(options.provider);
  const adapter = new CcxtAdapter(exchange, options.provider);
  let previous: NormalizedOrder[] | undefined;

  for (let iteration = 1; iteration <= maxIterations; iteration += 1) {
    const checkedAt = new Date().toISOString();
    const snapshot = await fetchOrderSnapshot(adapter, symbols, limit);
    const visibleSnapshot = trackedOrderId
      ? filterOrdersById(snapshot, trackedOrderId)
      : snapshot;
    let events = [] as ReturnType<typeof diffOrderSnapshots>;

    if (!previous) {
      printJsonLine({
        ok: true,
        action: "watch_orders",
        event_type: "snapshot",
        provider: options.provider,
        symbols,
        interval_ms: intervalMs,
        limit,
        order_id: trackedOrderId ?? null,
        stop_on_terminal: stopOnTerminal,
        iteration,
        checked_at: checkedAt,
        count: visibleSnapshot.length,
        total_count: snapshot.length,
        orders: visibleSnapshot,
      });
    } else {
      events = diffOrderSnapshots(previous, visibleSnapshot);

      if (events.length === 0) {
        printJsonLine({
          ok: true,
          action: "watch_orders",
          event_type: "heartbeat",
          provider: options.provider,
          symbols,
          interval_ms: intervalMs,
          limit,
          order_id: trackedOrderId ?? null,
          stop_on_terminal: stopOnTerminal,
          iteration,
          checked_at: checkedAt,
          count: visibleSnapshot.length,
          total_count: snapshot.length,
          events: [],
        });
      } else {
        for (const event of events) {
          printJsonLine({
            ok: true,
            action: "watch_orders",
            event_type: event.type,
            provider: options.provider,
            symbols,
            interval_ms: intervalMs,
            limit,
            order_id: trackedOrderId ?? null,
            stop_on_terminal: stopOnTerminal,
            iteration,
            checked_at: checkedAt,
            event,
          });
        }
      }
    }

    const stopDecision = getWatchStopDecision({
      snapshot: visibleSnapshot,
      events,
      orderId: trackedOrderId,
      stopOnTerminal,
    });

    if (stopDecision.stop) {
      printJsonLine({
        ok: true,
        action: "watch_orders",
        event_type: "watch_stopped",
        provider: options.provider,
        symbols,
        interval_ms: intervalMs,
        limit,
        order_id: trackedOrderId ?? stopDecision.order.id,
        stop_on_terminal: stopOnTerminal,
        iteration,
        checked_at: checkedAt,
        reason: stopDecision.reason,
        order: stopDecision.order,
      });
      break;
    }

    previous = visibleSnapshot;

    if (iteration >= maxIterations) {
      break;
    }

    await sleep(intervalMs);
  }
}

async function fetchOrderSnapshot(
  adapter: CcxtAdapter,
  symbols: string[],
  limit: number,
): Promise<NormalizedOrder[]> {
  const orders: NormalizedOrder[] = [];

  for (const symbol of symbols) {
    const [historyOrders, openOrders] = await Promise.all([
      adapter.orders(symbol, limit),
      adapter.openOrders(symbol, limit).catch(() => [] as NormalizedOrder[]),
    ]);

    orders.push(...mergeOrders(openOrders, historyOrders));
  }

  return orders;
}

function mergeOrders(...groups: NormalizedOrder[][]): NormalizedOrder[] {
  const merged = new Map<string, NormalizedOrder>();

  for (const group of groups) {
    group.forEach((order, index) => {
      merged.set(orderIdentity(order, index), order);
    });
  }

  return [...merged.values()];
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
