import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { getDexFactory } from "../config.js";
import {
  RIVRDEX_MAINNET_FACTORY,
  RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA,
  RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA,
  RIVRDEX_MAINNET_WVARA,
} from "../dex/rivrdexDeployments.js";

import {
  acceptRiskWarning,
  chooseIntegration,
  chooseTradingMode,
  completeDryRun,
  configureDexSetup,
  configureExolixSetup,
  configurePaperTrading,
  configureRiskLimits,
  credentialEnvSnippetLines,
  confirmChecklist,
  finalConfirmOnboarding,
  getCexSetupInstructionLines,
  getSelectedCexIntegrations,
  formatCexIntegrationList,
  markCredentialsConfigured,
  readOnboardingState,
  resetOnboarding,
  selectExolixExecutionMode,
  validateOnboardingSetup,
  type RiskLimits,
} from "../onboarding.js";

type MenuOption<T extends string> = {
  label: string;
  value: T;
};

export async function runInteractiveOnboarding(): Promise<void> {
  const rl = createInterface({ input, output });

  try {
    const current = readOnboardingState();

    if (current.step !== "welcome" || current.status !== "not_configured") {
      console.log("Existing onboarding state found.");
      console.log(`Current step: ${current.step}`);
      console.log(`Current status: ${current.status}`);
      console.log(`Selected mode: ${current.mode ?? "not selected"}`);
      console.log(`Selected exchange(s): ${formatCexIntegrationList(getSelectedCexIntegrations(current))}`);
      console.log("");

      const choice = await choose(rl, "Continue or restart?", [
        { label: "Continue from current state", value: "continue" },
        { label: "Restart from Step 0", value: "restart" },
        { label: "Cancel", value: "cancel" },
      ]);

      if (choice === "cancel") {
        console.log("Onboarding cancelled.");
        return;
      }

      if (choice === "restart") {
        await resetOnboarding();
      }
    } else {
      await resetOnboarding();
    }

    await resumeWizard(rl);
  } catch (error) {
    if (error instanceof OnboardingCancelled) {
      console.log("Onboarding cancelled.");
      return;
    }

    throw error;
  } finally {
    rl.close();
  }
}

async function resumeWizard(rl: ReturnType<typeof createInterface>): Promise<void> {
  const state = readOnboardingState();

  switch (state.step) {
    case "welcome":
      await runWelcomeStep(rl);
      return await resumeWizard(rl);
    case "choose_mode":
      return await runChooseModeStep(rl);
    case "choose_integration":
      return state.mode === "cex_exchange"
        ? await runCexFlow(rl)
        : state.mode === "wallet_dex"
          ? await runDexFlow(rl)
          : await runExolixFlow(rl);
    case "show_instructions":
      if (state.mode === "paper_trading") {
        return await runPaperFlow(rl);
      }

      return state.mode === "cex_exchange"
        ? await runCexAfterIntegration(rl)
        : state.mode === "wallet_dex"
          ? await runDexAfterIntegration(rl)
          : await runExolixAfterIntegration(rl);
    case "select_execution_mode":
      return await runExolixExecutionAndParams(rl);
    case "connect_credentials":
      return await runCexCredentialsAndBeyond(rl);
    case "configure_trade_params":
      return state.mode === "instant_swap"
        ? await runExolixParams(rl)
        : state.mode === "wallet_dex"
          ? await runDexSetup(rl)
          : await runPaperFlow(rl);
    case "configure_risk_limits":
      await configureRisk(rl);
      return await resumeWizard(rl);
    case "validate_setup":
      await validateAndDryRun(rl);
      return await finalConfirm(rl);
    case "dry_run":
      await runDryRunOnly(rl);
      return await finalConfirm(rl);
    case "final_confirmation":
      return await finalConfirm(rl);
    case "ready":
      return printReady();
  }
}

async function runWelcomeStep(rl: ReturnType<typeof createInterface>): Promise<void> {
  printWelcome();
  console.log("");

  await choose(rl, "Step 0 - continue?", [
    { label: "I understand", value: "understand" },
    { label: "Cancel", value: "cancel" },
  ]).then(async (choice) => {
    if (choice === "cancel") {
      throw new OnboardingCancelled();
    }

    await acceptRiskWarning();
  });
}

async function runChooseModeStep(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printChooseMode();

  const mode = await choose(rl, "Choose trading mode", [
    { label: "Exchange Trading - MEXC / Gate.io / Coinbase", value: "cex_exchange" },
    { label: "Paper Trading - planned for later", value: "paper_trading" },
    { label: "Instant Swap Provider - planned for later", value: "instant_swap" },
    { label: "Wallet / DEX Trading - RivrDEX on Vara", value: "wallet_dex" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (mode === "cancel") {
    throw new OnboardingCancelled();
  }

  await chooseTradingMode(mode);

  if (mode === "paper_trading") {
    await runPaperFlow(rl);
  } else if (mode === "cex_exchange") {
    await runCexFlow(rl);
  } else if (mode === "wallet_dex") {
    await runDexFlow(rl);
  } else {
    await runExolixFlow(rl);
  }
}

async function runDexFlow(rl: ReturnType<typeof createInterface>): Promise<void> {
  await chooseIntegration("rivrdex");
  await runDexAfterIntegration(rl);
}

async function runDexAfterIntegration(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printDexInstructions();

  const checklist = await choose(rl, "Confirm RivrDEX safety checklist", [
    { label: "All checklist items are true", value: "confirm" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (checklist === "cancel") {
    throw new OnboardingCancelled();
  }

  await confirmChecklist();
  await runDexSetup(rl);
}

async function runDexSetup(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printDexSetup();

  const network = await choose(rl, "Vara network", [
    { label: "Mainnet", value: "mainnet" },
    { label: "Testnet", value: "testnet" },
    { label: "Local", value: "local" },
  ]);
  const defaultFactory = getDexFactory(network);
  const factory = defaultFactory
    ? await askText(rl, "Verified RivrDEX factory program address", defaultFactory)
    : await askRequiredText(rl, "Verified RivrDEX factory program address");
  const account = await askText(rl, "Local vara-wallet account name", "dex-agent");

  await configureDexSetup({
    integration: "rivrdex",
    network,
    factory,
    account,
  });

  await configureRisk(rl);

  try {
    await validateAndDryRun(rl);
  } catch (error) {
    console.log("");
    console.log(error instanceof Error ? error.message : String(error));
    console.log("Verify vara-wallet, the local account, network connectivity, and factory address, then run onboarding again.");
    return;
  }

  await finalConfirm(rl);
}

async function runPaperFlow(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printPaperSetup();

  const startingVirtualBalance = await askNumber(rl, "Starting virtual balance", 10000);
  const baseCurrency = await askText(rl, "Base currency", "USDT");
  const allowedAssets = csv(await askText(rl, "Allowed assets", "VARA,ETH,BTC,USDT"));
  const strategyType = await askText(rl, "Strategy type", "spot_simulation");
  const timeframe = await askText(rl, "Timeframe", "1h");

  await configurePaperTrading({
    startingVirtualBalance,
    baseCurrency: baseCurrency.toUpperCase(),
    allowedAssets,
    strategyType,
    timeframe,
  });

  await configureRisk(rl);
  await validateAndDryRun(rl);
  await finalConfirm(rl);
}

async function runCexFlow(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printCexIntegrationChoice();

  const integration = await choose(rl, "Choose exchange", [
    { label: "MEXC", value: "mexc" },
    { label: "Gate.io", value: "gateio" },
    { label: "Coinbase", value: "coinbase" },
    { label: "Custom selection - enter IDs like mexc,coinbase", value: "custom" },
    { label: "All active exchanges", value: "all" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (integration === "cancel") {
    throw new OnboardingCancelled();
  }

  const selectedIntegration = integration === "custom"
    ? await askText(
      rl,
      "Enter exchanges, comma-separated, e.g. mexc,coinbase or gateio,coinbase",
      "mexc,gateio",
    )
    : integration;

  await chooseIntegration(selectedIntegration);
  await runCexAfterIntegration(rl);
}

async function runCexAfterIntegration(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printCexInstructions();

  const checklist = await choose(rl, "Confirm safety checklist", [
    { label: "All checklist items are true", value: "confirm" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (checklist === "cancel") {
    throw new OnboardingCancelled();
  }

  await confirmChecklist();
  await runCexCredentialsAndBeyond(rl);
}

async function runCexCredentialsAndBeyond(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printCexCredentialsStep();

  const credentials = await choose(rl, "Are credentials saved locally in ~/.vara-trading-agent/.env?", [
    { label: "Yes, credentials are saved locally", value: "confirm" },
    { label: "Not yet, stop here", value: "stop" },
  ]);

  if (credentials === "stop") {
    console.log("Stopped at the credentials step. The agent did not ask for or receive an API key in chat.");
    return;
  }

  await markCredentialsConfigured();
  await configureRisk(rl);

  try {
    await validateAndDryRun(rl);
  } catch (error) {
    console.log("");
    console.log(error instanceof Error ? error.message : String(error));
    console.log("Save valid credentials locally and run onboarding again.");
    return;
  }

  await finalConfirm(rl);
}

async function runExolixFlow(rl: ReturnType<typeof createInterface>): Promise<void> {
  await chooseIntegration("exolix");
  await runExolixAfterIntegration(rl);
}

async function runExolixAfterIntegration(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printExolixInstructions();

  const checklist = await choose(rl, "Confirm Exolix safety checklist", [
    { label: "All checklist items are true", value: "confirm" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (checklist === "cancel") {
    throw new OnboardingCancelled();
  }

  await confirmChecklist();
  await runExolixExecutionAndParams(rl);
}

async function runExolixExecutionAndParams(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printExolixExecutionMode();

  await selectExolixExecutionMode("manual_deposit");
  await runExolixParams(rl);
}

async function runExolixParams(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printExolixParamsStep();

  const coinFrom = await askText(rl, "coinFrom", "USDT");
  const networkFrom = await askText(rl, "networkFrom", "TRON");
  const coinTo = await askText(rl, "coinTo", "VARA");
  const networkTo = await askText(rl, "networkTo", "VARA");
  const amount = await askText(rl, "amount", "100");
  const rateType = await choose(rl, "rateType", [
    { label: "fixed", value: "fixed" },
    { label: "float", value: "float" },
  ]);
  const withdrawalAddress = await askRequiredText(rl, "withdrawalAddress");
  const refundAddress = await askRequiredText(rl, "refundAddress");
  const memoOrTag = await askText(rl, "memoOrTag, if required", "");

  await configureExolixSetup({
    mode: "manual_deposit",
    coinFrom: coinFrom.toUpperCase(),
    networkFrom: networkFrom.toUpperCase(),
    coinTo: coinTo.toUpperCase(),
    networkTo: networkTo.toUpperCase(),
    amount,
    rateType,
    withdrawalAddress,
    refundAddress,
    memoOrTag: memoOrTag || undefined,
  });

  await configureRisk(rl);
  await validateAndDryRun(rl);
  await finalConfirm(rl);
}

async function configureRisk(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printRiskStep();
  const selectedIntegrations = getSelectedCexIntegrations(readOnboardingState());
  const currentState = readOnboardingState();
  const mode = currentState.mode;
  const dexVara = currentState.dexSetup?.network === "testnet" ? "WTVARA" : "WVARA";
  const includesCoinbase = selectedIntegrations.includes("coinbase");
  const defaultAllowedAssets = mode === "wallet_dex"
    ? `${dexVara},WUSDT,WUSDC`
    : includesCoinbase
      ? "VARA,USDT,USDC,USD"
      : "VARA,USDT,USDC";
  const defaultAllowedPairs = mode === "wallet_dex"
    ? `WUSDT/${dexVara},${dexVara}/WUSDT`
    : includesCoinbase
      ? "VARA/USDT,USDC/USDT,VARA/USD"
      : "VARA/USDT,USDC/USDT";

  const riskLimits: RiskLimits = {
    maxTradeSizeUsd: await askNumber(rl, "Max trade size USD", 50),
    allowedAssets: csv(
      await askText(rl, "Allowed assets, comma-separated tickers", defaultAllowedAssets),
    ),
    allowedPairs: csv(
      await askText(rl, "Allowed pairs, comma-separated market symbols", defaultAllowedPairs),
    ),
    maxSlippagePercent: await askNumber(rl, "Max slippage percent", 1),
  };

  await configureRiskLimits(riskLimits);
}

async function validateAndDryRun(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printValidationStep();

  const validate = await choose(rl, "Run validation now?", [
    { label: "Run validation", value: "run" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (validate === "cancel") {
    throw new OnboardingCancelled();
  }

  await validateOnboardingSetup();

  await runDryRunOnly(rl);
}

async function runDryRunOnly(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printDryRunStep();

  if (readOnboardingState().mode === "wallet_dex") {
    console.log("");
    console.log("Running read-only RivrDEX pool and quote preflight...");
    await completeDryRun();
    console.log("RivrDEX quote preflight completed. No account was selected and no transaction was submitted.");
    return;
  }

  const dryRun = await choose(rl, "Mark dry-run completed?", [
    { label: "Dry-run completed / continue", value: "continue" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (dryRun === "cancel") {
    throw new OnboardingCancelled();
  }

  await completeDryRun();
}

async function finalConfirm(rl: ReturnType<typeof createInterface>): Promise<void> {
  console.log("");
  printFinalConfirmation();

  const confirm = await choose(rl, "Final confirmation", [
    { label: "Start Agent / mark ready", value: "confirm" },
    { label: "Cancel", value: "cancel" },
  ]);

  if (confirm === "cancel") {
    throw new OnboardingCancelled();
  }

  await finalConfirmOnboarding();

  console.log("");
  printReady();
}

function printWelcome(): void {
  console.log("Step 0 - Welcome / Risk Warning");
  console.log("");
  console.log("This agent can analyze and execute spot trades on supported CEXs and RivrDEX after setup.");
  console.log("");
  console.log("Crypto trading is risky. Start with dry-run or small amounts.");
}

function printChooseMode(): void {
  console.log("Step 1 - Choose Mode");
  console.log("");
  console.log("Active live modes are CEX exchange trading and RivrDEX wallet trading.");
  console.log("");
}

function printPaperSetup(): void {
  console.log("Step 3 - Paper Trading Setup");
  console.log("");
  console.log("Paper Trading uses no API key and no real funds.");
  console.log("Configure the virtual portfolio below.");
  console.log("");
}

function printCexIntegrationChoice(): void {
  console.log("Step 1 - Choose Exchange");
  console.log("");
  console.log("Choose which exchange account this agent should work with.");
  console.log("");
}

function printCexInstructions(): void {
  const state = readOnboardingState();
  const integrations = getSelectedCexIntegrations(state);

  console.log("Step 2 - Connect Exchange API");
  console.log("");
  integrations
    .flatMap((integration, index) => [
      ...(index > 0 ? [""] : []),
      ...getCexSetupInstructionLines(integration),
    ])
    .forEach((line) => {
      console.log(line);
    });
  console.log("");
}

function printCexCredentialsStep(): void {
  const integrations = getSelectedCexIntegrations(readOnboardingState());

  console.log("Step 3 - Connect Credentials");
  console.log("");
  console.log(`Selected exchange(s): ${formatCexIntegrationList(integrations)}`);
  console.log("");
  console.log("Store credentials locally:");
  console.log("mkdir -p ~/.vara-trading-agent");
  console.log("cp .env.example ~/.vara-trading-agent/.env");
  console.log("chmod 600 ~/.vara-trading-agent/.env");
  console.log("");
  console.log("Edit ~/.vara-trading-agent/.env and fill the API key and secret for the selected exchange(s):");
  credentialEnvSnippetLines(integrations).forEach((line) => {
    console.log(line);
  });
  console.log("");
  console.log("The agent must never receive API keys in chat.");
  console.log("");
}

function printDexInstructions(): void {
  console.log("Step 2 - Connect RivrDEX Wallet");
  console.log("");
  console.log("RivrDEX swaps settle on Vara Network and are signed by a local vara-wallet account.");
  console.log("The trading CLI never receives a seed, mnemonic, or wallet passphrase.");
  console.log("");
  console.log("Safety checklist:");
  console.log("[ ] vara-wallet >= 0.20.3 is installed");
  console.log("[ ] I created or imported a dedicated limited-balance wallet locally");
  console.log(`[ ] I verified the RivrDEX factory address (known mainnet: ${RIVRDEX_MAINNET_FACTORY})`);
  console.log(`[ ] I understand native VARA must be wrapped into WVARA (${RIVRDEX_MAINNET_WVARA}) before selling on RivrDEX`);
  console.log(`[ ] I will keep at least ${RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA} native VARA before a mainnet swap and input + ${RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA} VARA before wrapping`);
  console.log("[ ] I understand swaps and token approvals are on-chain and irreversible");
  console.log("[ ] I will fetch a quote and inspect price impact before every live swap");
  console.log("");
}

function printDexSetup(): void {
  console.log("Step 3 - Configure RivrDEX");
  console.log("");
  console.log("Choose the network, verify the factory address, and select a local vara-wallet account.");
  console.log(`Mainnet default factory: ${RIVRDEX_MAINNET_FACTORY}`);
  console.log(`Mainnet WVARA: ${RIVRDEX_MAINNET_WVARA}`);
  console.log(`Mainnet native reserve: ${RIVRDEX_MAINNET_MIN_SWAP_NATIVE_BALANCE_VARA} VARA before swap; input + ${RIVRDEX_MAINNET_WORKFLOW_NATIVE_RESERVE_VARA} VARA before wrap`);
  console.log("Use the separate dex-wrap command with its bundled WVARA IDL; dex-swap never wraps automatically.");
  console.log("Do not paste a seed, mnemonic, or passphrase.");
  console.log("");
}

function printExolixInstructions(): void {
  console.log("Step 3 - Connect Exolix Swap Flow");
  console.log("");
  console.log("Exolix is an instant swap provider, not a traditional exchange.");
  console.log("");
  console.log("The agent creates a swap request. Exolix returns a deposit address. You manually send funds to that address, and the output asset is sent to your withdrawal address.");
  console.log("");
  console.log("Safety checklist:");
  console.log("[ ] I understand Exolix creates a deposit address for each swap");
  console.log("[ ] I will verify coin, network, address, and memo/tag");
  console.log("[ ] I provided a refund address");
  console.log("[ ] I understand blockchain transfers are irreversible");
  console.log("[ ] I am not using this to bypass KYC/AML or sanctions checks");
  console.log("");
}

function printExolixExecutionMode(): void {
  console.log("Step 4 - Select Exolix Execution Mode");
  console.log("");
  console.log("First release scope supports Manual Deposit Mode.");
  console.log("The agent creates the swap. You manually send funds to the deposit address. The agent tracks swap status later when the adapter is implemented.");
  console.log("");
}

function printExolixParamsStep(): void {
  console.log("Step 4 - Configure Exolix Manual Swap");
  console.log("");
  console.log("Enter swap parameters. Verify asset, network, address, and memo/tag carefully.");
  console.log("");
}

function printRiskStep(): void {
  console.log("Step 4 - Configure Risk Limits");
  console.log("");
  console.log("This step is required before the agent can be ready.");
  console.log("Allowed assets format: token aliases or addresses, e.g. WVARA,WUSDT,WUSDC");
  console.log("Allowed pairs are directional, e.g. WUSDT/WVARA,WVARA/WUSDT");
  console.log("");
}

function printValidationStep(): void {
  console.log("Step 5 - Run Test / Validation");
  console.log("");
  console.log("Validation checks that the selected setup has the required local configuration.");
  console.log("");
}

function printDryRunStep(): void {
  const state = readOnboardingState();
  console.log("Step 6 - Dry-run");
  console.log("");
  console.log(state.mode === "wallet_dex"
    ? "Onboarding now reads the configured pool and fetches a quote. It does not select an account, approve, sign, or submit."
    : "Before live execution, run or confirm a dry-run. Onboarding does not place real orders or create funded swaps.");
  console.log("");
}

function printFinalConfirmation(): void {
  const state = readOnboardingState();
  const risk = state.riskLimits;

  console.log("Step 7 - Final Confirmation");
  console.log("");
  console.log(`Mode: ${state.mode ?? "not selected"}`);
  console.log(state.mode === "wallet_dex"
    ? `DEX: RivrDEX (${state.dexSetup?.network ?? "not configured"})`
    : `Exchange(s): ${formatCexIntegrationList(getSelectedCexIntegrations(state))}`);
  console.log(risk ? `Max trade size: $${risk.maxTradeSizeUsd}` : "Max trade size: not configured");
  console.log(risk ? `Allowed assets: ${risk.allowedAssets.join(", ")}` : "Allowed assets: not configured");
  console.log(risk ? `Allowed pairs: ${risk.allowedPairs.join(", ")}` : "Allowed pairs: not configured");
  console.log(risk ? `Max slippage: ${risk.maxSlippagePercent}%` : "Max slippage: not configured");
  console.log("");
}

function printReady(): void {
  const state = readOnboardingState();

  console.log("Step 8 - Agent Ready");
  console.log("");
  console.log("Agent is ready.");
  console.log(`Mode: ${state.mode}`);
  console.log(state.mode === "wallet_dex"
    ? `DEX: RivrDEX (${state.dexSetup?.network ?? "not configured"})`
    : `Exchange(s): ${formatCexIntegrationList(getSelectedCexIntegrations(state))}`);
  console.log("Risk limits: configured");
  console.log("");
  printNextActions(state);
}

function printNextActions(state: ReturnType<typeof readOnboardingState>): void {
  if (state.mode === "wallet_dex") {
    const setup = state.dexSetup;
    const connection = setup
      ? `--network ${setup.network} --factory ${setup.factory}`
      : "--network <network> --factory <factory-program-id>";

    console.log("Next suggested actions:");
    console.log(`1. List pools: vara-agent dex-pairs ${connection}`);
    const varaToken = setup?.network === "testnet" ? "WTVARA" : "WVARA";
    console.log(`2. Fetch a quote: vara-agent dex-quote --token-in WUSDT --token-out ${varaToken} --amount 10 --units human ${connection}`);
    console.log(`3. Dry-run: vara-agent dex-swap --token-in WUSDT --token-out ${varaToken} --amount 10 --units human --mode dry-run ${connection}`);
    console.log("Live DEX swaps remain blocked unless the user explicitly requests one and passes --confirm.");
    return;
  }

  if (state.mode === "cex_exchange") {
    const integrations = getSelectedCexIntegrations(state);

    console.log("Next suggested actions:");
    integrations.forEach((provider) => {
      console.log("");
      console.log(`${formatCexIntegrationList([provider])}:`);
      console.log(`- Check market: vara-agent check-market --provider ${provider} --symbol VARA/USDT`);
      console.log(`- Inspect order book: vara-agent orderbook --provider ${provider} --symbol VARA/USDT --limit 10`);
      console.log(`- Fetch ticker: vara-agent ticker --provider ${provider} --symbol VARA/USDT`);
      console.log(`- Dry-run any allowed pair: vara-agent buy --provider ${provider} --symbol VARA/USDT --quote-amount 10 --mode dry-run`);
    });
    console.log("Live trading remains blocked unless the user explicitly requests a live trade.");
    return;
  }

  if (state.mode === "instant_swap") {
    console.log("Next suggested actions:");
    console.log("1. Review the configured swap parameters.");
    console.log("2. Fetch an Exolix quote after the Exolix adapter is added.");
    console.log("3. Do not send funds until the deposit address, asset, network, memo/tag, and refund address are verified.");
    return;
  }

  console.log("Next suggested actions:");
  console.log("1. Fetch routes for the simulated trade:");
  console.log("   vara-agent routes --side buy --asset VARA --quote USDT --amount 20");
  console.log("2. Fetch market data from a selected exchange:");
  console.log("   vara-agent ticker --provider mexc --symbol VARA/USDT");
  console.log("3. Run simulated decisions only. No real funds are used in Paper Trading.");
}

async function choose<T extends string>(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
  options: Array<MenuOption<T>>,
): Promise<T> {
  for (;;) {
    console.log(prompt);
    options.forEach((option, index) => {
      console.log(`${index + 1}. ${option.label}`);
    });

    const answer = await rl.question("> ");
    const index = Number.parseInt(answer.trim(), 10) - 1;
    const selected = options[index];

    if (selected) {
      return selected.value;
    }

    console.log("Please enter one of the listed numbers.");
  }
}

async function askText(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
  defaultValue: string,
): Promise<string> {
  const answer = await rl.question(`${prompt} [${defaultValue}]: `);
  return answer.trim() || defaultValue;
}

async function askRequiredText(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
): Promise<string> {
  for (;;) {
    const answer = await rl.question(`${prompt}: `);

    if (answer.trim().length > 0) {
      return answer.trim();
    }

    console.log("This field is required.");
  }
}

async function askNumber(
  rl: ReturnType<typeof createInterface>,
  prompt: string,
  defaultValue: number,
): Promise<number> {
  for (;;) {
    const answer = await rl.question(`${prompt} [${defaultValue}]: `);
    const value = answer.trim() ? Number(answer.trim()) : defaultValue;

    if (Number.isFinite(value)) {
      return value;
    }

    console.log("Please enter a valid number.");
  }
}

function csv(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

class OnboardingCancelled extends Error {
  constructor() {
    super("Onboarding cancelled.");
  }
}
