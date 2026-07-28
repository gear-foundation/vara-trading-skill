import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const testHome = fs.mkdtempSync(path.join(os.tmpdir(), "vara-dex-live-workflow-test-"));
process.env.HOME = testHome;

const FACTORY = "0x943b74e9655497ee984022c7ecd6c5016edacc8eaf3a372d81c95efa83dd3f21";
const PAIR = "0x038534fe3ec91c4a9b4074f14908bfeca6358da0515772a428d8c489fdd134a1";
const OWNER = `0x${"12".repeat(32)}`;
const APPROVAL = "1000000000000";

writeReadyDexState();

const { dexSwap } = await import("../src/commands/dex.ts");
type VaraWalletRunner = import("../src/dex/varaWalletAdapter.ts").VaraWalletRunner;

test("known mainnet pair uses exact auto-approval and the default 150-billion gas call", async () => {
  const calls: string[][] = [];
  const allowances = ["0", APPROVAL, "0"];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);

    if (args.includes("quote")) {
      return quote();
    }

    if (args.at(-1) === "balance") {
      return { address: OWNER, balance: "30" };
    }

    if (args.includes("timestamp")) {
      return { result: "1785240042001" };
    }

    if (args.includes("allowance")) {
      return { allowanceRaw: allowances.shift() };
    }

    if (args.includes("approve")) {
      return { messageId: "0xapprove" };
    }

    if (args.some((arg) => arg.startsWith("Pair/Swap"))) {
      return { messageId: "0xswap" };
    }

    throw new Error(`Unexpected vara-wallet call: ${args.join(" ")}`);
  };

  await dexSwap({
    network: "mainnet",
    factory: FACTORY,
    tokenIn: "WVARA",
    tokenOut: "WUSDT",
    amount: "1",
    units: "human",
    account: "dex-agent",
    slippageBps: "100",
    mode: "live",
    confirmed: true,
  }, runner);

  const approve = calls.find((args) => args.includes("approve"));
  const pairCall = calls.find((args) => args.some((arg) => arg.startsWith("Pair/Swap")));

  assert.deepEqual(approve?.slice(approve.indexOf("approve") + 1), [
    "WVARA",
    PAIR,
    APPROVAL,
    "--units",
    "raw",
  ]);
  assert.equal(pairCall?.at(pairCall.indexOf("--gas-limit") + 1), "150000000000");
  assert.equal(calls.some((args) => args.includes("dex") && args.includes("swap")), false);
  assert.equal(calls.filter((args) => args.includes("allowance")).length, 3);
  assert.equal(allowances.length, 0);
});

test("failed Pair call revokes a stale and then newly approved allowance", async () => {
  const calls: string[][] = [];
  const allowances = ["999", "0", APPROVAL, APPROVAL, "0"];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);

    if (args.includes("quote")) {
      return quote();
    }

    if (args.at(-1) === "balance") {
      return { address: OWNER, balance: "30" };
    }

    if (args.includes("timestamp")) {
      return { result: "1785240042001" };
    }

    if (args.includes("allowance")) {
      return { allowanceRaw: allowances.shift() };
    }

    if (args.includes("approve")) {
      return { messageId: "0xapprove" };
    }

    if (args.some((arg) => arg.startsWith("Pair/Swap"))) {
      throw new Error("pair rejected swap");
    }

    throw new Error(`Unexpected vara-wallet call: ${args.join(" ")}`);
  };

  await assert.rejects(() => dexSwap({
    network: "mainnet",
    factory: FACTORY,
    tokenIn: "WVARA",
    tokenOut: "WUSDT",
    amount: "1",
    units: "human",
    account: "dex-agent",
    slippageBps: "100",
    mode: "live",
    confirmed: true,
  }, runner), /pair rejected swap.*allowance was verified at zero/i);

  const approvedAmounts = calls
    .filter((args) => args.includes("approve"))
    .map((args) => args[args.indexOf("approve") + 3]);

  assert.deepEqual(approvedAmounts, ["0", APPROVAL, "0"]);
  assert.equal(allowances.length, 0);
});

test("exact-out mainnet swap approves the slippage-capped maximum input", async () => {
  const calls: string[][] = [];
  const allowances = ["0", "1010", "0"];
  const runner: VaraWalletRunner = async (args) => {
    calls.push(args);

    if (args.includes("quote")) {
      return {
        tokenInSymbol: "WVARA",
        tokenOutSymbol: "WUSDT",
        amountIn: "1000",
        amountOut: "500",
        amountInFormatted: "0.000000001",
        amountOutFormatted: "0.0005",
        direction: "token0→token1",
      };
    }

    if (args.at(-1) === "balance") {
      return { address: OWNER, balance: "30" };
    }

    if (args.includes("timestamp")) {
      return { result: "1785240042001" };
    }

    if (args.includes("allowance")) {
      return { allowanceRaw: allowances.shift() };
    }

    if (args.includes("approve")) {
      return { messageId: "0xapprove" };
    }

    if (args.some((arg) => arg.startsWith("Pair/Swap"))) {
      return { messageId: "0xswap" };
    }

    throw new Error(`Unexpected vara-wallet call: ${args.join(" ")}`);
  };

  await dexSwap({
    network: "mainnet",
    factory: FACTORY,
    tokenIn: "WVARA",
    tokenOut: "WUSDT",
    amount: "0.0005",
    units: "human",
    exactOut: true,
    account: "dex-agent",
    slippageBps: "100",
    mode: "live",
    confirmed: true,
  }, runner);

  const approve = calls.find((args) => args.includes("approve"));
  const pairCall = calls.find((args) => args.includes("Pair/SwapTokensForExactTokens"));

  assert.equal(approve?.at(approve.indexOf("approve") + 3), "1010");
  assert.deepEqual(JSON.parse(pairCall?.at(pairCall.indexOf("--args") + 1) ?? "null"), [
    "500",
    "1010",
    true,
    "1785240342001",
  ]);
  assert.equal(allowances.length, 0);
});

function quote(): Record<string, unknown> {
  return {
    tokenInSymbol: "WVARA",
    tokenOutSymbol: "WUSDT",
    amountIn: APPROVAL,
    amountOut: "410",
    amountInFormatted: "1",
    amountOutFormatted: "0.00041",
    direction: "token0→token1",
  };
}

function writeReadyDexState(): void {
  const now = new Date().toISOString();
  const configDir = path.join(testHome, ".vara-trading-agent");

  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, "onboarding.json"), `${JSON.stringify({
    step: "ready",
    status: "ready",
    mode: "wallet_dex",
    integration: "rivrdex",
    checklistConfirmed: true,
    dexSetup: {
      integration: "rivrdex",
      network: "mainnet",
      factory: FACTORY,
      account: "dex-agent",
    },
    riskLimits: {
      maxTradeSizeUsd: 25,
      allowedAssets: ["WVARA", "WUSDT"],
      allowedPairs: ["WVARA/WUSDT"],
      maxSlippagePercent: 1,
    },
    validation: { ok: true, checkedAt: now, notes: [] },
    dryRun: { ok: true, checkedAt: now, notes: [] },
    finalConfirmedAt: now,
    createdAt: now,
    updatedAt: now,
  }, null, 2)}\n`);
}
