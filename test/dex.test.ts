import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  VaraWalletDexAdapter,
  VaraWalletNativeWrapAdapter,
  type VaraWalletRunner,
} from "../src/dex/varaWalletAdapter.ts";
import {
  dexSwap,
  dexUnwrap,
  dexWrap,
  resolveEstimatedValueUsd,
} from "../src/commands/dex.ts";
import { getDexFactory } from "../src/config.ts";
import {
  getKnownRivrDexPair,
  RIVRDEX_MAINNET_FACTORY,
  RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA,
  RIVRDEX_MAINNET_SWAP_GAS_LIMIT,
  RIVRDEX_MAINNET_SWAP_GAS_RESERVE_VARA,
  RIVRDEX_MAINNET_VALUE_PER_GAS_RAW,
  RIVRDEX_MAINNET_VARA_USDT_PAIR,
  RIVRDEX_MAINNET_WVARA,
  RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA,
  RIVRDEX_MAINNET_WUSDT,
} from "../src/dex/rivrdexDeployments.ts";

const FACTORY = `0x${"ab".repeat(32)}`;
const PAIR = RIVRDEX_MAINNET_VARA_USDT_PAIR;
const BUNDLED_WVARA_IDL = path.join(
  process.cwd(),
  "skill-pack",
  "assets",
  "vft_vara.idl",
);

test("known RivrDEX mainnet deployment resolves the VARA/USDT pair in either direction", () => {
  const idl = fs.readFileSync(BUNDLED_WVARA_IDL, "utf8");
  assert.match(idl, /service VftNativeExchange \{[\s\S]*Mint : \(\) -> null;/);
  assert.match(idl, /service VftNativeExchange \{[\s\S]*BurnAll : \(\) -> bool;/);
  assert.equal(
    RIVRDEX_MAINNET_WVARA,
    "0x29c42c668012b1ce20720e4615229215023281ef4676fdc77bf047d7fbcb9d17",
  );
  assert.equal(
    RIVRDEX_MAINNET_WUSDT,
    "0x4255ff4a87a4c13dc39f74ace8c4948bbef2f75fb639d66639a1cfcc99e6243e",
  );
  assert.equal(RIVRDEX_MAINNET_SWAP_GAS_LIMIT, "150000000000");
  assert.equal(RIVRDEX_MAINNET_VALUE_PER_GAS_RAW, "100");
  assert.equal(RIVRDEX_MAINNET_SWAP_GAS_RESERVE_VARA, "15");
  assert.equal(RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA, "17");
  assert.equal(RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA, "18");
  assert.equal(
    getKnownRivrDexPair(
      "mainnet",
      RIVRDEX_MAINNET_FACTORY,
      "WVARA",
      "WUSDT",
    )?.address,
    RIVRDEX_MAINNET_VARA_USDT_PAIR,
  );
  assert.equal(
    getKnownRivrDexPair(
      "mainnet",
      RIVRDEX_MAINNET_FACTORY,
      "WUSDT",
      "WVARA",
    )?.address,
    RIVRDEX_MAINNET_VARA_USDT_PAIR,
  );
  assert.equal(
    getKnownRivrDexPair(
      "mainnet",
      RIVRDEX_MAINNET_FACTORY,
      RIVRDEX_MAINNET_WVARA,
      RIVRDEX_MAINNET_WUSDT,
    )?.address,
    RIVRDEX_MAINNET_VARA_USDT_PAIR,
  );
  assert.equal(
    getKnownRivrDexPair(
      "mainnet",
      RIVRDEX_MAINNET_FACTORY,
      "WUSDC",
      "WUSDT",
    ),
    undefined,
  );
});

test("factory config defaults only to the known mainnet deployment", () => {
  const previousNetwork = process.env.VARA_DEX_NETWORK;
  const previousFactory = process.env.VARA_DEX_FACTORY;

  try {
    process.env.VARA_DEX_NETWORK = "mainnet";
    delete process.env.VARA_DEX_FACTORY;

    assert.equal(getDexFactory("mainnet"), RIVRDEX_MAINNET_FACTORY);
    assert.equal(getDexFactory("testnet"), undefined);
    assert.equal(getDexFactory("local"), undefined);
  } finally {
    restoreEnv("VARA_DEX_NETWORK", previousNetwork);
    restoreEnv("VARA_DEX_FACTORY", previousFactory);
  }
});

test("RivrDEX adapter builds a read-only human-unit quote command", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { amountOut: "9.9" };
  };
  const adapter = new VaraWalletDexAdapter({
    network: "testnet",
    factory: FACTORY,
    runner,
  });

  const result = await adapter.quote({
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    amount: "10",
    units: "human",
  });

  assert.deepEqual(result, { amountOut: "9.9" });
  assert.deepEqual(calls, [[
    "--network",
    "testnet",
    "dex",
    "quote",
    "WUSDT",
    "WVARA",
    "10",
    "--factory",
    FACTORY,
    "--units",
    "human",
  ]]);
});

test("RivrDEX adapter passes account and execution protections to live swap", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { messageId: "0x1234" };
  };
  const adapter = new VaraWalletDexAdapter({
    network: "mainnet",
    factory: FACTORY,
    runner,
  });

  await adapter.swap({
    account: "dex-agent",
    tokenIn: "WVARA",
    tokenOut: "WUSDT",
    amount: "100",
    units: "human",
    exactOut: true,
    slippageBps: 75,
    deadlineSeconds: 180,
    skipApprove: true,
    voucher: "0xvoucher",
  });

  assert.deepEqual(calls[0], [
    "--network",
    "mainnet",
    "--account",
    "dex-agent",
    "dex",
    "swap",
    "WVARA",
    "WUSDT",
    "100",
    "--factory",
    FACTORY,
    "--units",
    "human",
    "--slippage",
    "75",
    "--deadline",
    "180",
    "--exact-out",
    "--skip-approve",
    "--voucher",
    "0xvoucher",
  ]);
});

test("RivrDEX adapter reads native and token balances for live preflight", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { balance: "20" };
  };
  const adapter = new VaraWalletDexAdapter({
    network: "mainnet",
    factory: FACTORY,
    runner,
  });

  await adapter.nativeBalance("dex-agent");
  await adapter.tokenBalance("dex-agent", "WVARA");

  assert.deepEqual(calls, [
    ["--network", "mainnet", "--account", "dex-agent", "balance"],
    ["--network", "mainnet", "--account", "dex-agent", "vft", "balance", "WVARA"],
  ]);
});

test("RivrDEX adapter reads and updates the exact pair allowance", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return args.includes("allowance")
      ? { allowanceRaw: "1000000000000" }
      : { messageId: "0xapprove" };
  };
  const adapter = new VaraWalletDexAdapter({
    network: "mainnet",
    factory: RIVRDEX_MAINNET_FACTORY,
    runner,
  });
  const owner = `0x${"12".repeat(32)}`;

  await adapter.allowance("WVARA", owner, PAIR);
  await adapter.approve({
    account: "dex-agent",
    token: "WVARA",
    spender: PAIR,
    amount: "1000000000000",
    units: "raw",
    voucher: "0xvoucher",
  });

  assert.deepEqual(calls, [
    ["--network", "mainnet", "vft", "allowance", "WVARA", owner, PAIR],
    [
      "--network",
      "mainnet",
      "--account",
      "dex-agent",
      "vft",
      "approve",
      "WVARA",
      PAIR,
      "1000000000000",
      "--units",
      "raw",
      "--voucher",
      "0xvoucher",
    ],
  ]);
});

test("RivrDEX adapter can call the pair with an explicit gas limit", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { messageId: "0x1234" };
  };
  const adapter = new VaraWalletDexAdapter({
    network: "mainnet",
    factory: FACTORY,
    runner,
  });

  await adapter.swapWithGas({
    account: "dex-agent",
    pairAddress: PAIR,
    method: "SwapExactTokensForTokens",
    args: ["15000000000000", "6097", true, "1785240342001"],
    idlPath: "/tmp/rivrdex-pair.idl",
    gasLimit: "150000000000",
  });

  assert.deepEqual(calls[0], [
    "--network",
    "mainnet",
    "--account",
    "dex-agent",
    "call",
    PAIR,
    "Pair/SwapExactTokensForTokens",
    "--args",
    '["15000000000000","6097",true,"1785240342001"]',
    "--idl",
    "/tmp/rivrdex-pair.idl",
    "--gas-limit",
    "150000000000",
  ]);
});

test("WVARA adapter encodes VftNativeExchange/Mint with attached native value", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { willSubmit: false };
  };
  const adapter = new VaraWalletNativeWrapAdapter({
    network: "mainnet",
    program: RIVRDEX_MAINNET_WVARA,
    mintCall: "VftNativeExchange/Mint",
    burnAllCall: "VftNativeExchange/BurnAll",
    idlPath: "/tmp/wvara.idl",
    runner,
  });

  await adapter.previewMint({ amount: "12.5", units: "human" });
  await adapter.mint({ account: "dex-agent", amount: "12.5", units: "human" });

  assert.deepEqual(calls[0], [
    "--network",
    "mainnet",
    "call",
    RIVRDEX_MAINNET_WVARA,
    "VftNativeExchange/Mint",
    "--args",
    "[]",
    "--value",
    "12.5",
    "--units",
    "human",
    "--idl",
    "/tmp/wvara.idl",
    "--dry-run",
  ]);
  assert.deepEqual(calls[1], [
    "--network",
    "mainnet",
    "--account",
    "dex-agent",
    "call",
    RIVRDEX_MAINNET_WVARA,
    "VftNativeExchange/Mint",
    "--args",
    "[]",
    "--value",
    "12.5",
    "--units",
    "human",
    "--idl",
    "/tmp/wvara.idl",
  ]);
});

test("WVARA BurnAll uses automatic gas by default and keeps explicit gas as a fallback", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { result: true };
  };
  const adapter = new VaraWalletNativeWrapAdapter({
    network: "mainnet",
    program: RIVRDEX_MAINNET_WVARA,
    mintCall: "VftNativeExchange/Mint",
    burnAllCall: "VftNativeExchange/BurnAll",
    idlPath: "/tmp/wvara.idl",
    runner,
  });

  await adapter.previewBurnAll();
  await adapter.burnAll({ account: "dex-agent" });
  await adapter.burnAll({ account: "dex-agent", gasLimit: "150000000000" });

  assert.deepEqual(calls[0], [
    "--network",
    "mainnet",
    "call",
    RIVRDEX_MAINNET_WVARA,
    "VftNativeExchange/BurnAll",
    "--args",
    "[]",
    "--idl",
    "/tmp/wvara.idl",
    "--dry-run",
  ]);
  assert.equal(calls[1].includes("--account"), true);
  assert.equal(calls[1].includes("--gas-limit"), false);
  assert.deepEqual(calls[2].slice(-2), ["--gas-limit", "150000000000"]);
});

test("dex-wrap dry-run never selects an account or submits a live call", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { willSubmit: false };
  };

  await dexWrap({
    network: "mainnet",
    amount: "5",
    units: "human",
    mode: "dry-run",
    confirmed: false,
  }, runner);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].includes("VftNativeExchange/Mint"), true);
  assert.equal(calls[0].includes("--value"), true);
  assert.equal(calls[0].includes("--dry-run"), true);
  assert.equal(calls[0].includes("--account"), false);
  const idlIndex = calls[0].indexOf("--idl");
  assert.equal(calls[0][idlIndex + 1], BUNDLED_WVARA_IDL);
});

test("dex-unwrap dry-run encodes BurnAll without selecting an account or gas limit", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { willSubmit: false };
  };

  await dexUnwrap({
    network: "mainnet",
    mode: "dry-run",
    confirmed: false,
  }, runner);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].includes("VftNativeExchange/BurnAll"), true);
  assert.equal(calls[0].includes("--dry-run"), true);
  assert.equal(calls[0].includes("--account"), false);
  assert.equal(calls[0].includes("--gas-limit"), false);
});

test("DEX dry-run fetches a quote and never calls vara-wallet dex swap", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);
    return { amountOut: "123" };
  };

  await dexSwap({
    network: "testnet",
    factory: FACTORY,
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    amount: "10",
    units: "human",
    mode: "dry-run",
    confirmed: false,
  }, runner);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].includes("quote"), true);
  assert.equal(calls[0].includes("swap"), false);
  assert.equal(calls[0].includes("--account"), false);
});

test("USD estimate is derived from the fresh WVARA/WUSDT quote", () => {
  assert.deepEqual(resolveEstimatedValueUsd("WVARA", "WUSDT", {
    tokenInSymbol: "WVARA",
    tokenOutSymbol: "WUSDT",
    amountInFormatted: "10",
    amountOutFormatted: "0.00411",
  }), {
    value: "0.00411",
    source: "fresh_quote",
  });

  assert.deepEqual(resolveEstimatedValueUsd("WUSDT", "WVARA", {
    tokenInSymbol: "WUSDT",
    tokenOutSymbol: "WVARA",
    amountInFormatted: "12.5",
    amountOutFormatted: "30000",
  }, "20"), {
    value: "20",
    source: "higher_explicit",
  });
});

test("USD estimate requires an explicit value only when the quote has no USD-like side", () => {
  assert.deepEqual(resolveEstimatedValueUsd("WVARA", "WETH", {
    tokenInSymbol: "WVARA",
    tokenOutSymbol: "WETH",
    amountInFormatted: "10",
    amountOutFormatted: "0.001",
  }, "3.25"), {
    value: "3.25",
    source: "explicit",
  });

  assert.throws(() => resolveEstimatedValueUsd("WVARA", "WETH", {
    tokenInSymbol: "WVARA",
    tokenOutSymbol: "WETH",
    amountInFormatted: "10",
    amountOutFormatted: "0.001",
  }), /requires --estimated-value-usd/);
});

test("live wrap rejects a balance below amount plus the 18 VARA workflow reserve", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);

    if (args.includes("quote")) {
      return {
        tokenInSymbol: "WVARA",
        tokenOutSymbol: "WUSDT",
        amountInFormatted: "10",
        amountOutFormatted: "0.00411",
      };
    }

    if (args.at(-1) === "balance") {
      return { balance: "27.999" };
    }

    throw new Error("state-changing call must not be reached");
  };

  await assert.rejects(() => dexWrap({
    network: "mainnet",
    amount: "10",
    units: "human",
    account: "dex-agent",
    mode: "live",
    confirmed: true,
  }, runner), /at least 28 required/);
  assert.equal(calls.some((args) => args.includes("VftNativeExchange\/Mint")), false);
});

test("live swap rejects less than 17 native VARA before approval or submission", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);

    if (args.includes("quote")) {
      return {
        tokenInSymbol: "WVARA",
        tokenOutSymbol: "WUSDT",
        amountInFormatted: "1",
        amountOutFormatted: "0.000411",
      };
    }

    if (args.at(-1) === "balance") {
      return { balance: "16.999" };
    }

    throw new Error("state-changing call must not be reached");
  };

  await assert.rejects(() => dexSwap({
    network: "mainnet",
    tokenIn: "WVARA",
    tokenOut: "WUSDT",
    amount: "1",
    units: "human",
    account: "dex-agent",
    mode: "live",
    confirmed: true,
  }, runner), /at least 17 required/);
  assert.equal(calls.some((args) => args.includes("swap")), false);
});

test("explicit Pair gas above 150 billion scales the native balance requirement", async () => {
  const runner: VaraWalletRunner = async (args) => {
    if (args.includes("quote")) {
      return {
        tokenInSymbol: "WVARA",
        tokenOutSymbol: "WUSDT",
        amountInFormatted: "1",
        amountOutFormatted: "0.000411",
      };
    }

    if (args.at(-1) === "balance") {
      return { balance: "31.999" };
    }

    throw new Error("state-changing call must not be reached");
  };

  await assert.rejects(() => dexSwap({
    network: "mainnet",
    tokenIn: "WVARA",
    tokenOut: "WUSDT",
    amount: "1",
    units: "human",
    account: "dex-agent",
    gasLimit: "300000000000",
    skipApprove: true,
    mode: "live",
    confirmed: true,
  }, runner), /at least 32 required/);
});

test("DEX commands reject bare VARA and require the network-specific VFT alias", async () => {
  const runner: VaraWalletRunner = async () => {
    throw new Error("runner must not be called");
  };

  await assert.rejects(() => dexSwap({
    network: "mainnet",
    factory: FACTORY,
    tokenIn: "WUSDT",
    tokenOut: "VARA",
    amount: "10",
    mode: "dry-run",
    confirmed: false,
  }, runner), /Native VARA cannot be passed directly.*dex-wrap.*WVARA.*0x29c42c/s);
});

test("DEX setup validation checks vara-wallet version, account, and factory", async () => {
  const calls: string[][] = [];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);

    if (args[0] === "--version") {
      return "0.20.6";
    }

    if (args[0] === "wallet") {
      return [{ name: "dex-agent", encrypted: true }];
    }

    return { pairs: [] };
  };
  const adapter = new VaraWalletDexAdapter({
    network: "testnet",
    factory: FACTORY,
    runner,
  });

  const result = await adapter.validateSetup("dex-agent");

  assert.equal(result.version, "0.20.6");
  assert.deepEqual(calls.map((args) => args.slice(0, 2)), [
    ["--version"],
    ["wallet", "list"],
    ["--network", "testnet"],
  ]);
});

function restoreEnv(name: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[name];
    return;
  }

  process.env[name] = value;
}
