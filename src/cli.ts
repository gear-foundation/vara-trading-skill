#!/usr/bin/env node

import { Command } from "commander";
import { printError } from "./json.js";
import { routes } from "./commands/routes.js";
import { balance } from "./commands/balance.js";
import { checkMarket } from "./commands/checkMarket.js";
import { initConfig } from "./commands/initConfig.js";
import { installSkills } from "./commands/installSkills.js";
import { registerOnboardingCommand } from "./commands/onboarding.js";
import { orderbook } from "./commands/orderbook.js";
import { ticker } from "./commands/ticker.js";
import { buySpot } from "./commands/buy.js";
import { cancelOrder } from "./commands/cancelOrder.js";
import { limitBuySpot } from "./commands/limitBuy.js";
import { limitSellSpot } from "./commands/limitSell.js";
import { openOrders, orders } from "./commands/orders.js";
import { sellSpot } from "./commands/sell.js";
import { watchOrders } from "./commands/watch.js";
import { withdrawAsset, withdrawalCheck, withdrawalGuide } from "./commands/withdrawal.js";
import {
  dexPairs,
  dexPool,
  dexQuote,
  dexSwap,
  dexUnwrap,
  dexWrap,
} from "./commands/dex.js";
import type { CexProvider, ExecutionMode, TradeSide } from "./types.js";

const ACTIVE_CEX_PROVIDER_HELP = "mexc | gateio | coinbase";
const WITHDRAWAL_PROVIDER_HELP = "mexc | gateio";

const program = new Command();

program
  .name("vara-agent")
  .description("Local spot trading execution CLI")
  .version("0.1.4");

registerOnboardingCommand(program);

function addDexConnectionOptions(command: Command): Command {
  return command
    .option("--network <network>", "mainnet | testnet | local; falls back to VARA_DEX_NETWORK")
    .option(
      "--factory <address>",
      "RivrDEX factory; defaults to the known mainnet deployment or matching VARA_DEX_FACTORY",
    );
}

program
  .command("init-config")
  .description("Create the local ~/.vara-trading-agent/.env template")
  .option("--overwrite", "Overwrite an existing local config file")
  .action(async (options) => {
    try {
      await initConfig(options.overwrite === true);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("install-skills")
  .description("Install packaged skills into local agent skill directories")
  .option("--target <target>", "codex | agents | both", "both")
  .option("--overwrite", "Replace an existing installed vara-trading-skill directory")
  .action(async (options) => {
    try {
      await installSkills(options.target, options.overwrite === true);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("routes")
  .requiredOption("--side <side>", "buy or sell")
  .option("--asset <asset>", "base asset, e.g. VARA or USDC", "VARA")
  .requiredOption("--quote <quote>", "quote currency, e.g. USDT")
  .requiredOption("--amount <amount>", "quote amount")
  .action(async (options) => {
    try {
      routes(options.side as TradeSide, options.quote, options.amount, options.asset);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("check-market")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .action(async (options) => {
    try {
      await checkMarket(options.provider as CexProvider, options.symbol);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("balance")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .action(async (options) => {
    try {
      await balance(options.provider as CexProvider);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("ticker")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .action(async (options) => {
    try {
      await ticker(options.provider as CexProvider, options.symbol);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("orderbook")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .option("--limit <limit>", "number of price levels to return", "10")
  .action(async (options) => {
    try {
      await orderbook(options.provider as CexProvider, options.symbol, options.limit);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("orders")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .option("--symbols <symbols>", "comma-separated market symbols, e.g. VARA/USDT,USDC/USDT")
  .option("--limit <limit>", "maximum orders per symbol", "50")
  .action(async (options) => {
    try {
      await orders(options.provider as CexProvider, options.symbols, options.limit);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("open-orders")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .option("--symbols <symbols>", "comma-separated market symbols, e.g. VARA/USDT,USDC/USDT")
  .option("--limit <limit>", "maximum open orders per symbol", "50")
  .action(async (options) => {
    try {
      await openOrders(options.provider as CexProvider, options.symbols, options.limit);
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("watch")
  .description("Poll exchange orders and print order change events as JSON lines")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .option("--orders", "Watch order changes")
  .option("--symbols <symbols>", "comma-separated market symbols, e.g. VARA/USDT,USDC/USDT")
  .option("--interval <interval>", "poll interval, e.g. 30s, 5m, 1h", "5m")
  .option("--limit <limit>", "maximum recent orders per symbol", "50")
  .option("--order-id <id>", "track one exchange order id")
  .option("--stop-on-terminal", "stop after a filled or canceled order event")
  .option("--keep-running", "continue polling even if the tracked order becomes terminal")
  .option("--once", "Fetch one snapshot and exit")
  .option("--max-iterations <count>", "stop after this many polling iterations")
  .action(async (options) => {
    try {
      await watchOrders({
        provider: options.provider as CexProvider,
        orders: options.orders === true,
        symbols: options.symbols,
        interval: options.interval,
        limit: options.limit,
        orderId: options.orderId,
        once: options.once === true,
        maxIterations: options.maxIterations,
        stopOnTerminal: options.stopOnTerminal === true,
        keepRunning: options.keepRunning === true,
      });
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("cancel-order")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT")
  .requiredOption("--order-id <id>", "exchange order id")
  .requiredOption("--confirm", "Confirm cancelling this exact order id")
  .action(async (options) => {
    try {
      await cancelOrder(
        options.provider as CexProvider,
        options.symbol,
        options.orderId,
        options.confirm === true,
      );
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("withdrawal-guide")
  .requiredOption("--provider <provider>", WITHDRAWAL_PROVIDER_HELP)
  .option("--asset <asset>", "asset to withdraw, e.g. USDT or VARA")
  .option("--network <network>", "withdrawal network, e.g. TRC20, ERC20, VARA")
  .option("--amount <amount>", "amount to withdraw")
  .option("--address-confirmed", "Confirm the user will verify the destination address manually")
  .action((options) => {
    try {
      withdrawalGuide({
        provider: options.provider as CexProvider,
        asset: options.asset,
        network: options.network,
        amount: options.amount,
        addressConfirmed: options.addressConfirmed === true,
      });
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("withdrawal-check")
  .requiredOption("--provider <provider>", WITHDRAWAL_PROVIDER_HELP)
  .requiredOption("--asset <asset>", "asset to withdraw, e.g. USDT or VARA")
  .requiredOption("--amount <amount>", "amount to withdraw")
  .requiredOption("--address <address>", "destination address")
  .option("--network <network>", "withdrawal network, e.g. TRC20, ERC20, VARA")
  .option("--tag <tag>", "memo/tag if required by the destination")
  .option("--address-confirmed", "Confirm the user checked the destination address")
  .action(async (options) => {
    try {
      await withdrawalCheck({
        provider: options.provider as CexProvider,
        asset: options.asset,
        network: options.network,
        amount: options.amount,
        address: options.address,
        tag: options.tag,
        addressConfirmed: options.addressConfirmed === true,
      });
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("withdraw")
  .requiredOption("--provider <provider>", WITHDRAWAL_PROVIDER_HELP)
  .requiredOption("--asset <asset>", "asset to withdraw, e.g. USDT or VARA")
  .requiredOption("--amount <amount>", "amount to withdraw")
  .requiredOption("--address <address>", "destination address")
  .option("--network <network>", "withdrawal network, e.g. TRC20, ERC20, VARA")
  .option("--tag <tag>", "memo/tag if required by the destination")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .option("--address-confirmed", "Confirm the destination address was checked")
  .option("--confirm-withdrawal", "Confirm submitting a live withdrawal")
  .action(async (options) => {
    try {
      await withdrawAsset({
        provider: options.provider as CexProvider,
        asset: options.asset,
        network: options.network,
        amount: options.amount,
        address: options.address,
        tag: options.tag,
        mode: options.mode as ExecutionMode,
        addressConfirmed: options.addressConfirmed === true,
        confirmed: options.confirmWithdrawal === true,
      });
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

addDexConnectionOptions(
  program
    .command("dex-pairs")
    .description("List RivrDEX trading pairs through vara-wallet")
    .option("--limit <limit>", "maximum pairs to return", "50"),
).action(async (options) => {
  try {
    await dexPairs(options);
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
});

program
  .command("dex-wrap")
  .description("Wrap native VARA into WVARA through VftNativeExchange/Mint")
  .requiredOption("--amount <amount>", "native VARA value to attach")
  .option("--units <units>", "human | raw", "human")
  .option("--network <network>", "mainnet; falls back to VARA_DEX_NETWORK")
  .option("--idl <path>", "override the bundled verified WVARA Sails IDL")
  .option("--account <name>", "local vara-wallet account; falls back to VARA_DEX_ACCOUNT")
  .option("--estimated-value-usd <amount>", "optional higher risk value; WVARA/WUSDT derives it from a fresh quote")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .option("--confirm", "confirm attaching and sending this exact native VARA amount")
  .action(async (options) => {
    try {
      await dexWrap({
        ...options,
        confirmed: options.confirm === true,
      });
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("dex-unwrap")
  .description("Unwrap the full WVARA balance into native VARA through VftNativeExchange/BurnAll")
  .option("--network <network>", "mainnet; falls back to VARA_DEX_NETWORK")
  .option("--idl <path>", "override the bundled verified WVARA Sails IDL")
  .option("--account <name>", "local vara-wallet account; falls back to VARA_DEX_ACCOUNT")
  .option("--estimated-value-usd <amount>", "optional higher risk value; full WVARA balance is quoted through WUSDT")
  .option("--gas-limit <gas>", "optional fallback; live mode calculates gas automatically by default")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .option("--confirm", "confirm burning the full WVARA balance and returning native VARA")
  .action(async (options) => {
    try {
      await dexUnwrap({
        ...options,
        confirmed: options.confirm === true,
      });
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

addDexConnectionOptions(
  program
    .command("dex-pool")
    .description("Inspect one RivrDEX pool")
    .requiredOption("--token0 <token>", "token alias or 0x program address")
    .requiredOption("--token1 <token>", "token alias or 0x program address"),
).action(async (options) => {
  try {
    await dexPool(options);
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
});

addDexConnectionOptions(
  program
    .command("dex-quote")
    .description("Fetch a read-only RivrDEX quote")
    .requiredOption("--token-in <token>", "input token alias or 0x program address")
    .requiredOption("--token-out <token>", "output token alias or 0x program address")
    .requiredOption("--amount <amount>", "input amount, or output amount with --exact-out")
    .option("--units <units>", "human | raw", "human")
    .option("--exact-out", "quote the required input for an exact output"),
).action(async (options) => {
  try {
    await dexQuote(options);
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
});

addDexConnectionOptions(
  program
    .command("dex-swap")
    .description("Dry-run or execute an explicitly confirmed RivrDEX swap")
    .requiredOption("--token-in <token>", "input token alias or 0x program address")
    .requiredOption("--token-out <token>", "output token alias or 0x program address")
    .requiredOption("--amount <amount>", "input amount, or output amount with --exact-out")
    .option("--units <units>", "human | raw", "human")
    .option("--account <name>", "local vara-wallet account; falls back to VARA_DEX_ACCOUNT")
    .option("--slippage-bps <bps>", "slippage tolerance in basis points", "100")
    .option("--deadline <seconds>", "transaction deadline in seconds", "300")
    .option("--estimated-value-usd <amount>", "required only when neither quote side is USD-like; otherwise it can only raise the derived value")
    .option("--gas-limit <gas>", "override the reviewed Pair gas limit; known mainnet pairs default to 150000000000")
    .option("--skip-approve", "reuse only an exact verified pair allowance; CLI still verifies and cleans it up")
    .option("--voucher <id>", "optional Vara voucher id")
    .option("--exact-out", "swap for an exact output amount")
    .option("--mode <mode>", "dry-run or live", "dry-run")
    .option("--confirm", "confirm submitting this exact live on-chain swap"),
).action(async (options) => {
  try {
    await dexSwap({
      ...options,
      deadlineSeconds: options.deadline,
      confirmed: options.confirm === true,
    });
  } catch (error) {
    printError(error);
    process.exitCode = 1;
  }
});

program
  .command("buy")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .requiredOption("--quote-amount <amount>", "amount of quote currency to spend")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .action(async (options) => {
    try {
      await buySpot(
        options.provider as CexProvider,
        options.symbol,
        options.quoteAmount,
        options.mode as ExecutionMode,
      );
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("limit-buy")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .requiredOption("--quote-amount <amount>", "amount of quote currency to spend")
  .requiredOption("--price <price>", "limit price in quote currency")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .action(async (options) => {
    try {
      await limitBuySpot(
        options.provider as CexProvider,
        options.symbol,
        options.quoteAmount,
        options.price,
        options.mode as ExecutionMode,
      );
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("sell")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .requiredOption("--base-amount <amount>", "amount of base asset to sell")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .action(async (options) => {
    try {
      await sellSpot(
        options.provider as CexProvider,
        options.symbol,
        options.baseAmount,
        options.mode as ExecutionMode,
      );
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program
  .command("limit-sell")
  .requiredOption("--provider <provider>", ACTIVE_CEX_PROVIDER_HELP)
  .requiredOption("--symbol <symbol>", "market symbol, e.g. VARA/USDT or USDC/USDT")
  .requiredOption("--base-amount <amount>", "amount of base asset to sell")
  .requiredOption("--price <price>", "limit price in quote currency")
  .option("--mode <mode>", "dry-run or live", "dry-run")
  .action(async (options) => {
    try {
      await limitSellSpot(
        options.provider as CexProvider,
        options.symbol,
        options.baseAmount,
        options.price,
        options.mode as ExecutionMode,
      );
    } catch (error) {
      printError(error);
      process.exitCode = 1;
    }
  });

program.parseAsync();
