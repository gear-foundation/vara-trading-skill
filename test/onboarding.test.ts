import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const testHome = fs.mkdtempSync(path.join(os.tmpdir(), "vara-onboarding-test-"));
process.env.HOME = testHome;
delete process.env.MEXC_API_KEY;
delete process.env.MEXC_API_SECRET;
delete process.env.GATEIO_API_KEY;
delete process.env.GATEIO_API_SECRET;
delete process.env.COINBASE_API_KEY;
delete process.env.COINBASE_API_SECRET;

const onboarding = await import("../src/onboarding.ts");

test("chooseIntegration both stores both active CEX integrations", async () => {
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();

  const state = await onboarding.chooseIntegration("both");

  assert.equal(state.integration, "mexc,gateio");
  assert.deepEqual(state.integrations, ["mexc", "gateio"]);
  assert.deepEqual(onboarding.getSelectedCexIntegrations(state), ["mexc", "gateio"]);
});

test("chooseIntegration all stores all active CEX integrations", async () => {
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();

  const state = await onboarding.chooseIntegration("all");

  assert.equal(state.integration, "mexc,gateio,coinbase");
  assert.deepEqual(state.integrations, ["mexc", "gateio", "coinbase"]);
  assert.deepEqual(onboarding.getSelectedCexIntegrations(state), ["mexc", "gateio", "coinbase"]);
});

test("chooseIntegration accepts custom CEX integration combinations", async () => {
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();

  const state = await onboarding.chooseIntegration("mexc,coinbase");

  assert.equal(state.integration, "mexc,coinbase");
  assert.deepEqual(state.integrations, ["mexc", "coinbase"]);
  assert.deepEqual(onboarding.getSelectedCexIntegrations(state), ["mexc", "coinbase"]);
});

test("choose mode screen includes both CEX and DEX", async () => {
  await onboarding.resetOnboarding();
  const state = await onboarding.acceptRiskWarning();
  const output = onboarding.renderCurrentOnboardingStep(state);

  assert.match(output, /choose-mode --mode cex_exchange/);
  assert.match(output, /choose-mode --mode wallet_dex/);
});

test("choose exchange screen explains custom selection format", async () => {
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();
  const state = await onboarding.chooseTradingMode("cex_exchange");
  const output = onboarding.renderCurrentOnboardingStep(state);

  assert.match(output, /Custom selection - enter exchange IDs separated by commas/);
  assert.match(output, /mexc,coinbase/);
  assert.match(output, /gateio,coinbase/);
});

test("both exchange instructions include exchange-specific setup and credential fields", async () => {
  const state = await onboarding.chooseIntegration("both");
  const output = onboarding.renderCurrentOnboardingStep(state);

  assert.match(output, /To connect your MEXC account/);
  assert.match(output, /MEXC_API_KEY=<paste API Key \/ Access Key here>/);
  assert.match(output, /To connect your Gate\.io account/);
  assert.match(output, /GATEIO_API_KEY=<paste Gate\.io API Key here>/);
  assert.doesNotMatch(output, /npm run dev --/);
});

test("Coinbase instructions include Coinbase-specific setup and credential fields", async () => {
  const state = await onboarding.chooseIntegration("coinbase");
  const output = onboarding.renderCurrentOnboardingStep(state);

  assert.match(output, /To connect your Coinbase account/);
  assert.match(output, /Coinbase Developer Platform \/ Advanced Trade API key management/);
  assert.match(output, /COINBASE_API_KEY=<paste Coinbase API Key name here>/);
  assert.match(output, /COINBASE_API_SECRET=<paste Coinbase API Secret here>/);
  assert.match(output, /Transfer permission is disabled for this trading key/);
  assert.doesNotMatch(output, /npm run dev --/);
});

test("validation fails before exchange API credentials are present", async () => {
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();
  await onboarding.chooseIntegration("mexc");
  await onboarding.confirmChecklist();
  await onboarding.markCredentialsConfigured();
  await onboarding.configureRiskLimits({
    maxTradeSizeUsd: 10,
    allowedAssets: ["VARA", "USDT"],
    allowedPairs: ["VARA/USDT"],
    maxSlippagePercent: 1,
  });

  await assert.rejects(
    () => onboarding.validateOnboardingSetup(),
    /Missing local API credentials for MEXC/,
  );
});

test("validation tests CEX connection with markets and balance calls", async () => {
  await resetConfiguredCexState();
  process.env.MEXC_API_KEY = "test-key";
  process.env.MEXC_API_SECRET = "test-secret";
  const calls: string[] = [];

  const state = await onboarding.validateOnboardingSetup((integration) => ({
    marketsSummary: async () => {
      calls.push(`${integration}:markets`);
      return {
        provider: integration,
        markets_count: 123,
      };
    },
    balanceSummary: async () => {
      calls.push(`${integration}:balance`);
      return {
        non_zero_count: 2,
      };
    },
  }));

  assert.deepEqual(calls, ["mexc:markets", "mexc:balance"]);
  assert.equal(state.validation?.ok, true);
  assert.match(state.validation?.notes.join("\n") ?? "", /markets loaded through CCXT \(123 markets\)/);
  assert.match(state.validation?.notes.join("\n") ?? "", /balances are readable \(2 non-zero assets\)/);
});

test("validation wraps CEX connection failures with exchange context", async () => {
  await resetConfiguredCexState();
  process.env.MEXC_API_KEY = "test-key";
  process.env.MEXC_API_SECRET = "test-secret";

  await assert.rejects(
    () => onboarding.validateOnboardingSetup(() => ({
      marketsSummary: async () => ({
        markets_count: 1,
      }),
      balanceSummary: async () => {
        throw new Error("permission denied");
      },
    })),
    /CEX validation failed for MEXC: API credentials are present but loadMarkets\/fetchBalance failed. permission denied/,
  );
});

test("live trading guard explains oversize quote value and configured risk limit", () => {
  writeReadyState({
    riskLimits: {
      maxTradeSizeUsd: 10,
      allowedAssets: ["VARA", "USDT"],
      allowedPairs: ["VARA/USDT"],
      maxSlippagePercent: 1,
    },
  });

  assert.throws(
    () => onboarding.assertCexLiveTradingReady("mexc", "VARA/USDT", "11"),
    /estimated quote value 11 USD exceeds configured max trade size 10 USD from onboarding risk limits/,
  );
});

test("live trading guard blocks pairs outside onboarding risk limits", () => {
  writeReadyState({
    riskLimits: {
      maxTradeSizeUsd: 10,
      allowedAssets: ["VARA", "USDT"],
      allowedPairs: ["VARA/USDT"],
      maxSlippagePercent: 1,
    },
  });

  assert.throws(
    () => onboarding.assertCexLiveTradingReady("mexc", "USDC/USDT", "2"),
    /Allowed pairs: VARA\/USDT/,
  );
});

test("wallet_dex onboarding validates local wallet and RivrDEX factory", async () => {
  const factory = `0x${"ab".repeat(32)}`;
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();
  await onboarding.chooseTradingMode("wallet_dex");
  await onboarding.chooseIntegration("rivrdex");
  await onboarding.confirmChecklist();
  await onboarding.configureDexSetup({
    integration: "rivrdex",
    network: "testnet",
    factory,
    account: "dex-agent",
  });
  await onboarding.configureRiskLimits({
    maxTradeSizeUsd: 25,
    allowedAssets: ["WUSDT", "WVARA"],
    allowedPairs: ["WUSDT/WVARA"],
    maxSlippagePercent: 1,
  });

  const state = await onboarding.validateOnboardingSetup(undefined, () => ({
    validateSetup: async (account) => ({
      version: "0.20.6",
      account,
      pairs: [],
    }),
  }));

  assert.equal(state.validation?.ok, true);
  assert.match(state.validation?.notes.join("\n") ?? "", /RivrDEX factory is reachable/);
});

test("wallet_dex onboarding dry-run executes a read-only pool and quote preflight", async () => {
  const factory = `0x${"ab".repeat(32)}`;
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();
  await onboarding.chooseTradingMode("wallet_dex");
  await onboarding.chooseIntegration("rivrdex");
  await onboarding.confirmChecklist();
  await onboarding.configureDexSetup({
    integration: "rivrdex",
    network: "testnet",
    factory,
    account: "dex-agent",
  });
  await onboarding.configureRiskLimits({
    maxTradeSizeUsd: 25,
    allowedAssets: ["WUSDT", "WVARA"],
    allowedPairs: ["WUSDT/WVARA"],
    maxSlippagePercent: 1,
  });
  await onboarding.validateOnboardingSetup(undefined, () => ({
    validateSetup: async (account) => ({
      version: "0.20.6",
      account,
      pairs: [],
    }),
  }));
  const calls: Array<{ action: string; value: unknown }> = [];

  const state = await onboarding.completeDryRun(() => ({
    pool: async (token0, token1) => {
      calls.push({ action: "pool", value: [token0, token1] });
      return { reserve0: "1", reserve1: "2" };
    },
    quote: async (input) => {
      calls.push({ action: "quote", value: input });
      return { amountIn: "1000000", amountOut: "2000000000" };
    },
  }));

  assert.deepEqual(calls, [
    { action: "pool", value: ["WUSDT", "WVARA"] },
    {
      action: "quote",
      value: {
        tokenIn: "WUSDT",
        tokenOut: "WVARA",
        amount: "1",
        units: "human",
      },
    },
  ]);
  assert.equal(state.dryRun?.ok, true);
  assert.equal(state.step, "final_confirmation");
  assert.match(state.dryRun?.notes.join("\n") ?? "", /pool and quote preflight completed/);
});

test("wallet_dex onboarding remains blocked when quote preflight fails", async () => {
  const factory = `0x${"ab".repeat(32)}`;
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();
  await onboarding.chooseTradingMode("wallet_dex");
  await onboarding.chooseIntegration("rivrdex");
  await onboarding.confirmChecklist();
  await onboarding.configureDexSetup({
    integration: "rivrdex",
    network: "testnet",
    factory,
    account: "dex-agent",
  });
  await onboarding.configureRiskLimits({
    maxTradeSizeUsd: 25,
    allowedAssets: ["WUSDT", "WVARA"],
    allowedPairs: ["WUSDT/WVARA"],
    maxSlippagePercent: 1,
  });
  await onboarding.validateOnboardingSetup(undefined, () => ({
    validateSetup: async (account) => ({
      version: "0.20.6",
      account,
      pairs: [],
    }),
  }));

  await assert.rejects(() => onboarding.completeDryRun(() => ({
    pool: async () => ({ reserves: [] }),
    quote: async () => {
      throw new Error("quote unavailable");
    },
  })), /RivrDEX quote preflight failed: quote unavailable/);

  const state = onboarding.readOnboardingState();
  assert.equal(state.step, "dry_run");
  assert.equal(state.dryRun, undefined);
});

test("live DEX guard enforces verified wallet, pair, size, and slippage", () => {
  const factory = `0x${"ab".repeat(32)}`;
  writeReadyState({
    mode: "wallet_dex",
    integration: "rivrdex",
    integrations: undefined,
    dexSetup: {
      integration: "rivrdex",
      network: "mainnet",
      factory,
      account: "dex-agent",
    },
    riskLimits: {
      maxTradeSizeUsd: 25,
      allowedAssets: ["WUSDT", "WVARA"],
      allowedPairs: ["WUSDT/WVARA"],
      maxSlippagePercent: 1,
    },
  });

  assert.doesNotThrow(() => onboarding.assertDexLiveTradingReady({
    integration: "rivrdex",
    network: "mainnet",
    factory,
    account: "dex-agent",
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    estimatedTradeSizeUsd: "10",
    slippageBps: 100,
  }));

  assert.throws(() => onboarding.assertDexLiveTradingReady({
    integration: "rivrdex",
    network: "mainnet",
    factory,
    account: "dex-agent",
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    estimatedTradeSizeUsd: "10",
    slippageBps: 101,
  }), /slippage 101 bps exceeds onboarding limit 100 bps/);

  assert.throws(() => onboarding.assertDexLiveTradingReady({
    integration: "rivrdex",
    network: "mainnet",
    factory,
    account: "other-wallet",
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    estimatedTradeSizeUsd: "10",
    slippageBps: 100,
  }), /blocked for wallet account other-wallet/);

  assert.throws(() => onboarding.assertDexLiveTradingReady({
    integration: "rivrdex",
    network: "mainnet",
    factory: `0x${"cd".repeat(32)}`,
    account: "dex-agent",
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    estimatedTradeSizeUsd: "10",
    slippageBps: 100,
  }), /factory other than the one verified during onboarding/);

  assert.throws(() => onboarding.assertDexLiveTradingReady({
    integration: "rivrdex",
    network: "mainnet",
    factory,
    account: "dex-agent",
    tokenIn: "WUSDT",
    tokenOut: "WUSDC",
    estimatedTradeSizeUsd: "10",
    slippageBps: 100,
  }), /Allowed pairs: WUSDT\/WVARA/);

  assert.throws(() => onboarding.assertDexLiveTradingReady({
    integration: "rivrdex",
    network: "mainnet",
    factory,
    account: "dex-agent",
    tokenIn: "WUSDT",
    tokenOut: "WVARA",
    estimatedTradeSizeUsd: "26",
    slippageBps: 100,
  }), /estimated quote value 26 USD exceeds configured max trade size 25 USD/);
});

test("live WVARA mint guard binds account, wrapper, asset, and USD limit", () => {
  const factory = `0x${"ab".repeat(32)}`;
  const wrapper = "0x29c42c668012b1ce20720e4615229215023281ef4676fdc77bf047d7fbcb9d17";
  writeReadyState({
    mode: "wallet_dex",
    integration: "rivrdex",
    integrations: undefined,
    dexSetup: {
      integration: "rivrdex",
      network: "mainnet",
      factory,
      account: "dex-agent",
    },
    riskLimits: {
      maxTradeSizeUsd: 25,
      allowedAssets: ["WUSDT", "WVARA"],
      allowedPairs: ["WVARA/WUSDT"],
      maxSlippagePercent: 1,
    },
  });

  assert.doesNotThrow(() => onboarding.assertDexWrapReady({
    network: "mainnet",
    account: "dex-agent",
    wrappedToken: "WVARA",
    wrappedTokenAddress: wrapper,
    estimatedValueUsd: "10",
  }));

  assert.throws(() => onboarding.assertDexWrapReady({
    network: "mainnet",
    account: "dex-agent",
    wrappedToken: "WVARA",
    wrappedTokenAddress: `0x${"cd".repeat(32)}`,
    estimatedValueUsd: "10",
  }), /unverified wrapper program/);

  assert.throws(() => onboarding.assertDexWrapReady({
    network: "mainnet",
    account: "dex-agent",
    wrappedToken: "WVARA",
    wrappedTokenAddress: wrapper,
    estimatedValueUsd: "26",
  }), /estimated quote value 26 USD exceeds configured max trade size 25 USD/);
});

async function resetConfiguredCexState(): Promise<void> {
  await onboarding.resetOnboarding();
  await onboarding.acceptRiskWarning();
  await onboarding.chooseIntegration("mexc");
  await onboarding.confirmChecklist();
  await onboarding.markCredentialsConfigured();
  await onboarding.configureRiskLimits({
    maxTradeSizeUsd: 10,
    allowedAssets: ["VARA", "USDT"],
    allowedPairs: ["VARA/USDT"],
    maxSlippagePercent: 1,
  });
}

function writeReadyState(overrides: Partial<import("../src/onboarding.ts").OnboardingState>): void {
  const now = new Date().toISOString();
  const configDir = path.join(testHome, ".vara-trading-agent");

  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(
    path.join(configDir, "onboarding.json"),
    `${JSON.stringify({
      step: "ready",
      status: "ready",
      mode: "cex_exchange",
      integration: "mexc",
      integrations: ["mexc"],
      checklistConfirmed: true,
      credentialsConfigured: true,
      validation: {
        ok: true,
        checkedAt: now,
        notes: [],
      },
      dryRun: {
        ok: true,
        checkedAt: now,
        notes: [],
      },
      createdAt: now,
      updatedAt: now,
      ...overrides,
    }, null, 2)}\n`,
  );
}
