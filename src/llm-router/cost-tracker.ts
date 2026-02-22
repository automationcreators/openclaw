/**
 * Cost tracking utility for bot army.
 *
 * Reads model cost from ModelDefinitionConfig.cost field,
 * integrates with NormalizedUsage, and tracks spend per agent/model.
 * Checks spending limits and returns enforcement decisions.
 */

import type { NormalizedUsage } from "../agents/usage.js";

export type CostBreakdown = {
  inputCost: number;
  outputCost: number;
  cacheReadCost: number;
  cacheWriteCost: number;
  totalCost: number;
};

export type ModelCostConfig = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type SpendingLimit = {
  agentId: string;
  dailyLimitUsd: number;
  weeklyLimitUsd: number;
  monthlyLimitUsd: number;
};

export type SpendingCheckResult = {
  allowed: boolean;
  currentSpendUsd: number;
  limitUsd: number;
  period: "daily" | "weekly" | "monthly";
  agentId: string;
};

// Cost per million tokens - convert to per-token for calculation
const TOKENS_PER_MILLION = 1_000_000;

export function calculateCost(
  usage: NormalizedUsage,
  costConfig: ModelCostConfig,
): CostBreakdown {
  const inputTokens = usage.input ?? 0;
  const outputTokens = usage.output ?? 0;
  const cacheReadTokens = usage.cacheRead ?? 0;
  const cacheWriteTokens = usage.cacheWrite ?? 0;

  const inputCost = (inputTokens / TOKENS_PER_MILLION) * costConfig.input;
  const outputCost = (outputTokens / TOKENS_PER_MILLION) * costConfig.output;
  const cacheReadCost =
    (cacheReadTokens / TOKENS_PER_MILLION) * costConfig.cacheRead;
  const cacheWriteCost =
    (cacheWriteTokens / TOKENS_PER_MILLION) * costConfig.cacheWrite;
  const totalCost = inputCost + outputCost + cacheReadCost + cacheWriteCost;

  return {
    inputCost,
    outputCost,
    cacheReadCost,
    cacheWriteCost,
    totalCost,
  };
}

export type CostRecord = {
  agentId: string;
  model: string;
  provider: string;
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  timestamp: Date;
};

/**
 * In-memory cost accumulator (for use when PostgreSQL is not available).
 * When PostgreSQL is configured, this is synced to the cost_tracking table.
 */
export class CostAccumulator {
  private records: CostRecord[] = [];

  record(entry: CostRecord): void {
    this.records.push(entry);
  }

  getAgentSpend(agentId: string, since: Date): number {
    return this.records
      .filter((r) => r.agentId === agentId && r.timestamp >= since)
      .reduce((sum, r) => sum + r.costUsd, 0);
  }

  getTotalSpend(since: Date): number {
    return this.records
      .filter((r) => r.timestamp >= since)
      .reduce((sum, r) => sum + r.costUsd, 0);
  }

  getRecordsSince(since: Date): CostRecord[] {
    return this.records.filter((r) => r.timestamp >= since);
  }

  checkSpendingLimit(
    agentId: string,
    limit: SpendingLimit,
  ): SpendingCheckResult {
    const now = new Date();

    // Check daily
    const dayStart = new Date(now);
    dayStart.setHours(0, 0, 0, 0);
    const dailySpend = this.getAgentSpend(agentId, dayStart);
    if (dailySpend >= limit.dailyLimitUsd) {
      return {
        allowed: false,
        currentSpendUsd: dailySpend,
        limitUsd: limit.dailyLimitUsd,
        period: "daily",
        agentId,
      };
    }

    // Check weekly
    const weekStart = new Date(now);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());
    weekStart.setHours(0, 0, 0, 0);
    const weeklySpend = this.getAgentSpend(agentId, weekStart);
    if (weeklySpend >= limit.weeklyLimitUsd) {
      return {
        allowed: false,
        currentSpendUsd: weeklySpend,
        limitUsd: limit.weeklyLimitUsd,
        period: "weekly",
        agentId,
      };
    }

    // Check monthly
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthlySpend = this.getAgentSpend(agentId, monthStart);
    if (monthlySpend >= limit.monthlyLimitUsd) {
      return {
        allowed: false,
        currentSpendUsd: monthlySpend,
        limitUsd: limit.monthlyLimitUsd,
        period: "monthly",
        agentId,
      };
    }

    return {
      allowed: true,
      currentSpendUsd: monthlySpend,
      limitUsd: limit.monthlyLimitUsd,
      period: "monthly",
      agentId,
    };
  }
}
