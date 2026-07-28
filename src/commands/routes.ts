import {
  getAllowedExchanges,
  getAllowedQuotes,
  getDexFactory,
  getDexNetwork,
} from "../config.js";
import {
  getKnownRivrDexPair,
  getKnownRivrDexWrappedNative,
} from "../dex/rivrdexDeployments.js";
import { printOk } from "../json.js";
import type { DexNetwork, TradeSide, TradingRoute } from "../types.js";

export function routes(
  side: TradeSide,
  quote: string,
  amount: string,
  asset = "VARA",
): void {
  const allowedExchanges = getAllowedExchanges().map((exchange) => exchange.toLowerCase());
  const allowedQuotes = getAllowedQuotes().map((allowedQuote) => allowedQuote.toUpperCase());
  const base = normalizeAsset(asset);
  const q = quote.toUpperCase();

  if (base === q) {
    throw new Error(`Asset and quote must differ. Received ${base}/${q}`);
  }

  if (allowedQuotes.length > 0 && !allowedQuotes.includes(q)) {
    throw new Error(`Quote ${q} is not allowed. Allowed quotes: ${allowedQuotes.join(", ")}`);
  }

  const result: TradingRoute[] = [];

  if (allowedExchanges.includes("mexc") && q === "USDT") {
    result.push({
      type: "cex_trading",
      provider: "mexc",
      asset: base,
      symbol: `${base}/${q}`,
      side,
      quote: q,
      requiresApiKey: true,
      notes: ["Run check-market before execution to confirm the pair exists and is active"],
    });
  }

  if (allowedExchanges.includes("gateio") && q === "USDT") {
    result.push({
      type: "cex_trading",
      provider: "gateio",
      asset: base,
      symbol: `${base}/${q}`,
      side,
      quote: q,
      requiresApiKey: true,
      notes: ["Run check-market before execution to confirm the pair exists and is active"],
    });
  }

  if (allowedExchanges.includes("coinbase") && ["USD", "USDC", "EUR"].includes(q)) {
    result.push({
      type: "cex_trading",
      provider: "coinbase",
      asset: base,
      symbol: `${base}/${q}`,
      side,
      quote: q,
      requiresApiKey: true,
      notes: ["Market existence must be checked with loadMarkets before execution"],
    });
  }

  if (allowedExchanges.includes("cryptocom") && ["USD", "USDT"].includes(q)) {
    result.push({
      type: "cex_trading",
      provider: "cryptocom",
      asset: base,
      symbol: `${base}/${q}`,
      side,
      quote: q,
      requiresApiKey: true,
      notes: ["Market existence must be checked with loadMarkets before execution"],
    });
  }

  if (allowedExchanges.includes("exolix")) {
    result.push({
      type: "instant_swap",
      provider: "exolix",
      fromAsset: q,
      toAsset: base,
      requiresWalletAddress: true,
      requiresDeposit: true,
      notes: ["Not implemented in the first release"],
    });
  }

  if (allowedExchanges.includes("banxa") && ["USD", "EUR", "GBP"].includes(q)) {
    result.push({
      type: "fiat_onramp",
      provider: "banxa",
      fiat: q,
      crypto: base,
      requiresWalletAddress: true,
      returnsCheckoutUrl: true,
      notes: ["Not implemented in the first release"],
    });
  }

  const dexNetwork = normalizeDexNetwork(getDexNetwork());
  const dexFactory = getDexFactory(dexNetwork);
  const dexAsset = toDexToken(base, dexNetwork);
  const dexQuote = toDexToken(q, dexNetwork);
  const wrappedNative = getKnownRivrDexWrappedNative(dexNetwork);
  const dexPair = dexAsset && dexQuote && dexFactory
    ? getKnownRivrDexPair(dexNetwork, dexFactory, dexAsset, dexQuote)
    : undefined;
  if (dexAsset && dexQuote && dexFactory && dexPair && wrappedNative) {
    result.push({
      type: "dex_swap",
      provider: "rivrdex",
      network: dexNetwork,
      tokenIn: side === "buy" ? dexQuote : dexAsset,
      tokenOut: side === "buy" ? dexAsset : dexQuote,
      requiresWallet: true,
      factoryConfigured: true,
      factoryAddress: dexFactory,
      pairAddress: dexPair.address,
      nativeAssetHandling: {
        nativeSymbol: wrappedNative.nativeSymbol,
        wrappedSymbol: wrappedNative.symbol,
        wrappedAddress: wrappedNative.address,
        wrapRequiredBeforeSwap: side === "sell" && base === "VARA",
        outputIsWrapped: side === "buy" && base === "VARA",
        unwrapRequiredAfterSwap: side === "buy" && base === "VARA",
        automaticWrappingAvailable: wrappedNative.automaticWrappingAvailable,
      },
      notes: [
        "Known mainnet VARA/USDT pool; vara-wallet uses the WVARA/WUSDT token aliases",
        side === "sell"
          ? "Workflow: wrap native VARA into WVARA, approve the exact bound, call the verified Pair with 150-billion gas, clear allowance, then unwrap any unused WVARA"
          : "Workflow: approve the exact bound, call the verified Pair with 150-billion gas, clear allowance, then unwrap the full WVARA balance into native VARA",
        "The wrapper, approval, swap, allowance cleanup, and unwrap stages are separate on-chain transactions",
        "One explicit confirmation may cover the disclosed chain while its account, amount bound, quote, and slippage remain unchanged",
        "Mainnet requires at least 17 native VARA before swap; a native-input workflow starts with the input amount plus an 18 VARA reserve",
        "The USD risk value is derived from the WUSDT side of a fresh quote",
        "Run dex-pool and dex-quote before execution to confirm current reserves and inspect price impact",
        "Live swaps require wallet_dex onboarding and explicit confirmation",
      ],
    });
  }

  printOk({
    asset: base,
    side,
    quote: q,
    amount,
    routes: result,
  });
}

function toDexToken(asset: string, network: DexNetwork): string | undefined {
  if (asset === "VARA") {
    return network === "testnet" ? "WTVARA" : "WVARA";
  }

  return {
    USDT: "WUSDT",
    USDC: "WUSDC",
    ETH: "WETH",
    BTC: "WBTC",
  }[asset];
}

function normalizeDexNetwork(value: string): DexNetwork {
  if (value === "mainnet" || value === "testnet" || value === "local") {
    return value;
  }

  return "mainnet";
}

function normalizeAsset(asset: string): string {
  const normalized = asset.trim().toUpperCase();

  if (!normalized) {
    throw new Error("Asset is required");
  }

  return normalized;
}
