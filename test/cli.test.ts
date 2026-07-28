import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const cliPath = path.join(process.cwd(), "dist", "cli.js");

test("routes command returns JSON without API credentials", () => {
  const output = runCli([
    "routes",
    "--side",
    "buy",
    "--quote",
    "USDT",
    "--amount",
    "20",
  ]);
  const parsed = JSON.parse(output) as {
    ok: boolean;
    routes: Array<{
      type: string;
      provider: string;
      symbol?: string;
      tokenIn?: string;
      tokenOut?: string;
      factoryAddress?: string;
      pairAddress?: string;
      nativeAssetHandling?: {
        wrappedAddress: string;
        wrapRequiredBeforeSwap: boolean;
        outputIsWrapped: boolean;
        unwrapRequiredAfterSwap: boolean;
        automaticWrappingAvailable: boolean;
      };
    }>;
  };

  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.routes.map((route) => route.type === "dex_swap"
      ? `${route.provider}:${route.tokenIn}/${route.tokenOut}`
      : `${route.provider}:${route.symbol}`),
    ["mexc:VARA/USDT", "gateio:VARA/USDT", "rivrdex:WUSDT/WVARA"],
  );
  const dexRoute = parsed.routes.find((route) => route.type === "dex_swap");
  assert.equal(
    dexRoute?.factoryAddress,
    "0x943b74e9655497ee984022c7ecd6c5016edacc8eaf3a372d81c95efa83dd3f21",
  );
  assert.equal(
    dexRoute?.pairAddress,
    "0x038534fe3ec91c4a9b4074f14908bfeca6358da0515772a428d8c489fdd134a1",
  );
  assert.deepEqual(dexRoute?.nativeAssetHandling, {
    nativeSymbol: "VARA",
    wrappedSymbol: "WVARA",
    wrappedAddress: "0x29c42c668012b1ce20720e4615229215023281ef4676fdc77bf047d7fbcb9d17",
    wrapRequiredBeforeSwap: false,
    outputIsWrapped: true,
    unwrapRequiredAfterSwap: true,
    automaticWrappingAvailable: false,
  });
});

test("RivrDEX sell route says native VARA must be wrapped first", () => {
  const output = runCli([
    "routes",
    "--side",
    "sell",
    "--quote",
    "USDT",
    "--amount",
    "20",
  ]);
  const parsed = JSON.parse(output) as {
    routes: Array<{
      type: string;
      nativeAssetHandling?: {
        wrapRequiredBeforeSwap: boolean;
        outputIsWrapped: boolean;
        unwrapRequiredAfterSwap: boolean;
        automaticWrappingAvailable: boolean;
      };
    }>;
  };
  const dexRoute = parsed.routes.find((route) => route.type === "dex_swap");

  assert.deepEqual(dexRoute?.nativeAssetHandling, {
    nativeSymbol: "VARA",
    wrappedSymbol: "WVARA",
    wrappedAddress: "0x29c42c668012b1ce20720e4615229215023281ef4676fdc77bf047d7fbcb9d17",
    wrapRequiredBeforeSwap: true,
    outputIsWrapped: false,
    unwrapRequiredAfterSwap: false,
    automaticWrappingAvailable: false,
  });
});

test("routes command supports non-VARA assets without API credentials", () => {
  const output = runCli([
    "routes",
    "--side",
    "sell",
    "--asset",
    "USDC",
    "--quote",
    "USDT",
    "--amount",
    "20",
  ]);
  const parsed = JSON.parse(output) as {
    ok: boolean;
    asset: string;
    routes: Array<{ type: string; provider: string; asset?: string; symbol?: string; tokenIn?: string; tokenOut?: string }>;
  };

  assert.equal(parsed.ok, true);
  assert.equal(parsed.asset, "USDC");
  assert.deepEqual(
    parsed.routes.map((route) => route.type === "dex_swap"
      ? `${route.provider}:${route.tokenIn}/${route.tokenOut}`
      : `${route.provider}:${route.asset}:${route.symbol}`),
    ["mexc:USDC:USDC/USDT", "gateio:USDC:USDC/USDT"],
  );
});

test("routes command includes Coinbase for supported USD quotes", () => {
  const output = runCli([
    "routes",
    "--side",
    "buy",
    "--asset",
    "VARA",
    "--quote",
    "USD",
    "--amount",
    "20",
  ], {
    VARA_AGENT_ALLOWED_EXCHANGES: "mexc,gateio,coinbase",
    VARA_AGENT_ALLOWED_QUOTES: "USDT,USD,USDC,EUR",
  });
  const parsed = JSON.parse(output) as {
    ok: boolean;
    routes: Array<{ type: string; provider: string; asset?: string; symbol?: string; tokenIn?: string; tokenOut?: string }>;
  };

  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.routes.map((route) => route.type === "dex_swap"
      ? `${route.provider}:${route.tokenIn}/${route.tokenOut}`
      : `${route.provider}:${route.asset}:${route.symbol}`),
    ["coinbase:VARA:VARA/USD"],
  );
});

test("onboarding command prints installed CLI commands", () => {
  const output = runCli(["onboarding"]);

  assert.match(output, /vara-agent onboarding understand/);
  assert.doesNotMatch(output, /npm run dev --/);
});

function runCli(args: string[], env: Record<string, string> = {}): string {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "vara-cli-test-"));

  return execFileSync(process.execPath, [cliPath, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      HOME: home,
      VARA_AGENT_ALLOWED_EXCHANGES: "mexc,gateio",
      VARA_AGENT_ALLOWED_QUOTES: "USDT",
      VARA_AGENT_DRY_RUN: "true",
      VARA_DEX_NETWORK: "mainnet",
      VARA_DEX_FACTORY: "",
      ...env,
    },
  });
}
