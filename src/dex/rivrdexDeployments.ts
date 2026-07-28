import type { DexNetwork } from "../types.js";

export const RIVRDEX_MAINNET_FACTORY =
  "0x943b74e9655497ee984022c7ecd6c5016edacc8eaf3a372d81c95efa83dd3f21";

export const RIVRDEX_MAINNET_VARA_USDT_PAIR =
  "0x038534fe3ec91c4a9b4074f14908bfeca6358da0515772a428d8c489fdd134a1";

export const RIVRDEX_MAINNET_WVARA =
  "0x29c42c668012b1ce20720e4615229215023281ef4676fdc77bf047d7fbcb9d17";

export const RIVRDEX_MAINNET_WUSDT =
  "0x4255ff4a87a4c13dc39f74ace8c4948bbef2f75fb639d66639a1cfcc99e6243e";

// Vara mainnet runtime spec 11000: valuePerGas=100, so the reviewed
// The reviewed 150_000_000_000 Pair limit can reserve up to 15 VARA while executing.
export const RIVRDEX_MAINNET_SWAP_GAS_LIMIT = "150000000000";
export const RIVRDEX_MAINNET_VALUE_PER_GAS_RAW = "100";
export const RIVRDEX_MAINNET_SWAP_GAS_RESERVE_VARA = "15";
export const RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA = "17";
export const RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA = "18";

export const RIVRDEX_MAINNET_WVARA_MINT_CALL = "VftNativeExchange/Mint";
export const RIVRDEX_MAINNET_WVARA_BURN_ALL_CALL =
  "VftNativeExchange/BurnAll";

export type RivrDexPairDeployment = {
  tokens: readonly [string, string];
  address: string;
};

export type RivrDexDeployment = {
  network: DexNetwork;
  factory: string;
  pairs: readonly RivrDexPairDeployment[];
  wrappedNative: {
    nativeSymbol: "VARA";
    symbol: "WVARA";
    address: string;
    mintCall: string;
    burnAllCall: string;
    automaticWrappingAvailable: boolean;
  };
};

const MAINNET_DEPLOYMENT: RivrDexDeployment = {
  network: "mainnet",
  factory: RIVRDEX_MAINNET_FACTORY,
  wrappedNative: {
    nativeSymbol: "VARA",
    symbol: "WVARA",
    address: RIVRDEX_MAINNET_WVARA,
    mintCall: RIVRDEX_MAINNET_WVARA_MINT_CALL,
    burnAllCall: RIVRDEX_MAINNET_WVARA_BURN_ALL_CALL,
    // Wrapping is a separate explicit command, not an automatic swap pre-step.
    automaticWrappingAvailable: false,
  },
  pairs: [
    {
      // RivrDEX calls this VARA/USDT; vara-wallet uses tokenized aliases.
      tokens: ["WVARA", "WUSDT"],
      address: RIVRDEX_MAINNET_VARA_USDT_PAIR,
    },
  ],
};

export function getKnownRivrDexDeployment(
  network: string,
): RivrDexDeployment | undefined {
  return network === "mainnet" ? MAINNET_DEPLOYMENT : undefined;
}

export function getKnownRivrDexFactory(network: string): string | undefined {
  return getKnownRivrDexDeployment(network)?.factory;
}

export function getKnownRivrDexWrappedNative(
  network: string,
): RivrDexDeployment["wrappedNative"] | undefined {
  return getKnownRivrDexDeployment(network)?.wrappedNative;
}

export function getKnownRivrDexPairs(
  network: string,
  factory: string,
): readonly RivrDexPairDeployment[] {
  const deployment = getKnownRivrDexDeployment(network);

  if (!deployment || deployment.factory !== factory.toLowerCase()) {
    return [];
  }

  return deployment.pairs;
}

export function getKnownRivrDexPair(
  network: string,
  factory: string,
  tokenA: string,
  tokenB: string,
): RivrDexPairDeployment | undefined {
  const pairKey = canonicalPairKey(tokenA, tokenB);

  return getKnownRivrDexPairs(network, factory).find(
    (pair) => canonicalPairKey(pair.tokens[0], pair.tokens[1]) === pairKey,
  );
}

function canonicalPairKey(tokenA: string, tokenB: string): string {
  return [canonicalToken(tokenA), canonicalToken(tokenB)].sort().join("/");
}

function canonicalToken(token: string): string {
  const normalized = token.trim().toLowerCase();

  if (normalized === RIVRDEX_MAINNET_WVARA) {
    return "WVARA";
  }

  if (normalized === RIVRDEX_MAINNET_WUSDT) {
    return "WUSDT";
  }

  return token.trim().toUpperCase();
}
