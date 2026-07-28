import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Decimal } from "decimal.js";

import { getEnv } from "./config.js";
import {
  VaraWalletDexAdapter,
  type DexQuoteInput,
} from "./dex/varaWalletAdapter.js";
import {
  RIVRDEX_MAINNET_FACTORY,
  RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA,
  RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA,
  RIVRDEX_MAINNET_WVARA,
} from "./dex/rivrdexDeployments.js";
import { CcxtAdapter } from "./exchanges/ccxtAdapter.js";
import { createExchange } from "./exchanges/exchangeFactory.js";
import type { DexNetwork } from "./types.js";

export type TradingMode =
  | "paper_trading"
  | "cex_exchange"
  | "instant_swap"
  | "wallet_dex";

export type OnboardingStep =
  | "welcome"
  | "choose_mode"
  | "choose_integration"
  | "show_instructions"
  | "select_execution_mode"
  | "connect_credentials"
  | "configure_trade_params"
  | "configure_risk_limits"
  | "validate_setup"
  | "dry_run"
  | "final_confirmation"
  | "ready";

export type AgentStatus =
  | "not_configured"
  | "configured"
  | "ready"
  | "running"
  | "paused"
  | "error";

export type ExolixExecutionMode =
  | "manual_deposit"
  | "wallet_confirmation"
  | "automated_wallet";

export type ActiveCexIntegration = "mexc" | "gateio" | "coinbase";

export type RiskLimits = {
  maxTradeSizeUsd: number;
  maxDailyVolumeUsd?: number;
  allowedAssets: string[];
  allowedPairs: string[];
  maxSlippagePercent: number;
  requireConfirmationAboveUsd?: number;
};

export type PaperTradingParams = {
  startingVirtualBalance: number;
  baseCurrency: string;
  allowedAssets: string[];
  strategyType: string;
  timeframe: string;
};

export type ExolixSetup = {
  mode: ExolixExecutionMode;
  coinFrom: string;
  networkFrom: string;
  coinTo: string;
  networkTo: string;
  amount: string;
  rateType: "fixed" | "float";
  withdrawalAddress: string;
  refundAddress: string;
  memoOrTag?: string;
  apiKeyConfigured?: boolean;
};

export type DexSetup = {
  integration: "rivrdex";
  network: DexNetwork;
  factory: string;
  account: string;
};

export type OnboardingState = {
  step: OnboardingStep;
  status: AgentStatus;
  mode?: TradingMode;
  integration?: string;
  integrations?: string[];
  exolixExecutionMode?: ExolixExecutionMode;
  checklistConfirmed?: boolean;
  credentialsConfigured?: boolean;
  paperTrading?: PaperTradingParams;
  exolixSetup?: ExolixSetup;
  dexSetup?: DexSetup;
  riskLimits?: RiskLimits;
  validation?: {
    ok: boolean;
    checkedAt: string;
    notes: string[];
  };
  dryRun?: {
    ok: boolean;
    checkedAt: string;
    notes: string[];
  };
  finalConfirmedAt?: string;
  createdAt: string;
  updatedAt: string;
};

export type CexValidationAdapter = {
  marketsSummary(): Promise<Record<string, unknown>>;
  balanceSummary(): Promise<{ non_zero_count: number }>;
};

export type CexValidationAdapterFactory = (
  integration: ActiveCexIntegration,
) => CexValidationAdapter;

export type DexValidationAdapter = {
  validateSetup(account: string): Promise<{
    version: string;
    account: string;
    pairs: unknown;
  }>;
};

export type DexValidationAdapterFactory = (setup: DexSetup) => DexValidationAdapter;

export type DexDryRunAdapter = {
  pool(token0: string, token1: string): Promise<unknown>;
  quote(input: DexQuoteInput): Promise<unknown>;
};

export type DexDryRunAdapterFactory = (setup: DexSetup) => DexDryRunAdapter;

const configDir = path.join(os.homedir(), ".vara-trading-agent");
const onboardingPath = path.join(configDir, "onboarding.json");

export function createInitialOnboardingState(): OnboardingState {
  const now = new Date().toISOString();

  return {
    step: "welcome",
    status: "not_configured",
    createdAt: now,
    updatedAt: now,
  };
}

export function readOnboardingState(): OnboardingState {
  try {
    const raw = fs.readFileSync(onboardingPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<OnboardingState>;

    if (isOnboardingStep(parsed.step) && parsed.createdAt && parsed.updatedAt) {
      return {
        ...createInitialOnboardingState(),
        ...parsed,
        step: parsed.step,
        status: isAgentStatus(parsed.status) ? parsed.status : "not_configured",
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt,
      };
    }

    return createInitialOnboardingState();
  } catch {
    return createInitialOnboardingState();
  }
}

export async function resetOnboarding(): Promise<OnboardingState> {
  const state = createInitialOnboardingState();
  await writeOnboardingState(state);
  return state;
}

export async function acceptRiskWarning(): Promise<OnboardingState> {
  const state = readOnboardingState();

  return await updateOnboardingState({
    ...state,
    mode: undefined,
    integration: undefined,
    integrations: undefined,
    step: "choose_mode",
  });
}

export async function chooseTradingMode(mode: string): Promise<OnboardingState> {
  if (!isTradingMode(mode)) {
    throw new Error(
      'Trading mode must be "paper_trading", "cex_exchange", "instant_swap", or "wallet_dex"',
    );
  }

  const state = readOnboardingState();
  const nextStep = mode === "paper_trading" ? "show_instructions" : "choose_integration";

  return await updateOnboardingState({
    ...state,
    mode,
    integration: mode === "paper_trading" ? "paper" : undefined,
    integrations: undefined,
    step: nextStep,
    status: "not_configured",
    checklistConfirmed: false,
    credentialsConfigured: false,
    paperTrading: undefined,
    exolixSetup: undefined,
    dexSetup: undefined,
    riskLimits: undefined,
    validation: undefined,
    dryRun: undefined,
    finalConfirmedAt: undefined,
  });
}

export async function chooseIntegration(integration: string): Promise<OnboardingState> {
  let state = readOnboardingState();

  if (!state.mode) {
    if (isCexIntegration(integration)) {
      state = { ...state, mode: "cex_exchange" };
    } else if (integration === "rivrdex") {
      state = { ...state, mode: "wallet_dex" };
    } else {
      throw new Error("Choose a trading mode before choosing an integration");
    }
  }

  if (state.mode === "paper_trading") {
    throw new Error("Paper Trading does not require an integration");
  }

  if (state.mode === "cex_exchange" && !isCexIntegration(integration)) {
    throw new Error('CEX integration must be "mexc", "gateio", "coinbase", "both", "all", or a comma-separated list');
  }

  if (state.mode === "instant_swap" && integration !== "exolix") {
    throw new Error('Instant swap first release scope supports only "exolix"');
  }

  if (state.mode === "wallet_dex" && integration !== "rivrdex") {
    throw new Error('Wallet / DEX mode currently supports only "rivrdex"');
  }

  if (state.mode === "cex_exchange") {
    const integrations = parseActiveCexIntegrations(integration);

    return await updateOnboardingState({
      ...state,
      integration: integrations.join(","),
      integrations,
      step: "show_instructions",
    });
  }

  return await updateOnboardingState({
    ...state,
    integration,
    integrations: undefined,
    step: "show_instructions",
  });
}

export async function confirmChecklist(): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (!state.mode) {
    throw new Error("Choose a trading mode before confirming a checklist");
  }

  const nextStep =
    state.mode === "cex_exchange"
      ? "connect_credentials"
      : state.mode === "instant_swap"
        ? "select_execution_mode"
        : "configure_trade_params";

  return await updateOnboardingState({
    ...state,
    checklistConfirmed: true,
    step: nextStep,
  });
}

export async function selectExolixExecutionMode(mode: string): Promise<OnboardingState> {
  if (!isExolixExecutionMode(mode)) {
    throw new Error(
      'Exolix execution mode must be "manual_deposit", "wallet_confirmation", or "automated_wallet"',
    );
  }

  if (mode !== "manual_deposit") {
    throw new Error("Only Exolix manual_deposit mode is implemented in the first release scope");
  }

  const state = readOnboardingState();

  if (state.mode !== "instant_swap" || state.integration !== "exolix") {
    throw new Error("Choose instant_swap mode and exolix integration first");
  }

  return await updateOnboardingState({
    ...state,
    exolixExecutionMode: mode,
    step: "configure_trade_params",
  });
}

export async function markCredentialsConfigured(): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (state.mode !== "cex_exchange") {
    throw new Error("Credentials are only required for CEX exchange trading");
  }

  if (!state.integration) {
    throw new Error("Choose a CEX integration before connecting credentials");
  }

  return await updateOnboardingState({
    ...state,
    credentialsConfigured: true,
    step: "configure_risk_limits",
  });
}

export async function configurePaperTrading(params: PaperTradingParams): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (state.mode !== "paper_trading") {
    throw new Error("Paper trading parameters can only be configured in paper_trading mode");
  }

  if (params.startingVirtualBalance <= 0) {
    throw new Error("Starting virtual balance must be greater than 0");
  }

  return await updateOnboardingState({
    ...state,
    paperTrading: params,
    step: "configure_risk_limits",
  });
}

export async function configureExolixSetup(setup: ExolixSetup): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (state.mode !== "instant_swap" || state.integration !== "exolix") {
    throw new Error("Exolix setup requires instant_swap mode and exolix integration");
  }

  if (!state.exolixExecutionMode) {
    throw new Error("Select Exolix execution mode before configuring swap parameters");
  }

  return await updateOnboardingState({
    ...state,
    exolixSetup: setup,
    step: "configure_risk_limits",
  });
}

export async function configureDexSetup(setup: DexSetup): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (state.mode !== "wallet_dex" || state.integration !== "rivrdex") {
    throw new Error("Choose wallet_dex mode and rivrdex integration first");
  }

  const normalized = normalizeDexSetup(setup);

  return await updateOnboardingState({
    ...state,
    dexSetup: normalized,
    step: "configure_risk_limits",
  });
}

export async function configureRiskLimits(riskLimits: RiskLimits): Promise<OnboardingState> {
  if (riskLimits.maxTradeSizeUsd <= 0) {
    throw new Error("Max trade size must be greater than 0");
  }

  if (riskLimits.maxSlippagePercent < 0) {
    throw new Error("Max slippage percent cannot be negative");
  }

  if (riskLimits.maxSlippagePercent > 50) {
    throw new Error("Max slippage percent cannot exceed the vara-wallet limit of 50%");
  }

  if (riskLimits.allowedAssets.length === 0 || riskLimits.allowedPairs.length === 0) {
    throw new Error("At least one allowed asset and one allowed pair are required");
  }

  const state = readOnboardingState();

  return await updateOnboardingState({
    ...state,
    riskLimits,
    step: "validate_setup",
    status: "configured",
  });
}

export async function validateOnboardingSetup(
  adapterFactory: CexValidationAdapterFactory = createCexValidationAdapter,
  dexAdapterFactory: DexValidationAdapterFactory = createDexValidationAdapter,
): Promise<OnboardingState> {
  const state = readOnboardingState();
  const notes: string[] = [];

  if (!state.mode) {
    throw new Error("Choose a trading mode before validation");
  }

  if (!state.riskLimits) {
    throw new Error("Configure risk limits before validation");
  }

  if (state.mode === "cex_exchange") {
    const integrations = getSelectedCexIntegrations(state);

    if (integrations.length === 0) {
      throw new Error("Choose at least one active CEX integration before validation");
    }

    if (!state.credentialsConfigured) {
      throw new Error("Confirm that CEX credentials are configured locally before validation");
    }

    const missingCredentials = integrations.filter((integration) => {
      const credentialStatus = cexCredentialStatus(integration);
      return !credentialStatus.apiKeyConfigured || !credentialStatus.secretConfigured;
    });

    if (missingCredentials.length > 0) {
      throw new Error(
        `Missing local API credentials for ${formatCexIntegrationList(missingCredentials)} in ~/.vara-trading-agent/.env`,
      );
    }

    for (const integration of integrations) {
      const label = formatCexIntegration(integration);
      const adapter = adapterFactory(integration);

      try {
        const markets = await adapter.marketsSummary();
        const balance = await adapter.balanceSummary();

        notes.push(
          `${label}: markets loaded through CCXT (${String(markets.markets_count)} markets).`,
        );
        notes.push(
          `${label}: API credentials authenticated; balances are readable (${balance.non_zero_count} non-zero assets).`,
        );
      } catch (error) {
        throw new Error(
          `CEX validation failed for ${label}: API credentials are present but loadMarkets/fetchBalance failed. ${errorMessage(error)}`,
        );
      }
    }

    notes.push("Spot trading permission cannot be safely verified without placing an order. Confirm manually that the intended spot trading permission is enabled.");
    notes.push("Run a dry-run order before any live order.");
  }

  if (state.mode === "instant_swap") {
    if (!state.exolixSetup) {
      throw new Error("Configure Exolix swap parameters before validation");
    }

    notes.push("Exolix parameters are present.");
    notes.push("Provider quote and address validation are planned for a later adapter.");
    notes.push("Manual Deposit Mode requires the user to verify coin, network, address, and memo/tag before sending funds.");
  }

  if (state.mode === "wallet_dex") {
    if (!state.dexSetup) {
      throw new Error("Configure RivrDEX wallet, network, and factory before validation");
    }

    try {
      const result = await dexAdapterFactory(state.dexSetup).validateSetup(state.dexSetup.account);
      notes.push(`vara-wallet ${result.version} is installed and account ${result.account} is available locally.`);
      notes.push(`RivrDEX factory is reachable on Vara ${state.dexSetup.network}.`);
      notes.push("Live swaps remain blocked until a quote dry-run and final confirmation are complete.");
    } catch (error) {
      throw new Error(`RivrDEX validation failed: ${errorMessage(error)}`);
    }
  }

  if (state.mode === "paper_trading") {
    if (!state.paperTrading) {
      throw new Error("Configure paper trading parameters before validation");
    }

    notes.push("Virtual portfolio parameters are configured.");
    notes.push("No API key or real funds are required.");
  }

  return await updateOnboardingState({
    ...state,
    validation: {
      ok: true,
      checkedAt: new Date().toISOString(),
      notes,
    },
    step: "dry_run",
  });
}

export async function completeDryRun(
  dexAdapterFactory: DexDryRunAdapterFactory = createDexDryRunAdapter,
): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (!state.validation?.ok) {
    throw new Error("Validate setup before dry-run");
  }

  let notes: string[];

  if (state.mode === "wallet_dex") {
    if (!state.dexSetup || !state.riskLimits) {
      throw new Error("Configure RivrDEX and risk limits before DEX dry-run");
    }

    const [tokenIn, tokenOut] = firstDexDryRunPair(state.riskLimits.allowedPairs);
    const adapter = dexAdapterFactory(state.dexSetup);

    try {
      await adapter.pool(tokenIn, tokenOut);
      await adapter.quote({
        tokenIn,
        tokenOut,
        amount: "1",
        units: "human",
      });
    } catch (error) {
      throw new Error(`RivrDEX quote preflight failed: ${errorMessage(error)}`);
    }

    notes = [
      `Read-only RivrDEX pool and quote preflight completed for 1 ${tokenIn} -> ${tokenOut}.`,
      "No account was selected, no approval was sent, and no on-chain swap was submitted.",
    ];
  } else if (state.mode === "cex_exchange") {
    notes = [
      "Dry-run required: fetch balances, fetch market price, simulate order, and check min order size.",
      "No real order was placed by onboarding.",
    ];
  } else if (state.mode === "instant_swap") {
    notes = [
      "Dry-run required: fetch supported currencies, fetch quote, validate addresses, and show estimated output.",
      "No funded swap was created by onboarding.",
    ];
  } else {
    notes = [
      "Virtual portfolio can be created and first simulated decision can run.",
      "No real funds are used.",
    ];
  }

  return await updateOnboardingState({
    ...state,
    dryRun: {
      ok: true,
      checkedAt: new Date().toISOString(),
      notes,
    },
    step: "final_confirmation",
  });
}

export async function finalConfirmOnboarding(): Promise<OnboardingState> {
  const state = readOnboardingState();

  if (!state.dryRun?.ok) {
    throw new Error("Complete dry-run before final confirmation");
  }

  return await updateOnboardingState({
    ...state,
    finalConfirmedAt: new Date().toISOString(),
    status: "ready",
    step: "ready",
  });
}

export function assertCexLiveTradingReady(
  provider?: string,
  symbol?: string,
  estimatedTradeSizeUsd?: string,
): void {
  const state = readOnboardingState();

  if (state.mode !== "cex_exchange" || state.status !== "ready") {
    throw new Error(
      "Live CEX trading is blocked until onboarding is ready. Run: vara-agent onboarding",
    );
  }

  if (!provider) {
    return;
  }

  const integrations = getSelectedCexIntegrations(state);

  if (!integrations.includes(provider as ActiveCexIntegration)) {
    throw new Error(
      `Live CEX trading is blocked for ${provider}. Active onboarding exchanges: ${formatCexIntegrationList(integrations)}`,
    );
  }

  if (symbol) {
    assertSymbolAllowedForLiveTrading(state, symbol);
  }

  if (estimatedTradeSizeUsd) {
    assertTradeSizeAllowedForLiveTrading(state, estimatedTradeSizeUsd);
  }
}

export function assertDexLiveTradingReady(input: {
  integration: "rivrdex";
  network: DexNetwork;
  factory: string;
  account: string;
  tokenIn: string;
  tokenOut: string;
  estimatedTradeSizeUsd: string;
  slippageBps: number;
}): void {
  const state = readOnboardingState();

  if (state.mode !== "wallet_dex" || state.status !== "ready" || !state.dexSetup) {
    throw new Error(
      "Live DEX trading is blocked until wallet_dex onboarding is ready. Run: vara-agent onboarding interactive",
    );
  }

  if (state.dexSetup.integration !== input.integration) {
    throw new Error(`Live DEX trading is blocked for ${input.integration}`);
  }

  if (state.dexSetup.network !== input.network) {
    throw new Error(
      `Live DEX trading is blocked on ${input.network}. Onboarding network: ${state.dexSetup.network}`,
    );
  }

  if (state.dexSetup.factory.toLowerCase() !== input.factory.toLowerCase()) {
    throw new Error("Live DEX trading is blocked for a factory other than the one verified during onboarding");
  }

  if (state.dexSetup.account !== input.account) {
    throw new Error(
      `Live DEX trading is blocked for wallet account ${input.account}. Onboarding account: ${state.dexSetup.account}`,
    );
  }

  assertSymbolAllowedForLiveTrading(state, `${input.tokenIn}/${input.tokenOut}`);
  assertTradeSizeAllowedForLiveTrading(state, input.estimatedTradeSizeUsd);

  const maxSlippageBps = new Decimal(state.riskLimits?.maxSlippagePercent ?? 0)
    .mul(100)
    .floor();

  if (new Decimal(input.slippageBps).gt(maxSlippageBps)) {
    throw new Error(
      `Live DEX trading is blocked: slippage ${input.slippageBps} bps exceeds onboarding limit ${maxSlippageBps.toString()} bps`,
    );
  }
}

export function assertDexWrapReady(input: {
  network: DexNetwork;
  account: string;
  wrappedToken: string;
  wrappedTokenAddress: string;
  estimatedValueUsd: string;
}): void {
  assertDexNativeExchangeReady(input, "wrapping");
}

export function assertDexUnwrapReady(input: {
  network: DexNetwork;
  account: string;
  wrappedToken: string;
  wrappedTokenAddress: string;
  estimatedValueUsd: string;
}): void {
  assertDexNativeExchangeReady(input, "unwrapping");
}

function assertDexNativeExchangeReady(
  input: {
    network: DexNetwork;
    account: string;
    wrappedToken: string;
    wrappedTokenAddress: string;
    estimatedValueUsd: string;
  },
  operation: "wrapping" | "unwrapping",
): void {
  const state = readOnboardingState();

  if (state.mode !== "wallet_dex" || state.status !== "ready" || !state.dexSetup) {
    throw new Error(
      `Live VARA ${operation} is blocked until wallet_dex onboarding is ready. Run: vara-agent onboarding interactive`,
    );
  }

  if (state.dexSetup.integration !== "rivrdex") {
    throw new Error(`Live VARA ${operation} is blocked outside the RivrDEX integration`);
  }

  if (state.dexSetup.network !== input.network) {
    throw new Error(
      `Live VARA ${operation} is blocked on ${input.network}. Onboarding network: ${state.dexSetup.network}`,
    );
  }

  if (state.dexSetup.account !== input.account) {
    throw new Error(
      `Live VARA ${operation} is blocked for wallet account ${input.account}. Onboarding account: ${state.dexSetup.account}`,
    );
  }

  if (
    input.network !== "mainnet" ||
    input.wrappedTokenAddress.toLowerCase() !== RIVRDEX_MAINNET_WVARA
  ) {
    throw new Error(`Live VARA ${operation} is blocked for an unverified wrapper program`);
  }

  const allowedAssets = state.riskLimits?.allowedAssets.map((asset) => asset.toUpperCase()) ?? [];

  if (!allowedAssets.includes(input.wrappedToken.toUpperCase())) {
    throw new Error(
      `Live VARA ${operation} is blocked for ${input.wrappedToken}. Allowed assets: ${allowedAssets.join(", ")}`,
    );
  }

  assertTradeSizeAllowedForLiveTrading(state, input.estimatedValueUsd);
}

export function cexCredentialStatus(integration: string): {
  apiKeyConfigured: boolean;
  secretConfigured: boolean;
  passphraseConfigured: boolean;
} {
  const prefix = cexEnvPrefix(integration);

  return {
    apiKeyConfigured: Boolean(getEnv(`${prefix}_API_KEY`)),
    secretConfigured: Boolean(getEnv(`${prefix}_API_SECRET`)),
    passphraseConfigured: Boolean(getEnv(`${prefix}_API_PASSPHRASE`)),
  };
}

export function getSelectedCexIntegrations(state: OnboardingState): ActiveCexIntegration[] {
  if (state.integrations && state.integrations.length > 0) {
    return uniqueActiveCexIntegrations(state.integrations);
  }

  if (state.integration) {
    try {
      return parseActiveCexIntegrations(state.integration);
    } catch {
      return [];
    }
  }

  return [];
}

export function formatCexIntegrationList(integrations: readonly string[]): string {
  if (integrations.length === 0) {
    return "none";
  }

  return integrations.map(formatCexIntegration).join(", ");
}

export function renderCurrentOnboardingStep(state: OnboardingState): string {
  switch (state.step) {
    case "welcome":
      return renderWelcome(state);
    case "choose_mode":
      return renderChooseMode(state);
    case "choose_integration":
      return renderChooseIntegration(state);
    case "show_instructions":
      return renderModeInstructions(state);
    case "select_execution_mode":
      return renderSelectExecutionMode(state);
    case "connect_credentials":
      return renderConnectCredentials(state);
    case "configure_trade_params":
      return renderConfigureTradeParams(state);
    case "configure_risk_limits":
      return renderConfigureRiskLimits(state);
    case "validate_setup":
      return renderValidateSetup(state);
    case "dry_run":
      return renderDryRun(state);
    case "final_confirmation":
      return renderFinalConfirmation(state);
    case "ready":
      return renderReady(state);
  }
}

export function renderStateChange(state: OnboardingState): string {
  return renderCurrentOnboardingStep(state);
}

async function updateOnboardingState(state: OnboardingState): Promise<OnboardingState> {
  const updated: OnboardingState = {
    ...state,
    updatedAt: new Date().toISOString(),
  };

  await writeOnboardingState(updated);
  return updated;
}

async function writeOnboardingState(state: OnboardingState): Promise<void> {
  await fsp.mkdir(configDir, { recursive: true });
  await fsp.writeFile(onboardingPath, `${JSON.stringify(state, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

function renderWelcome(state: OnboardingState): string {
  return [
    "Step 0 - Welcome / Risk Warning",
    "",
    "This agent can analyze and execute spot trades on supported CEXs and RivrDEX after setup.",
    "",
    "Crypto trading is risky. Start with dry-run or small amounts.",
    "",
    renderStateLine(state),
    "",
    "Continue:",
    "vara-agent onboarding understand",
  ].join("\n");
}

function renderChooseMode(state: OnboardingState): string {
  return [
    "Step 1 - Choose Mode",
    "",
    "Active live modes:",
    "1. CEX exchange trading: MEXC, Gate.io, Coinbase",
    "2. Wallet / DEX trading: RivrDEX on Vara Network",
    "",
    "Choose:",
    "vara-agent onboarding choose-mode --mode cex_exchange",
    "vara-agent onboarding choose-mode --mode wallet_dex",
  ].join("\n");
}

function renderChooseIntegration(state: OnboardingState): string {
  if (state.mode === "cex_exchange") {
    return [
      "Step 1 - Choose Exchange",
      "",
      "Choose which exchange account this agent should work with:",
      "",
      "1. MEXC",
      "2. Gate.io",
      "3. Coinbase",
      "4. Custom selection - enter exchange IDs separated by commas, e.g. mexc,coinbase",
      "5. All active exchanges",
      "",
      "Choose:",
      "vara-agent onboarding choose-integration --integration mexc",
      "vara-agent onboarding choose-integration --integration gateio",
      "vara-agent onboarding choose-integration --integration coinbase",
      "# Custom examples:",
      "vara-agent onboarding choose-integration --integration mexc,coinbase",
      "vara-agent onboarding choose-integration --integration gateio,coinbase",
      "vara-agent onboarding choose-integration --integration all",
    ].join("\n");
  }

  if (state.mode === "instant_swap") {
    return [
      "Step 2 - Choose Integration",
      "",
      "Choose an instant swap provider:",
      "",
      "1. Exolix",
      "2. Other swap provider - planned",
      "",
      "Choose:",
      "vara-agent onboarding choose-integration --integration exolix",
    ].join("\n");
  }

  if (state.mode === "wallet_dex") {
    return [
      "Step 2 - Choose DEX",
      "",
      "Active DEX integration:",
      "1. RivrDEX on Vara Network",
      "",
      "Choose:",
      "vara-agent onboarding choose-integration --integration rivrdex",
    ].join("\n");
  }

  return renderCurrentOnboardingStep({
    ...state,
    step: "configure_trade_params",
  });
}

function renderModeInstructions(state: OnboardingState): string {
  if (state.mode === "cex_exchange") {
    return [
      "Step 2 - Connect Exchange API",
      "",
      ...getSelectedCexIntegrations(state).flatMap((integration, index) => [
        ...(index > 0 ? [""] : []),
        ...getCexSetupInstructionLines(integration),
      ]),
      "",
      "After you confirm every checkbox:",
      "vara-agent onboarding checklist --confirm",
    ].join("\n");
  }

  if (state.mode === "instant_swap") {
    return [
      "Step 2 - Connect Exolix Swap Flow",
      "",
      "Exolix is an instant swap provider, not a traditional exchange.",
      "",
      "The agent does not trade from an exchange balance. Instead, it creates a swap request. Exolix returns a deposit address. Funds must be sent to that address, and the output asset is sent to your withdrawal address.",
      "",
      "Safety checklist:",
      "[ ] I understand Exolix creates a deposit address for each swap",
      "[ ] I will verify coin, network, address, and memo/tag",
      "[ ] I provided a refund address",
      "[ ] I understand blockchain transfers are irreversible",
      "[ ] I am not using this to bypass KYC/AML or sanctions checks",
      "",
      "After you confirm every checkbox:",
      "vara-agent onboarding checklist --confirm",
    ].join("\n");
  }

  if (state.mode === "wallet_dex") {
    return [
      "Step 2 - Connect RivrDEX Wallet",
      "",
      "RivrDEX swaps settle on Vara Network and are signed by a local vara-wallet account.",
      "The trading CLI never receives a seed, mnemonic, or wallet passphrase.",
      "",
      "Safety checklist:",
      "[ ] vara-wallet >= 0.20.3 is installed",
      "[ ] I created or imported a dedicated limited-balance wallet locally",
      `[ ] I verified the RivrDEX factory address (known mainnet: ${RIVRDEX_MAINNET_FACTORY})`,
      `[ ] I understand native VARA must be wrapped into WVARA (${RIVRDEX_MAINNET_WVARA}) before selling on RivrDEX`,
      `[ ] I will keep at least ${RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA} native VARA before a mainnet swap and input + ${RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA} VARA before wrapping`,
      "[ ] I understand swaps and token approvals are on-chain and irreversible",
      "[ ] I will fetch a quote and inspect price impact before every live swap",
      "",
      "After you confirm every checkbox:",
      "vara-agent onboarding checklist --confirm",
    ].join("\n");
  }

  return [
    "Step 2 - Paper Trading Setup",
    "",
    "Paper Trading uses no API key and no real funds.",
    "",
    "Configure virtual portfolio parameters:",
    "vara-agent onboarding configure-paper --starting-balance 10000 --base-currency USDT --allowed-assets VARA,ETH,BTC,USDT --strategy-type spot_simulation --timeframe 1h",
  ].join("\n");
}

export function getCexSetupInstructionLines(integration?: string): string[] {
  const selectedIntegrations = parseActiveCexIntegrationsOrEmpty(integration);

  if (selectedIntegrations.length > 1) {
    return selectedIntegrations.flatMap((selectedIntegration, index) => [
      ...(index > 0 ? [""] : []),
      ...getCexSetupInstructionLines(selectedIntegration),
    ]);
  }

  if (integration === "gateio") {
    return [
      "To connect your Gate.io account:",
      "",
      "1. Log in to your Gate.io account.",
      "2. Open Security and set a Fund Password first.",
      "   It protects fund security. Trading does not require fund password input by default.",
      "3. Open API Key Management to create the Gate.io API key.",
      "4. Create a new API key specifically for this agent.",
      "5. In the API key permission settings, enable only:",
      "   - Read / View account data",
      "   - Spot Trading",
      "6. IP whitelist is optional. Enable it only if you have a stable IP address.",
      "7. After the key is created, copy the API Key and Secret Key shown by Gate.io.",
      "8. Open ~/.vara-trading-agent/.env and fill these exact lines:",
      "   GATEIO_API_KEY=<paste Gate.io API Key here>",
      "   GATEIO_API_SECRET=<paste Gate.io Secret Key here>",
      "   Secret Key may be shown only once. Do not paste either value into chat.",
      "9. Withdrawal permission is not part of normal trading setup. API withdrawals are high risk; enable them only with a separate dedicated withdrawal key if you explicitly want withdrawal automation.",
      "",
      "Safety checklist:",
      "[ ] I set a Fund Password in Security",
      "[ ] I created a separate Gate.io API key for this agent",
      "[ ] Read / View account data and Spot Trading are enabled",
      "[ ] IP whitelist is configured or intentionally skipped",
      "[ ] I understand API withdrawals are high risk and require separate explicit setup",
      "[ ] I understand that trading is risky",
    ];
  }

  if (integration === "mexc") {
    return [
      "To connect your MEXC account:",
      "",
      "1. Log in to your MEXC account.",
      "2. Click the account icon.",
      "3. Select API Management.",
      "4. Create a new API key specifically for this agent.",
      "5. In the API key permission settings, enable only:",
      "   - Account Details",
      "   - Trade",
      "   - View Order Details",
      "6. Link IP Address is optional. Enable it only if you have a stable IP address.",
      "7. After the key is created, copy the API Key / Access Key and Secret Key shown by MEXC.",
      "8. Open ~/.vara-trading-agent/.env and fill these exact lines:",
      "   MEXC_API_KEY=<paste API Key / Access Key here>",
      "   MEXC_API_SECRET=<paste Secret Key here>",
      "   Secret Key may be shown only once. Do not paste either value into chat.",
      "",
      "Safety checklist:",
      "[ ] I created a separate MEXC API key for this agent",
      "[ ] Account Details, Trade, and View Order Details are enabled",
      "[ ] Link IP Address is configured or intentionally skipped",
      "[ ] I understand that trading is risky",
    ];
  }

  if (integration === "coinbase") {
    return [
      "To connect your Coinbase account:",
      "",
      "1. Log in to Coinbase and open Coinbase Developer Platform / Advanced Trade API key management.",
      "2. Create a new API key specifically for this agent.",
      "3. Scope the key to the portfolio this agent should trade from.",
      "4. In the API key permission settings, enable only:",
      "   - View",
      "   - Trade",
      "5. Do not enable Transfer permissions for normal trading setup.",
      "6. IP whitelist is optional. Enable it only if you have a stable IP address.",
      "7. After the key is created, copy the API Key name and API Secret shown by Coinbase.",
      "8. Open ~/.vara-trading-agent/.env and fill these exact lines:",
      "   COINBASE_API_KEY=<paste Coinbase API Key name here>",
      "   COINBASE_API_SECRET=<paste Coinbase API Secret here>",
      "   Secret may be shown only once. Do not paste either value into chat.",
      "9. Coinbase withdrawal/transfer automation is not part of normal trading setup.",
      "",
      "Safety checklist:",
      "[ ] I created a separate Coinbase API key for this agent",
      "[ ] View and Trade permissions are enabled",
      "[ ] Transfer permission is disabled for this trading key",
      "[ ] IP whitelist is configured or intentionally skipped",
      "[ ] I understand that trading is risky",
    ];
  }

  return [
    "To connect your exchange account:",
    "",
    "1. Log in to your exchange account.",
    "2. Open the exchange API key section.",
    "3. Create a new API key specifically for this agent.",
    "4. Enable only Read / View account data and Spot Trading.",
    "5. Use IP whitelist if available.",
    "6. Copy API Key and Secret Key into local settings, not into chat.",
    "",
    "Safety checklist:",
    "[ ] I created a separate API key for this agent",
    "[ ] Only Read and Trade permissions are enabled",
    "[ ] I understand that trading is risky",
  ];
}

function renderSelectExecutionMode(_state: OnboardingState): string {
  return [
    "Step 4 - Select Exolix Execution Mode",
    "",
    "1. Manual Deposit Mode",
    "   Agent creates the swap. You manually send funds to the deposit address. Agent tracks the swap status.",
    "",
    "2. Wallet Confirmation Mode",
    "   Planned. Agent prepares a wallet transaction and you manually sign it.",
    "",
    "3. Automated Wallet Mode",
    "   Advanced planned mode. Use only with a separate limited-balance trading wallet.",
    "",
    "First release scope supports Manual Deposit Mode:",
    "vara-agent onboarding select-execution-mode --mode manual_deposit",
  ].join("\n");
}

function renderConnectCredentials(state: OnboardingState): string {
  const integrations = getSelectedCexIntegrations(state);

  return [
    "Step 3 - Connect Credentials",
    "",
    `Selected exchange(s): ${formatCexIntegrationList(integrations)}`,
    "",
    "Store credentials locally:",
    "mkdir -p ~/.vara-trading-agent",
    "cp .env.example ~/.vara-trading-agent/.env",
    "chmod 600 ~/.vara-trading-agent/.env",
    "",
    "Edit ~/.vara-trading-agent/.env and fill the API key and secret for the selected exchange(s):",
    ...credentialEnvSnippetLines(integrations),
    "",
    "The agent must never receive API keys in chat.",
    "",
    "After credentials are saved locally:",
    "vara-agent onboarding connect --credentials-local",
  ].join("\n");
}

function renderConfigureTradeParams(state: OnboardingState): string {
  if (state.mode === "instant_swap") {
    return [
      "Step 4 - Configure Exolix Manual Swap",
      "",
      "Required fields:",
      "- coinFrom",
      "- networkFrom",
      "- coinTo",
      "- networkTo",
      "- amount",
      "- rateType: fixed or float",
      "- withdrawalAddress",
      "- refundAddress",
      "- memoOrTag, if required",
      "",
      "Example:",
      "vara-agent onboarding configure-swap --coin-from USDT --network-from TRON --coin-to VARA --network-to VARA --amount 100 --rate-type fixed --withdrawal-address <address> --refund-address <address>",
    ].join("\n");
  }

  if (state.mode === "wallet_dex") {
    return [
      "Step 3 - Configure RivrDEX",
      "",
      `Known mainnet factory: ${RIVRDEX_MAINNET_FACTORY}`,
      `Known mainnet WVARA: ${RIVRDEX_MAINNET_WVARA}`,
      `Mainnet native reserve: ${RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA} VARA before swap; input + ${RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA} VARA before wrap`,
      "Use this default or an explicitly verified factory and an existing local vara-wallet account.",
      "Use the separate dex-wrap command with its bundled WVARA IDL; dex-swap never wraps automatically.",
      "Example:",
      "vara-agent onboarding configure-dex --network mainnet --account dex-agent",
      "",
      "Do not pass a seed, mnemonic, or passphrase to vara-agent.",
    ].join("\n");
  }

  return [
    "Step 4 - Configure Paper Trading",
    "",
    "Example:",
    "vara-agent onboarding configure-paper --starting-balance 10000 --base-currency USDT --allowed-assets VARA,ETH,BTC,USDT --strategy-type spot_simulation --timeframe 1h",
  ].join("\n");
}

function renderConfigureRiskLimits(_state: OnboardingState): string {
  return [
    "Step 4 - Configure Risk Limits",
    "",
    "This step is required before the agent can be ready.",
    "",
    "Minimum risk settings:",
    "- Max trade size",
    "- Allowed assets: comma-separated token aliases or addresses, e.g. WVARA,WUSDT,WUSDC",
    "- Allowed pairs: explicit directed pairs, e.g. WUSDT/WVARA,WVARA/WUSDT",
    "- Max slippage",
    "",
    "Example:",
    "vara-agent onboarding configure-risk --max-trade-size-usd 50 --allowed-assets WVARA,WUSDT,WUSDC --allowed-pairs WUSDT/WVARA,WVARA/WUSDT --max-slippage-percent 1",
  ].join("\n");
}

function renderValidateSetup(state: OnboardingState): string {
  return [
    "Step 5 - Run Test / Validation",
    "",
    state.mode === "cex_exchange"
      ? "CEX validation loads markets and fetches balances to test API credentials before the agent can be ready."
      : state.mode === "instant_swap"
        ? "Exolix validation checks configured swap parameters. Provider quote validation will arrive with the Exolix adapter."
        : state.mode === "wallet_dex"
          ? "RivrDEX validation checks vara-wallet, the selected local account, and factory connectivity."
        : "Paper validation checks virtual portfolio configuration.",
    "",
    "Run:",
    "vara-agent onboarding validate",
  ].join("\n");
}

function renderDryRun(state: OnboardingState): string {
  return [
    "Step 6 - Dry-run",
    "",
    state.mode === "cex_exchange"
      ? "Before live CEX trading, run market checks and dry-run order simulation. Onboarding will not place real orders."
      : state.mode === "instant_swap"
        ? "Before creating a funded swap, fetch a quote and validate all addresses. Onboarding will not create a funded swap."
        : state.mode === "wallet_dex"
          ? "Run the onboarding dry-run command to fetch the configured RivrDEX pool and a read-only quote for 1 unit of the first allowed input token. It never selects an account, approves tokens, or submits a transaction."
        : "Create the virtual portfolio and run the first simulated decision.",
    "",
    state.mode === "wallet_dex" ? "Run quote preflight:" : "Mark dry-run completed:",
    "vara-agent onboarding dry-run",
  ].join("\n");
}

function renderFinalConfirmation(state: OnboardingState): string {
  return [
    "Step 7 - Final Confirmation",
    "",
    renderSummary(state),
    "",
    "Confirm only if everything is correct:",
    "vara-agent onboarding final-confirm --confirm",
    "",
    "Or go back by changing mode/integration/configuration commands.",
  ].join("\n");
}

function renderReady(state: OnboardingState): string {
  return [
    "Step 8 - Agent Ready",
    "",
    "Agent is ready.",
    `Mode: ${state.mode}`,
    state.mode === "wallet_dex"
      ? `DEX: RivrDEX (${state.dexSetup?.network ?? "not configured"})`
      : `Exchange(s): ${formatCexIntegrationList(getSelectedCexIntegrations(state))}`,
    "Risk limits: configured",
    "",
    nextReadyActions(state),
  ].join("\n");
}

function renderSummary(state: OnboardingState): string {
  const risk = state.riskLimits;

  return [
    `Mode: ${state.mode ?? "not selected"}`,
    state.mode === "wallet_dex"
      ? `DEX: RivrDEX, network: ${state.dexSetup?.network ?? "not configured"}, account: ${state.dexSetup?.account ?? "not configured"}`
      : `Exchange(s): ${formatCexIntegrationList(getSelectedCexIntegrations(state))}`,
    risk ? `Max trade size: $${risk.maxTradeSizeUsd}` : "Max trade size: not configured",
    risk ? `Allowed assets: ${risk.allowedAssets.join(", ")}` : "Allowed assets: not configured",
    risk ? `Allowed pairs: ${risk.allowedPairs.join(", ")}` : "Allowed pairs: not configured",
    risk ? `Max slippage: ${risk.maxSlippagePercent}%` : "Max slippage: not configured",
  ].join("\n");
}

function renderStateLine(state: OnboardingState): string {
  return `Current status: ${state.status}, step: ${state.step}`;
}

function assertSymbolAllowedForLiveTrading(state: OnboardingState, symbol: string): void {
  const risk = state.riskLimits;

  if (!risk) {
    throw new Error("Live trading is blocked until risk limits are configured");
  }

  const normalizedSymbol = normalizeSymbol(symbol);
  const allowedPairs = risk.allowedPairs.map(normalizeSymbol);

  if (!allowedPairs.includes(normalizedSymbol)) {
    throw new Error(
      `Live trading is blocked for ${normalizedSymbol}. Allowed pairs: ${risk.allowedPairs.join(", ")}`,
    );
  }

  const [base, quote] = normalizedSymbol.split("/");
  const allowedAssets = risk.allowedAssets.map((asset) => asset.toUpperCase());

  if (!allowedAssets.includes(base) || !allowedAssets.includes(quote)) {
    throw new Error(
      `Live trading is blocked for ${normalizedSymbol}. Allowed assets: ${risk.allowedAssets.join(", ")}`,
    );
  }
}

function assertTradeSizeAllowedForLiveTrading(
  state: OnboardingState,
  estimatedTradeSizeUsd: string,
): void {
  const risk = state.riskLimits;

  if (!risk) {
    throw new Error("Live trading is blocked until risk limits are configured");
  }

  const max = new Decimal(risk.maxTradeSizeUsd);
  const amount = new Decimal(estimatedTradeSizeUsd);

  if (max.gt(0) && amount.gt(max)) {
    throw new Error(
      `Live trading is blocked: estimated quote value ${amount.toString()} USD exceeds configured max trade size ${max.toString()} USD from onboarding risk limits. Use a quote amount at or below ${max.toString()} USD, or update the local risk limit before live trading.`,
    );
  }
}

function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

function createCexValidationAdapter(integration: ActiveCexIntegration): CexValidationAdapter {
  return new CcxtAdapter(createExchange(integration), integration);
}

function createDexValidationAdapter(setup: DexSetup): DexValidationAdapter {
  return new VaraWalletDexAdapter({
    network: setup.network,
    factory: setup.factory,
  });
}

function createDexDryRunAdapter(setup: DexSetup): DexDryRunAdapter {
  return new VaraWalletDexAdapter({
    network: setup.network,
    factory: setup.factory,
  });
}

function firstDexDryRunPair(allowedPairs: string[]): [string, string] {
  for (const pair of allowedPairs) {
    const parts = pair
      .split("/")
      .map(normalizeDexDryRunToken)
      .filter(Boolean);

    if (parts.length === 2 && parts[0] !== parts[1]) {
      return [parts[0], parts[1]];
    }
  }

  throw new Error("DEX dry-run requires at least one valid directed pair such as WUSDT/WVARA");
}

function normalizeDexDryRunToken(token: string): string {
  const trimmed = token.trim();
  return /^0x[0-9a-f]{64}$/i.test(trimmed)
    ? trimmed.toLowerCase()
    : trimmed.toUpperCase();
}

function normalizeDexSetup(setup: DexSetup): DexSetup {
  const factory = setup.factory.trim().toLowerCase();
  const account = setup.account.trim();

  if (setup.integration !== "rivrdex") {
    throw new Error('DEX integration must be "rivrdex"');
  }

  if (setup.network !== "mainnet" && setup.network !== "testnet" && setup.network !== "local") {
    throw new Error('DEX network must be "mainnet", "testnet", or "local"');
  }

  if (!/^0x[0-9a-f]{64}$/.test(factory)) {
    throw new Error("RivrDEX factory must be a 32-byte 0x-prefixed Vara program address");
  }

  if (!account || account.startsWith("-")) {
    throw new Error("A local vara-wallet account name is required for DEX trading");
  }

  return {
    integration: "rivrdex",
    network: setup.network,
    factory,
    account,
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nextReadyActions(state: OnboardingState): string {
  if (state.mode === "wallet_dex") {
    const setup = state.dexSetup;
    const connection = setup
      ? `--network ${setup.network} --factory ${setup.factory}`
      : "--network <network> --factory <factory-program-id>";

    return [
      "Next suggested actions:",
      `1. List pools: vara-agent dex-pairs ${connection}`,
      `2. Fetch a quote: vara-agent dex-quote --token-in WUSDT --token-out ${setup?.network === "testnet" ? "WTVARA" : "WVARA"} --amount 10 --units human ${connection}`,
      `3. Dry-run: vara-agent dex-swap --token-in WUSDT --token-out ${setup?.network === "testnet" ? "WTVARA" : "WVARA"} --amount 10 --units human --mode dry-run ${connection}`,
      "Live DEX swaps remain blocked unless the user explicitly requests one and passes --confirm.",
    ].join("\n");
  }

  if (state.mode === "instant_swap") {
    return [
      "Next suggested actions:",
      "1. Review the configured swap parameters.",
      "2. Fetch an Exolix quote after the Exolix adapter is added.",
      "3. Do not send funds until the deposit address, asset, network, memo/tag, and refund address are verified.",
    ].join("\n");
  }

  if (state.mode === "cex_exchange") {
    const integrations = getSelectedCexIntegrations(state);

    return [
      "Next suggested actions:",
      ...integrations.flatMap((provider) => [
        "",
        `${formatCexIntegration(provider)}:`,
        `- Check market: vara-agent check-market --provider ${provider} --symbol VARA/USDT`,
        `- Inspect order book: vara-agent orderbook --provider ${provider} --symbol VARA/USDT --limit 10`,
        `- Fetch ticker: vara-agent ticker --provider ${provider} --symbol VARA/USDT`,
        `- Dry-run any allowed pair: vara-agent buy --provider ${provider} --symbol VARA/USDT --quote-amount 10 --mode dry-run`,
      ]),
      "Live trading remains blocked unless the user explicitly requests a live trade.",
    ].join("\n");
  }

  return [
    "Next suggested actions:",
    "1. Fetch routes for the simulated trade:",
    "   vara-agent routes --side buy --asset VARA --quote USDT --amount 20",
    "2. Fetch market data from a selected exchange:",
    "   vara-agent ticker --provider mexc --symbol VARA/USDT",
    "3. Run simulated decisions only. No real funds are used in Paper Trading.",
  ].join("\n");
}

function cexEnvPrefix(integration: string): string {
  switch (integration) {
    case "mexc":
      return "MEXC";
    case "gateio":
      return "GATEIO";
    case "coinbase":
      return "COINBASE";
    case "cryptocom":
      return "CRYPTOCOM";
    default:
      return integration.toUpperCase();
  }
}

function isTradingMode(value: string): value is TradingMode {
  return (
    value === "paper_trading" ||
    value === "cex_exchange" ||
    value === "instant_swap" ||
    value === "wallet_dex"
  );
}

function isExolixExecutionMode(value: string): value is ExolixExecutionMode {
  return (
    value === "manual_deposit" ||
    value === "wallet_confirmation" ||
    value === "automated_wallet"
  );
}

function isCexIntegration(value: string): boolean {
  try {
    return parseActiveCexIntegrations(value).length > 0;
  } catch {
    return false;
  }
}

function parseActiveCexIntegrations(value: string): ActiveCexIntegration[] {
  const normalized = value.trim().toLowerCase();

  if (normalized === "both") {
    return ["mexc", "gateio"];
  }

  if (normalized === "all") {
    return ["mexc", "gateio", "coinbase"];
  }

  const integrations = normalized
    .split(",")
    .map((item) => normalizeActiveCexIntegration(item.trim()))
    .filter((item): item is ActiveCexIntegration => Boolean(item));

  if (integrations.length === 0) {
    throw new Error('CEX integration must be "mexc", "gateio", "coinbase", "both", "all", or a comma-separated list');
  }

  return uniqueActiveCexIntegrations(integrations);
}

function parseActiveCexIntegrationsOrEmpty(value: string | undefined): ActiveCexIntegration[] {
  if (!value) {
    return [];
  }

  try {
    return parseActiveCexIntegrations(value);
  } catch {
    return [];
  }
}

function normalizeActiveCexIntegration(value: string): ActiveCexIntegration | undefined {
  if (value === "mexc") {
    return "mexc";
  }

  if (value === "gateio" || value === "gate" || value === "gate.io") {
    return "gateio";
  }

  if (value === "coinbase" || value === "coinbaseadvanced" || value === "coinbase-advanced") {
    return "coinbase";
  }

  return undefined;
}

function uniqueActiveCexIntegrations(values: readonly string[]): ActiveCexIntegration[] {
  const result: ActiveCexIntegration[] = [];

  values.forEach((value) => {
    const normalized = normalizeActiveCexIntegration(value);

    if (normalized && !result.includes(normalized)) {
      result.push(normalized);
    }
  });

  return result;
}

function formatCexIntegration(integration: string): string {
  switch (integration) {
    case "mexc":
      return "MEXC";
    case "gateio":
      return "Gate.io";
    case "coinbase":
      return "Coinbase";
    default:
      return integration;
  }
}

export function credentialEnvSnippetLines(integrations: readonly ActiveCexIntegration[]): string[] {
  if (integrations.length === 0) {
    return ["- No active CEX exchange selected"];
  }

  return integrations.flatMap((integration) => {
    const prefix = cexEnvPrefix(integration);
    const label = formatCexIntegration(integration);
    const apiKeyLabel = integration === "mexc"
      ? `${label} API Key / Access Key`
      : integration === "coinbase"
        ? `${label} API Key name`
        : `${label} API Key`;

    return [
      `${prefix}_API_KEY=<paste ${apiKeyLabel} here>`,
      `${prefix}_API_SECRET=<paste ${label} Secret Key here>`,
    ];
  });
}

function isOnboardingStep(value: unknown): value is OnboardingStep {
  return (
    value === "welcome" ||
    value === "choose_mode" ||
    value === "choose_integration" ||
    value === "show_instructions" ||
    value === "select_execution_mode" ||
    value === "connect_credentials" ||
    value === "configure_trade_params" ||
    value === "configure_risk_limits" ||
    value === "validate_setup" ||
    value === "dry_run" ||
    value === "final_confirmation" ||
    value === "ready"
  );
}

function isAgentStatus(value: unknown): value is AgentStatus {
  return (
    value === "not_configured" ||
    value === "configured" ||
    value === "ready" ||
    value === "running" ||
    value === "paused" ||
    value === "error"
  );
}
