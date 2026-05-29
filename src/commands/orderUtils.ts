import { readOnboardingState } from "../onboarding.js";

export function resolveSymbols(symbolsInput?: string): string[] {
  const explicitSymbols = csv(symbolsInput);

  if (explicitSymbols.length > 0) {
    return explicitSymbols;
  }

  const state = readOnboardingState();
  const allowedPairs = state.riskLimits?.allowedPairs.map(normalizeSymbol) ?? [];

  if (allowedPairs.length === 0) {
    throw new Error(
      "No symbols provided and no onboarding allowed pairs found. Pass --symbols VARA/USDT,USDC/USDT or configure onboarding risk limits.",
    );
  }

  return unique(allowedPairs);
}

export function positiveInteger(value: string, name: string): number {
  const number = Number(value);

  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }

  return number;
}

function csv(value?: string): string[] {
  if (!value) {
    return [];
  }

  return unique(
    value
      .split(",")
      .map(normalizeSymbol)
      .filter(Boolean),
  );
}

function normalizeSymbol(symbol: string): string {
  return symbol.trim().toUpperCase();
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}
