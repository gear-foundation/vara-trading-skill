import { execFile } from "node:child_process";

import type { DexNetwork, DexUnits } from "../types.js";

export type VaraWalletRunner = (args: string[]) => Promise<unknown>;

export type DexAdapterOptions = {
  network: DexNetwork;
  factory: string;
  runner?: VaraWalletRunner;
};

export type DexQuoteInput = {
  tokenIn: string;
  tokenOut: string;
  amount: string;
  units: DexUnits;
  exactOut?: boolean;
};

export type DexSwapInput = DexQuoteInput & {
  account: string;
  slippageBps: number;
  deadlineSeconds: number;
  skipApprove?: boolean;
  voucher?: string;
};

export type DexDirectSwapInput = {
  account: string;
  pairAddress: string;
  method: "SwapExactTokensForTokens" | "SwapTokensForExactTokens";
  args: readonly [string, string, boolean, string];
  idlPath: string;
  gasLimit: string;
  voucher?: string;
};

export type DexApproveInput = {
  account: string;
  token: string;
  spender: string;
  amount: string;
  units: DexUnits;
  voucher?: string;
};

export type NativeWrapAdapterOptions = {
  network: DexNetwork;
  program: string;
  mintCall: string;
  burnAllCall: string;
  idlPath: string;
  runner?: VaraWalletRunner;
};

export type NativeWrapInput = {
  amount: string;
  units: DexUnits;
};

export type NativeWrapLiveInput = NativeWrapInput & {
  account: string;
};

export type NativeUnwrapLiveInput = {
  account: string;
  gasLimit?: string;
};

const MIN_VARAWALLET_VERSION = [0, 20, 3] as const;

export class VaraWalletDexAdapter {
  private readonly runner: VaraWalletRunner;

  constructor(private readonly options: DexAdapterOptions) {
    this.runner = options.runner ?? runVaraWallet;
  }

  async pairs(limit = 50): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "dex",
      "pairs",
      "--factory",
      this.options.factory,
      "--limit",
      String(limit),
    ]);
  }

  async pool(token0: string, token1: string): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "dex",
      "pool",
      token0,
      token1,
      "--factory",
      this.options.factory,
    ]);
  }

  async quote(input: DexQuoteInput): Promise<unknown> {
    const args = [
      "--network",
      this.options.network,
      "dex",
      "quote",
      input.tokenIn,
      input.tokenOut,
      input.amount,
      "--factory",
      this.options.factory,
      "--units",
      input.units,
    ];

    if (input.exactOut) {
      args.push("--reverse");
    }

    return await this.runner(args);
  }

  async chainTimestamp(): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "query",
      "timestamp",
      "now",
    ]);
  }

  async nativeBalance(account: string): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "--account",
      account,
      "balance",
    ]);
  }

  async tokenBalance(account: string, token: string): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "--account",
      account,
      "vft",
      "balance",
      token,
    ]);
  }

  async allowance(token: string, owner: string, spender: string): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "vft",
      "allowance",
      token,
      owner,
      spender,
    ]);
  }

  async approve(input: DexApproveInput): Promise<unknown> {
    const args = [
      "--network",
      this.options.network,
      "--account",
      input.account,
      "vft",
      "approve",
      input.token,
      input.spender,
      input.amount,
      "--units",
      input.units,
    ];

    if (input.voucher) {
      args.push("--voucher", input.voucher);
    }

    return await this.runner(args);
  }

  async swap(input: DexSwapInput): Promise<unknown> {
    const args = [
      "--network",
      this.options.network,
      "--account",
      input.account,
      "dex",
      "swap",
      input.tokenIn,
      input.tokenOut,
      input.amount,
      "--factory",
      this.options.factory,
      "--units",
      input.units,
      "--slippage",
      String(input.slippageBps),
      "--deadline",
      String(input.deadlineSeconds),
    ];

    if (input.exactOut) {
      args.push("--exact-out");
    }

    if (input.skipApprove) {
      args.push("--skip-approve");
    }

    if (input.voucher) {
      args.push("--voucher", input.voucher);
    }

    return await this.runner(args);
  }

  async swapWithGas(input: DexDirectSwapInput): Promise<unknown> {
    const args = [
      "--network",
      this.options.network,
      "--account",
      input.account,
      "call",
      input.pairAddress,
      `Pair/${input.method}`,
      "--args",
      JSON.stringify(input.args),
      "--idl",
      input.idlPath,
      "--gas-limit",
      input.gasLimit,
    ];

    if (input.voucher) {
      args.push("--voucher", input.voucher);
    }

    return await this.runner(args);
  }

  async validateSetup(account: string): Promise<{
    version: string;
    account: string;
    pairs: unknown;
  }> {
    const versionOutput = await this.runner(["--version"]);
    const version = String(versionOutput).trim();
    assertMinimumVersion(version);

    const wallets = await this.runner(["wallet", "list"]);

    if (!containsWalletAccount(wallets, account)) {
      throw new Error(
        `Vara wallet account "${account}" was not found. Create or import it locally with vara-wallet wallet create/import.`,
      );
    }

    const pairs = await this.pairs(1);

    return { version, account, pairs };
  }
}

export class VaraWalletNativeWrapAdapter {
  private readonly runner: VaraWalletRunner;

  constructor(private readonly options: NativeWrapAdapterOptions) {
    this.runner = options.runner ?? runVaraWallet;
  }

  async previewMint(input: NativeWrapInput): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "call",
      this.options.program,
      this.options.mintCall,
      "--args",
      "[]",
      "--value",
      input.amount,
      "--units",
      input.units,
      "--idl",
      this.options.idlPath,
      "--dry-run",
    ]);
  }

  async mint(input: NativeWrapLiveInput): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "--account",
      input.account,
      "call",
      this.options.program,
      this.options.mintCall,
      "--args",
      "[]",
      "--value",
      input.amount,
      "--units",
      input.units,
      "--idl",
      this.options.idlPath,
    ]);
  }

  async previewBurnAll(): Promise<unknown> {
    return await this.runner([
      "--network",
      this.options.network,
      "call",
      this.options.program,
      this.options.burnAllCall,
      "--args",
      "[]",
      "--idl",
      this.options.idlPath,
      "--dry-run",
    ]);
  }

  async burnAll(input: NativeUnwrapLiveInput): Promise<unknown> {
    const args = [
      "--network",
      this.options.network,
      "--account",
      input.account,
      "call",
      this.options.program,
      this.options.burnAllCall,
      "--args",
      "[]",
      "--idl",
      this.options.idlPath,
    ];

    if (input.gasLimit) {
      args.push("--gas-limit", input.gasLimit);
    }

    return await this.runner(args);
  }
}

export async function runVaraWallet(args: string[]): Promise<unknown> {
  const { stdout } = await execFileOutput("vara-wallet", args);
  const trimmed = stdout.trim();

  if (!trimmed) {
    throw new Error("vara-wallet returned an empty response");
  }

  try {
    return JSON.parse(trimmed) as unknown;
  } catch {
    return trimmed;
  }
}

function execFileOutput(
  file: string,
  args: string[],
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) {
          resolve({ stdout, stderr });
          return;
        }

        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
          reject(
            new Error(
              "vara-wallet is not installed. Install vara-wallet >= 0.20.3 before using DEX commands.",
            ),
          );
          return;
        }

        const detail = parseErrorMessage(stderr || stdout);
        reject(new Error(`vara-wallet command failed: ${detail || error.message}`));
      },
    );
  });
}

function parseErrorMessage(output: string): string {
  const trimmed = output.trim();

  if (!trimmed) {
    return "";
  }

  try {
    const parsed = JSON.parse(trimmed) as { error?: unknown; message?: unknown };
    return String(parsed.error ?? parsed.message ?? trimmed);
  } catch {
    return trimmed;
  }
}

function assertMinimumVersion(version: string): void {
  const match = version.match(/(\d+)\.(\d+)\.(\d+)/);

  if (!match) {
    throw new Error(`Cannot parse vara-wallet version: ${version}`);
  }

  const actual = match.slice(1, 4).map(Number);

  for (let index = 0; index < MIN_VARAWALLET_VERSION.length; index += 1) {
    if (actual[index] > MIN_VARAWALLET_VERSION[index]) {
      return;
    }

    if (actual[index] < MIN_VARAWALLET_VERSION[index]) {
      throw new Error(
        `vara-wallet >= ${MIN_VARAWALLET_VERSION.join(".")} is required for RivrDEX; found ${version}`,
      );
    }
  }
}

function containsWalletAccount(value: unknown, account: string): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => containsWalletAccount(item, account));
  }

  if (!value || typeof value !== "object") {
    return false;
  }

  const record = value as Record<string, unknown>;

  if (record.name === account) {
    return true;
  }

  return Object.values(record).some((item) => containsWalletAccount(item, account));
}
