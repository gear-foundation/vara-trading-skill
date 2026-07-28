import { fileURLToPath } from "node:url";
import { Decimal } from "decimal.js";

import { getDexAccount, getDexFactory, getDexNetwork } from "../config.js";
import {
  VaraWalletDexAdapter,
  VaraWalletNativeWrapAdapter,
  type VaraWalletRunner,
} from "../dex/varaWalletAdapter.js";
import {
  getKnownRivrDexWrappedNative,
  getKnownRivrDexPair,
  getKnownRivrDexPairs,
  RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA,
  RIVRDEX_MAINNET_SWAP_GAS_LIMIT,
  RIVRDEX_MAINNET_VALUE_PER_GAS_RAW,
  RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA,
  RIVRDEX_MAINNET_WVARA,
} from "../dex/rivrdexDeployments.js";
import { printOk } from "../json.js";
import {
  assertDexLiveTradingReady,
  assertDexUnwrapReady,
  assertDexWrapReady,
} from "../onboarding.js";
import type { DexNetwork, DexUnits, ExecutionMode } from "../types.js";
import { resolveDryRun } from "./tradeUtils.js";

export type DexConnectionOptions = {
  network?: string;
  factory?: string;
};

export type DexQuoteOptions = DexConnectionOptions & {
  tokenIn: string;
  tokenOut: string;
  amount: string;
  units?: string;
  exactOut?: boolean;
};

export type DexSwapOptions = DexQuoteOptions & {
  account?: string;
  slippageBps?: string;
  deadlineSeconds?: string;
  estimatedValueUsd?: string;
  gasLimit?: string;
  skipApprove?: boolean;
  voucher?: string;
  mode?: ExecutionMode;
  confirmed: boolean;
};

export type DexWrapOptions = {
  network?: string;
  amount: string;
  units?: string;
  idl?: string;
  account?: string;
  estimatedValueUsd?: string;
  mode?: ExecutionMode;
  confirmed: boolean;
};

export type DexUnwrapOptions = {
  network?: string;
  idl?: string;
  account?: string;
  estimatedValueUsd?: string;
  gasLimit?: string;
  mode?: ExecutionMode;
  confirmed: boolean;
};

const BUNDLED_WVARA_IDL_PATH = fileURLToPath(
  new URL("../../skill-pack/assets/vft_vara.idl", import.meta.url),
);

const BUNDLED_RIVRDEX_PAIR_IDL_PATH = fileURLToPath(
  new URL("../../skill-pack/assets/rivrdex_pair.idl", import.meta.url),
);

export async function dexWrap(
  options: DexWrapOptions,
  runner?: VaraWalletRunner,
): Promise<void> {
  const network = resolveNetwork(options.network ?? getDexNetwork());
  const wrappedNative = getKnownRivrDexWrappedNative(network);

  if (!wrappedNative) {
    throw new Error(`No verified native VARA wrapper is configured for ${network}`);
  }

  const amount = positiveDecimal(options.amount, "amount");
  const units = resolveUnits(options.units);
  const idlPath = normalizeIdlPath(options.idl ?? BUNDLED_WVARA_IDL_PATH);
  const dryRun = resolveDryRun(options.mode);
  const adapter = new VaraWalletNativeWrapAdapter({
    network,
    program: wrappedNative.address,
    mintCall: wrappedNative.mintCall,
    burnAllCall: wrappedNative.burnAllCall,
    idlPath,
    runner,
  });

  if (dryRun) {
    const preview = await adapter.previewMint({ amount, units });
    printOk({
      action: "dex_wrap",
      provider: "rivrdex",
      mode: "dry-run",
      dry_run: true,
      network,
      program: wrappedNative.address,
      call: wrappedNative.mintCall,
      args: [],
      attached_value: amount,
      units,
      idl: idlPath,
      preview,
      message: "Dry run only. No account was selected, no VARA was transferred, and no message was submitted.",
    });
    return;
  }

  if (!options.confirmed) {
    throw new Error("Live VARA wrapping requires --confirm");
  }

  const account = normalizeAccount(options.account ?? getDexAccount());
  const connection = resolveConnection({ network });
  const dexAdapter = new VaraWalletDexAdapter({ ...connection, runner });
  const [quote, nativeBalanceResult] = await Promise.all([
    dexAdapter.quote({
      tokenIn: wrappedNative.symbol,
      tokenOut: "WUSDT",
      amount,
      units,
    }),
    dexAdapter.nativeBalance(account),
  ]);
  const estimate = resolveEstimatedValueUsd(
    wrappedNative.symbol,
    "WUSDT",
    quote,
    options.estimatedValueUsd,
  );
  const nativeBalance = nativeBalanceVara(nativeBalanceResult);
  const requiredNativeBalance = network === "mainnet"
    ? nativeAmountVara(amount, units).plus(
      RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA,
    )
    : undefined;

  if (requiredNativeBalance) {
    assertNativeBalance(nativeBalance, requiredNativeBalance, "native VARA wrap/swap workflow");
  }

  assertDexWrapReady({
    network,
    account,
    wrappedToken: wrappedNative.symbol,
    wrappedTokenAddress: wrappedNative.address,
    estimatedValueUsd: estimate.value,
  });

  const result = await adapter.mint({ account, amount, units });
  printOk({
    action: "dex_wrap",
    provider: "rivrdex",
    mode: "live",
    network,
    account,
    program: wrappedNative.address,
    call: wrappedNative.mintCall,
    args: [],
    attached_value: amount,
    units,
    estimated_value_usd: estimate.value,
    estimated_value_source: estimate.source,
    quote,
    native_balance_vara: nativeBalance.toString(),
    required_native_balance_vara: requiredNativeBalance?.toString(),
    idl: idlPath,
    result,
  });
}

export async function dexUnwrap(
  options: DexUnwrapOptions,
  runner?: VaraWalletRunner,
): Promise<void> {
  const network = resolveNetwork(options.network ?? getDexNetwork());
  const wrappedNative = getKnownRivrDexWrappedNative(network);

  if (!wrappedNative) {
    throw new Error(`No verified native VARA wrapper is configured for ${network}`);
  }

  const idlPath = normalizeIdlPath(options.idl ?? BUNDLED_WVARA_IDL_PATH);
  const dryRun = resolveDryRun(options.mode);
  const adapter = new VaraWalletNativeWrapAdapter({
    network,
    program: wrappedNative.address,
    mintCall: wrappedNative.mintCall,
    burnAllCall: wrappedNative.burnAllCall,
    idlPath,
    runner,
  });

  if (dryRun) {
    const preview = await adapter.previewBurnAll();
    printOk({
      action: "dex_unwrap",
      provider: "rivrdex",
      mode: "dry-run",
      dry_run: true,
      network,
      program: wrappedNative.address,
      call: wrappedNative.burnAllCall,
      args: [],
      idl: idlPath,
      gas: "auto in live mode",
      preview,
      message: "Dry run only. No account was selected, no WVARA was burned, and no message was submitted.",
    });
    return;
  }

  if (!options.confirmed) {
    throw new Error("Live WVARA unwrapping requires --confirm");
  }

  const account = normalizeAccount(options.account ?? getDexAccount());
  const connection = resolveConnection({ network });
  const dexAdapter = new VaraWalletDexAdapter({ ...connection, runner });
  const tokenBalanceResult = await dexAdapter.tokenBalance(account, wrappedNative.symbol);
  const wrappedBalance = tokenBalanceHuman(tokenBalanceResult, wrappedNative.symbol);

  if (wrappedBalance.lte(0)) {
    throw new Error(`Cannot unwrap: ${wrappedNative.symbol} balance is zero`);
  }

  const quote = await dexAdapter.quote({
    tokenIn: wrappedNative.symbol,
    tokenOut: "WUSDT",
    amount: wrappedBalance.toString(),
    units: "human",
  });
  const estimate = resolveEstimatedValueUsd(
    wrappedNative.symbol,
    "WUSDT",
    quote,
    options.estimatedValueUsd,
  );

  assertDexUnwrapReady({
    network,
    account,
    wrappedToken: wrappedNative.symbol,
    wrappedTokenAddress: wrappedNative.address,
    estimatedValueUsd: estimate.value,
  });

  const gasLimit = options.gasLimit
    ? positiveIntegerString(options.gasLimit, "gas-limit")
    : undefined;
  const result = await adapter.burnAll({ account, gasLimit });
  printOk({
    action: "dex_unwrap",
    provider: "rivrdex",
    mode: "live",
    execution: gasLimit ? "explicit_gas" : "auto_gas_estimation",
    network,
    account,
    program: wrappedNative.address,
    call: wrappedNative.burnAllCall,
    args: [],
    wrapped_balance: wrappedBalance.toString(),
    estimated_value_usd: estimate.value,
    estimated_value_source: estimate.source,
    quote,
    idl: idlPath,
    gas_limit: gasLimit,
    result,
  });
}

export async function dexPairs(
  options: DexConnectionOptions & { limit?: string },
  runner?: VaraWalletRunner,
): Promise<void> {
  const connection = resolveConnection(options);
  const limit = positiveInteger(options.limit ?? "50", "limit");
  const adapter = new VaraWalletDexAdapter({ ...connection, runner });
  const result = await adapter.pairs(limit);

  printOk({
    action: "dex_pairs",
    provider: "rivrdex",
    ...connection,
    knownPairs: getKnownRivrDexPairs(connection.network, connection.factory),
    result,
  });
}

export async function dexPool(
  options: DexConnectionOptions & { token0: string; token1: string },
  runner?: VaraWalletRunner,
): Promise<void> {
  const connection = resolveConnection(options);
  const token0 = normalizeToken(options.token0);
  const token1 = normalizeToken(options.token1);
  assertDistinctTokens(token0, token1);
  const adapter = new VaraWalletDexAdapter({ ...connection, runner });
  const result = await adapter.pool(token0, token1);

  printOk({
    action: "dex_pool",
    provider: "rivrdex",
    ...connection,
    token0,
    token1,
    pairAddress: knownPairAddress(connection, token0, token1),
    result,
  });
}

export async function dexQuote(
  options: DexQuoteOptions,
  runner?: VaraWalletRunner,
): Promise<void> {
  const input = normalizeQuoteInput(options);
  const adapter = new VaraWalletDexAdapter({ ...input.connection, runner });
  const result = await adapter.quote(input.quote);

  printOk({
    action: "dex_quote",
    provider: "rivrdex",
    ...input.connection,
    ...input.quote,
    pairAddress: knownPairAddress(
      input.connection,
      input.quote.tokenIn,
      input.quote.tokenOut,
    ),
    result,
  });
}

export async function dexSwap(
  options: DexSwapOptions,
  runner?: VaraWalletRunner,
): Promise<void> {
  const input = normalizeQuoteInput(options);
  const dryRun = resolveDryRun(options.mode);
  const slippageBps = nonNegativeInteger(options.slippageBps ?? "100", "slippage-bps");
  const deadlineSeconds = positiveInteger(options.deadlineSeconds ?? "300", "deadline");

  if (slippageBps > 5_000) {
    throw new Error("slippage-bps cannot exceed 5000 (50%), the vara-wallet limit");
  }

  if (deadlineSeconds > 86_400) {
    throw new Error("deadline cannot exceed 86400 seconds");
  }

  const adapter = new VaraWalletDexAdapter({ ...input.connection, runner });

  if (dryRun) {
    const quote = await adapter.quote(input.quote);
    printOk({
      action: "dex_swap",
      provider: "rivrdex",
      mode: "dry-run",
      dry_run: true,
      ...input.connection,
      ...input.quote,
      pairAddress: knownPairAddress(
        input.connection,
        input.quote.tokenIn,
        input.quote.tokenOut,
      ),
      slippage_bps: slippageBps,
      deadline_seconds: deadlineSeconds,
      quote,
      message: "Dry run only. No approval was sent and no swap was submitted.",
    });
    return;
  }

  if (!options.confirmed) {
    throw new Error("Live DEX swap requires --confirm");
  }

  const account = normalizeAccount(options.account ?? getDexAccount());
  const explicitGasLimit = options.gasLimit
    ? positiveIntegerString(options.gasLimit, "gas-limit")
    : undefined;
  const pairAddress = knownPairAddress(
    input.connection,
    input.quote.tokenIn,
    input.quote.tokenOut,
  );
  const pairGasLimit = explicitGasLimit ?? (
    input.connection.network === "mainnet" && pairAddress
      ? RIVRDEX_MAINNET_SWAP_GAS_LIMIT
      : undefined
  );
  const [quote, nativeBalanceResult] = await Promise.all([
    adapter.quote(input.quote),
    adapter.nativeBalance(account),
  ]);
  const estimate = resolveEstimatedValueUsd(
    input.quote.tokenIn,
    input.quote.tokenOut,
    quote,
    options.estimatedValueUsd,
  );
  const nativeBalance = nativeBalanceVara(nativeBalanceResult);
  const requiredNativeBalance = input.connection.network === "mainnet"
    ? mainnetSwapNativeBalanceRequirement(pairGasLimit)
    : undefined;

  if (requiredNativeBalance) {
    assertNativeBalance(nativeBalance, requiredNativeBalance, "RivrDEX swap");
  }

  assertDexLiveTradingReady({
    integration: "rivrdex",
    network: input.connection.network,
    factory: input.connection.factory,
    account,
    tokenIn: input.quote.tokenIn,
    tokenOut: input.quote.tokenOut,
    estimatedTradeSizeUsd: estimate.value,
    slippageBps,
  });

  if (pairGasLimit) {
    if (!pairAddress) {
      throw new Error(
        "Explicit-gas DEX swap requires a verified pair address from the deployment registry",
      );
    }

    const allowanceWorkflow = await executeDirectPairSwap({
      adapter,
      account,
      owner: ownerActorId(nativeBalanceResult),
      tokenIn: input.quote.tokenIn,
      pairAddress,
      quote,
      exactOut: input.quote.exactOut === true,
      slippageBps,
      deadlineSeconds,
      gasLimit: pairGasLimit,
      voucher: options.voucher,
      skipApprove: options.skipApprove === true,
    });

    printOk({
      action: "dex_swap",
      provider: "rivrdex",
      mode: "live",
      execution: "managed_exact_allowance_pair_call_with_explicit_gas",
      ...input.connection,
      account,
      ...input.quote,
      pairAddress,
      estimated_value_usd: estimate.value,
      estimated_value_source: estimate.source,
      native_balance_vara: nativeBalance.toString(),
      required_native_balance_vara: requiredNativeBalance?.toString(),
      slippage_bps: slippageBps,
      deadline_seconds: deadlineSeconds,
      gas_limit: pairGasLimit,
      quote,
      direct_call: allowanceWorkflow.directCall,
      allowance: allowanceWorkflow.allowance,
      result: allowanceWorkflow.swap,
    });
    return;
  }

  const result = await adapter.swap({
    ...input.quote,
    account,
    slippageBps,
    deadlineSeconds,
    skipApprove: options.skipApprove,
    voucher: options.voucher,
  });

  printOk({
    action: "dex_swap",
    provider: "rivrdex",
    mode: "live",
    ...input.connection,
    account,
    ...input.quote,
    pairAddress: knownPairAddress(
      input.connection,
      input.quote.tokenIn,
      input.quote.tokenOut,
    ),
    estimated_value_usd: estimate.value,
    estimated_value_source: estimate.source,
    native_balance_vara: nativeBalance.toString(),
    required_native_balance_vara: requiredNativeBalance?.toString(),
    slippage_bps: slippageBps,
    deadline_seconds: deadlineSeconds,
    quote,
    result,
  });
}

type DirectSwapCall = ReturnType<typeof buildDirectSwapCall>;

async function executeDirectPairSwap(input: {
  adapter: VaraWalletDexAdapter;
  account: string;
  owner: string;
  tokenIn: string;
  pairAddress: string;
  quote: unknown;
  exactOut: boolean;
  slippageBps: number;
  deadlineSeconds: number;
  gasLimit: string;
  voucher?: string;
  skipApprove: boolean;
}): Promise<{
  allowance: Record<string, unknown>;
  directCall: DirectSwapCall;
  swap: unknown;
}> {
  const initialAllowance = await readAllowanceRaw(
    input.adapter,
    input.tokenIn,
    input.owner,
    input.pairAddress,
  );
  const approvalAmount = directSwapApprovalAmount(
    input.quote,
    input.exactOut,
    input.slippageBps,
  );

  if (input.skipApprove && initialAllowance !== approvalAmount) {
    throw new Error(
      `--skip-approve requires an exact allowance of ${approvalAmount.toString()} raw units for the verified pair; current allowance is ${initialAllowance.toString()}`,
    );
  }

  let resetBeforeSwap: unknown;
  let approval: unknown;
  let directCall: DirectSwapCall | undefined;
  let swap: unknown;

  try {
    if (!input.skipApprove) {
      if (initialAllowance !== 0n) {
        resetBeforeSwap = await input.adapter.approve({
          account: input.account,
          token: input.tokenIn,
          spender: input.pairAddress,
          amount: "0",
          units: "raw",
          voucher: input.voucher,
        });
        await assertAllowanceEquals(input, 0n, "allowance reset before swap");
      }

      approval = await input.adapter.approve({
        account: input.account,
        token: input.tokenIn,
        spender: input.pairAddress,
        amount: approvalAmount.toString(),
        units: "raw",
        voucher: input.voucher,
      });
      await assertAllowanceEquals(input, approvalAmount, "exact swap approval");
    }

    const timestamp = await input.adapter.chainTimestamp();
    directCall = buildDirectSwapCall({
      quote: input.quote,
      exactOut: input.exactOut,
      slippageBps: input.slippageBps,
      deadlineSeconds: input.deadlineSeconds,
      timestamp,
    });
    swap = await input.adapter.swapWithGas({
      account: input.account,
      pairAddress: input.pairAddress,
      method: directCall.method,
      args: directCall.args,
      idlPath: BUNDLED_RIVRDEX_PAIR_IDL_PATH,
      gasLimit: input.gasLimit,
      voucher: input.voucher,
    });
  } catch (error) {
    try {
      await clearPairAllowance(input);
    } catch (cleanupError) {
      throw new Error(
        `RivrDEX Pair workflow failed: ${errorMessage(error)}. Allowance cleanup also failed: ${errorMessage(cleanupError)}`,
      );
    }

    throw new Error(
      `RivrDEX Pair workflow failed: ${errorMessage(error)}. Pair allowance was verified at zero after the failure.`,
    );
  }

  let cleanup: Awaited<ReturnType<typeof clearPairAllowance>>;

  try {
    cleanup = await clearPairAllowance(input);
  } catch (cleanupError) {
    throw new Error(
      `RivrDEX Pair swap returned successfully, but allowance cleanup failed: ${errorMessage(cleanupError)}. Verify the swap result and revoke the pair allowance before continuing.`,
    );
  }

  if (!directCall) {
    throw new Error("RivrDEX Pair workflow did not build a direct call");
  }

  return {
    allowance: {
      owner: input.owner,
      spender: input.pairAddress,
      approval_amount_raw: approvalAmount.toString(),
      initial_allowance_raw: initialAllowance.toString(),
      reused_exact_allowance: input.skipApprove,
      reset_before_swap: resetBeforeSwap,
      approval,
      cleanup: cleanup.transaction,
      final_allowance_raw: cleanup.finalAllowance.toString(),
    },
    directCall,
    swap,
  };
}

async function assertAllowanceEquals(
  input: Pick<Parameters<typeof executeDirectPairSwap>[0], "adapter" | "tokenIn" | "owner" | "pairAddress">,
  expected: bigint,
  label: string,
): Promise<void> {
  const actual = await readAllowanceRaw(
    input.adapter,
    input.tokenIn,
    input.owner,
    input.pairAddress,
  );

  if (actual !== expected) {
    throw new Error(
      `${label} verification failed: expected ${expected.toString()} raw units, got ${actual.toString()}`,
    );
  }
}

async function clearPairAllowance(input: {
  adapter: VaraWalletDexAdapter;
  account: string;
  owner: string;
  tokenIn: string;
  pairAddress: string;
  voucher?: string;
}): Promise<{ transaction?: unknown; finalAllowance: bigint }> {
  const current = await readAllowanceRaw(
    input.adapter,
    input.tokenIn,
    input.owner,
    input.pairAddress,
  );

  if (current === 0n) {
    return { finalAllowance: 0n };
  }

  const transaction = await input.adapter.approve({
    account: input.account,
    token: input.tokenIn,
    spender: input.pairAddress,
    amount: "0",
    units: "raw",
    voucher: input.voucher,
  });
  await assertAllowanceEquals(input, 0n, "allowance cleanup");

  return { transaction, finalAllowance: 0n };
}

async function readAllowanceRaw(
  adapter: VaraWalletDexAdapter,
  token: string,
  owner: string,
  spender: string,
): Promise<bigint> {
  const result = objectValue(
    await adapter.allowance(token, owner, spender),
    "VFT allowance",
  );
  const value = result.allowanceRaw ?? result.allowance;

  try {
    const allowance = BigInt(String(value));

    if (allowance < 0n) {
      throw new Error();
    }

    return allowance;
  } catch {
    throw new Error("VFT allowance response must contain a non-negative raw integer");
  }
}

function normalizeQuoteInput(options: DexQuoteOptions): {
  connection: { network: DexNetwork; factory: string };
  quote: {
    tokenIn: string;
    tokenOut: string;
    amount: string;
    units: DexUnits;
    exactOut: boolean;
  };
} {
  const tokenIn = normalizeToken(options.tokenIn);
  const tokenOut = normalizeToken(options.tokenOut);
  assertDistinctTokens(tokenIn, tokenOut);

  return {
    connection: resolveConnection(options),
    quote: {
      tokenIn,
      tokenOut,
      amount: positiveDecimal(options.amount, "amount"),
      units: resolveUnits(options.units),
      exactOut: options.exactOut === true,
    },
  };
}

function resolveConnection(options: DexConnectionOptions): {
  network: DexNetwork;
  factory: string;
} {
  const network = resolveNetwork(options.network ?? getDexNetwork());

  return {
    network,
    factory: normalizeFactory(options.factory ?? getDexFactory(network)),
  };
}

function resolveNetwork(value: string): DexNetwork {
  if (value === "mainnet" || value === "testnet" || value === "local") {
    return value;
  }

  throw new Error('DEX network must be "mainnet", "testnet", or "local"');
}

function resolveUnits(value?: string): DexUnits {
  const units = value ?? "human";

  if (units === "human" || units === "raw") {
    return units;
  }

  throw new Error('DEX units must be "human" or "raw"');
}

function normalizeIdlPath(value: string): string {
  const normalized = value.trim();

  if (!normalized || normalized.startsWith("-")) {
    throw new Error("The verified WVARA IDL path is invalid");
  }

  return normalized;
}

function normalizeFactory(value?: string): string {
  if (!value) {
    throw new Error(
      "RivrDEX factory is required for this network. Pass --factory or set VARA_DEX_FACTORY for the matching VARA_DEX_NETWORK.",
    );
  }

  const normalized = value.toLowerCase();

  if (!/^0x[0-9a-f]{64}$/.test(normalized)) {
    throw new Error("RivrDEX factory must be a 32-byte 0x-prefixed Vara program address");
  }

  return normalized;
}

function knownPairAddress(
  connection: { network: DexNetwork; factory: string },
  tokenA: string,
  tokenB: string,
): string | undefined {
  return getKnownRivrDexPair(
    connection.network,
    connection.factory,
    tokenA,
    tokenB,
  )?.address;
}

function normalizeToken(value: string): string {
  const normalized = value.trim();

  if (/^0x[0-9a-fA-F]{64}$/.test(normalized)) {
    return normalized.toLowerCase();
  }

  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(normalized)) {
    throw new Error(`Invalid DEX token alias or address: ${value}`);
  }

  const alias = normalized.toUpperCase();

  if (alias === "VARA") {
    throw new Error(
      `Native VARA cannot be passed directly to RivrDEX. On mainnet, run the separate dex-wrap command to mint WVARA (${RIVRDEX_MAINNET_WVARA}); use WTVARA on testnet.`,
    );
  }

  if (alias === "USDT" || alias === "USDC") {
    return `W${alias}`;
  }

  return alias;
}

function normalizeAccount(value?: string): string {
  const normalized = value?.trim();

  if (!normalized || normalized.startsWith("-")) {
    throw new Error(
      "Live DEX operation requires a local vara-wallet account via --account or VARA_DEX_ACCOUNT",
    );
  }

  return normalized;
}

function assertDistinctTokens(tokenIn: string, tokenOut: string): void {
  if (tokenIn === tokenOut) {
    throw new Error("DEX input and output tokens must differ");
  }
}

function positiveDecimal(value: string, name: string): string {
  let parsed: Decimal;

  try {
    parsed = new Decimal(value);
  } catch {
    throw new Error(`${name} must be a valid decimal number`);
  }

  if (!parsed.isFinite() || parsed.lte(0)) {
    throw new Error(`${name} must be greater than zero`);
  }

  return parsed.toString();
}

function positiveInteger(value: string, name: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }

  return parsed;
}

function positiveIntegerString(value: string, name: string): string {
  try {
    const parsed = BigInt(value);

    if (parsed <= 0n) {
      throw new Error();
    }

    return parsed.toString();
  } catch {
    throw new Error(`${name} must be a positive integer`);
  }
}

function buildDirectSwapCall(input: {
  quote: unknown;
  exactOut: boolean;
  slippageBps: number;
  deadlineSeconds: number;
  timestamp: unknown;
}): {
  method: "SwapExactTokensForTokens" | "SwapTokensForExactTokens";
  args: readonly [string, string, boolean, string];
} {
  const quote = objectValue(input.quote, "DEX quote");
  const amountIn = positiveBigIntField(quote, "amountIn");
  const amountOut = positiveBigIntField(quote, "amountOut");
  const direction = directionField(quote.direction);
  const timestamp = objectValue(input.timestamp, "chain timestamp");
  const nowMs = positiveBigIntValue(timestamp.result, "chain timestamp result");
  const deadline = nowMs + BigInt(input.deadlineSeconds) * 1_000n;
  const basisPoints = 10_000n;
  const slippage = BigInt(input.slippageBps);

  if (input.exactOut) {
    const amountInMax = directSwapApprovalAmount(
      input.quote,
      true,
      input.slippageBps,
    );

    return {
      method: "SwapTokensForExactTokens",
      args: [amountOut.toString(), amountInMax.toString(), direction, deadline.toString()],
    };
  }

  const amountOutMin = amountOut * (basisPoints - slippage) / basisPoints;

  return {
    method: "SwapExactTokensForTokens",
    args: [amountIn.toString(), amountOutMin.toString(), direction, deadline.toString()],
  };
}

function directSwapApprovalAmount(
  quoteResult: unknown,
  exactOut: boolean,
  slippageBps: number,
): bigint {
  const quote = objectValue(quoteResult, "DEX quote");
  const amountIn = positiveBigIntField(quote, "amountIn");

  if (!exactOut) {
    return amountIn;
  }

  const basisPoints = 10_000n;
  const slippage = BigInt(slippageBps);
  return (amountIn * (basisPoints + slippage) + basisPoints - 1n) / basisPoints;
}

function objectValue(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} returned an invalid response`);
  }

  return value as Record<string, unknown>;
}

function positiveBigIntField(record: Record<string, unknown>, field: string): bigint {
  return positiveBigIntValue(record[field], `DEX quote ${field}`);
}

function positiveBigIntValue(value: unknown, label: string): bigint {
  try {
    const parsed = BigInt(String(value));

    if (parsed <= 0n) {
      throw new Error();
    }

    return parsed;
  } catch {
    throw new Error(`${label} must be a positive integer`);
  }
}

function directionField(value: unknown): boolean {
  if (value === "token0→token1") {
    return true;
  }

  if (value === "token1→token0") {
    return false;
  }

  throw new Error("DEX quote returned an unknown token direction");
}

function nonNegativeInteger(value: string, name: string): number {
  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }

  return parsed;
}

export function resolveEstimatedValueUsd(
  tokenIn: string,
  tokenOut: string,
  quoteResult: unknown,
  explicitValue?: string,
): { value: string; source: "fresh_quote" | "higher_explicit" | "explicit" } {
  const quote = objectValue(quoteResult, "DEX quote");
  const quoteTokenIn = String(quote.tokenInSymbol ?? tokenIn).toUpperCase();
  const quoteTokenOut = String(quote.tokenOutSymbol ?? tokenOut).toUpperCase();
  let quoteValue: Decimal | undefined;

  if (isUsdLike(quoteTokenIn)) {
    quoteValue = positiveDecimalValue(quote.amountInFormatted, "DEX quote amountInFormatted");
  } else if (isUsdLike(quoteTokenOut)) {
    quoteValue = positiveDecimalValue(quote.amountOutFormatted, "DEX quote amountOutFormatted");
  }

  const explicit = explicitValue
    ? new Decimal(positiveDecimal(explicitValue, "estimated-value-usd"))
    : undefined;

  if (quoteValue) {
    return {
      value: Decimal.max(quoteValue, explicit ?? quoteValue).toString(),
      source: explicit?.gt(quoteValue) ? "higher_explicit" : "fresh_quote",
    };
  }

  if (explicit) {
    return { value: explicit.toString(), source: "explicit" };
  }

  throw new Error(
    "Live DEX operation requires --estimated-value-usd only when neither side is USD-like; WUSDT/WUSDC trades derive it from the fresh quote.",
  );
}

function isUsdLike(token: string): boolean {
  return ["USD", "USDT", "USDC", "WUSDT", "WUSDC"].includes(token);
}

function positiveDecimalValue(value: unknown, label: string): Decimal {
  try {
    const parsed = new Decimal(String(value));

    if (!parsed.isFinite() || parsed.lte(0)) {
      throw new Error();
    }

    return parsed;
  } catch {
    throw new Error(`${label} must be a positive decimal number`);
  }
}

function nativeBalanceVara(result: unknown): Decimal {
  const balance = objectValue(result, "native VARA balance");
  return nonNegativeDecimalValue(balance.balance, "native VARA balance");
}

function ownerActorId(result: unknown): string {
  const balance = objectValue(result, "native VARA balance");
  const address = String(balance.address ?? "").toLowerCase();

  if (!/^0x[0-9a-f]{64}$/.test(address)) {
    throw new Error(
      "Native VARA balance response must contain the 32-byte .address ActorId required for allowance checks",
    );
  }

  return address;
}

function tokenBalanceHuman(result: unknown, token: string): Decimal {
  const balance = objectValue(result, `${token} balance`);
  return nonNegativeDecimalValue(balance.balance, `${token} balance`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nonNegativeDecimalValue(value: unknown, label: string): Decimal {
  try {
    const parsed = new Decimal(String(value));

    if (!parsed.isFinite() || parsed.lt(0)) {
      throw new Error();
    }

    return parsed;
  } catch {
    throw new Error(`${label} must be a non-negative decimal number`);
  }
}

function nativeAmountVara(amount: string, units: DexUnits): Decimal {
  const parsed = new Decimal(amount);
  return units === "raw" ? parsed.div("1000000000000") : parsed;
}

function mainnetSwapNativeBalanceRequirement(gasLimit?: string): Decimal {
  const fixedMinimum = new Decimal(RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA);

  if (!gasLimit) {
    return fixedMinimum;
  }

  const gasReserve = new Decimal(gasLimit)
    .mul(RIVRDEX_MAINNET_VALUE_PER_GAS_RAW)
    .div("1000000000000");

  // Preserve the 1 VARA existential deposit plus 1 VARA fee headroom.
  return Decimal.max(fixedMinimum, gasReserve.plus(2));
}

function assertNativeBalance(
  actual: Decimal,
  required: Decimal,
  operation: string,
): void {
  if (actual.lt(required)) {
    throw new Error(
      `Insufficient native VARA for ${operation}: ${actual.toString()} available, at least ${required.toString()} required`,
    );
  }
}
