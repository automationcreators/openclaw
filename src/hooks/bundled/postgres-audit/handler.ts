/**
 * PostgreSQL audit logger hook handler.
 *
 * Logs internal hook events to PostgreSQL tables:
 * - audit_logs: every agent action
 * - cost_tracking: aggregated spend per agent/model/period
 *
 * Also checks spending_limits and warns if thresholds are exceeded.
 */

import type { HookHandler } from "../../hooks.js";
import {
  calculateCost,
  CostAccumulator,
  type ModelCostConfig,
  type CostRecord,
} from "../../../llm-router/cost-tracker.js";
import type { NormalizedUsage } from "../../../agents/usage.js";

// Lazy-loaded pg Pool
let pgPool: import("pg").Pool | null = null;

async function getPool(): Promise<import("pg").Pool | null> {
  if (pgPool) {
    return pgPool;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    return null;
  }
  try {
    const { default: pg } = await import("pg");
    pgPool = new pg.Pool({ connectionString, max: 5 });
    return pgPool;
  } catch {
    return null;
  }
}

// In-memory accumulator as fallback
const costAccumulator = new CostAccumulator();

export type AuditLogEntry = {
  agent_id: string;
  event_type: string;
  event_action: string;
  model: string | null;
  provider: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  cache_read_tokens: number | null;
  cache_write_tokens: number | null;
  cost_usd: number | null;
  session_key: string | null;
  payload: Record<string, unknown> | null;
  created_at: string;
};

async function insertAuditLog(entry: AuditLogEntry): Promise<void> {
  const pool = await getPool();
  if (!pool) {
    return;
  }
  try {
    await pool.query(
      `INSERT INTO audit_logs
        (agent_id, event_type, event_action, model, provider,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
         cost_usd, session_key, payload, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [
        entry.agent_id,
        entry.event_type,
        entry.event_action,
        entry.model,
        entry.provider,
        entry.input_tokens,
        entry.output_tokens,
        entry.cache_read_tokens,
        entry.cache_write_tokens,
        entry.cost_usd,
        entry.session_key,
        entry.payload ? JSON.stringify(entry.payload) : null,
        entry.created_at,
      ],
    );
  } catch (err) {
    console.warn(
      `[pg-audit] Failed to insert audit log: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function upsertCostTracking(record: CostRecord): Promise<void> {
  const pool = await getPool();
  if (!pool) {
    return;
  }

  const now = new Date();
  const periodKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  try {
    await pool.query(
      `INSERT INTO cost_tracking
        (agent_id, model, provider, period, cost_usd, input_tokens, output_tokens, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (agent_id, model, period)
       DO UPDATE SET
         cost_usd = cost_tracking.cost_usd + EXCLUDED.cost_usd,
         input_tokens = cost_tracking.input_tokens + EXCLUDED.input_tokens,
         output_tokens = cost_tracking.output_tokens + EXCLUDED.output_tokens,
         updated_at = EXCLUDED.updated_at`,
      [
        record.agentId,
        record.model,
        record.provider,
        periodKey,
        record.costUsd,
        record.inputTokens,
        record.outputTokens,
        now.toISOString(),
      ],
    );
  } catch (err) {
    console.warn(
      `[pg-audit] Failed to upsert cost tracking: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function checkSpendingLimits(agentId: string): Promise<void> {
  const pool = await getPool();
  if (!pool) {
    return;
  }

  try {
    const result = await pool.query(
      "SELECT * FROM spending_limits WHERE agent_id = $1 AND enabled = true LIMIT 1",
      [agentId],
    );
    const limit = result.rows[0];
    if (!limit) {
      return;
    }

    const check = costAccumulator.checkSpendingLimit(agentId, {
      agentId,
      dailyLimitUsd: Number(limit.daily_limit_usd) || Infinity,
      weeklyLimitUsd: Number(limit.weekly_limit_usd) || Infinity,
      monthlyLimitUsd: Number(limit.monthly_limit_usd) || Infinity,
    });

    if (!check.allowed) {
      console.warn(
        `[pg-audit] SPENDING LIMIT EXCEEDED for ${agentId}: ` +
          `$${check.currentSpendUsd.toFixed(4)} / $${check.limitUsd.toFixed(2)} (${check.period})`,
      );
    }
  } catch (err) {
    console.warn(
      `[pg-audit] Error checking spending limits: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function extractUsageFromContext(context: Record<string, unknown>): NormalizedUsage | null {
  const usage = context.usage;
  if (!usage || typeof usage !== "object") {
    return null;
  }
  const u = usage as Record<string, unknown>;
  return {
    input: typeof u.input === "number" ? u.input : undefined,
    output: typeof u.output === "number" ? u.output : undefined,
    cacheRead: typeof u.cacheRead === "number" ? u.cacheRead : undefined,
    cacheWrite: typeof u.cacheWrite === "number" ? u.cacheWrite : undefined,
    total: typeof u.total === "number" ? u.total : undefined,
  };
}

function extractCostConfigFromContext(context: Record<string, unknown>): ModelCostConfig | null {
  const cost = context.cost;
  if (!cost || typeof cost !== "object") {
    return null;
  }
  const c = cost as Record<string, unknown>;
  if (
    typeof c.input !== "number" ||
    typeof c.output !== "number"
  ) {
    return null;
  }
  return {
    input: c.input,
    output: c.output,
    cacheRead: typeof c.cacheRead === "number" ? c.cacheRead : 0,
    cacheWrite: typeof c.cacheWrite === "number" ? c.cacheWrite : 0,
  };
}

/**
 * Bundled hook handler — receives all events, processes message/agent/session/gateway.
 */
const postgresAuditHandler: HookHandler = async (event) => {
  // Process message, agent, session, and gateway events
  const relevantTypes = new Set(["message", "agent", "session", "gateway"]);
  if (!relevantTypes.has(event.type)) {
    return;
  }

  const agentId =
    typeof event.context.agentId === "string" ? event.context.agentId : "default";
  const model =
    typeof event.context.model === "string" ? event.context.model : null;
  const provider =
    typeof event.context.provider === "string" ? event.context.provider : null;

  const usage = extractUsageFromContext(event.context);
  const costConfig = extractCostConfigFromContext(event.context);

  let costUsd: number | null = null;
  if (usage && costConfig) {
    const breakdown = calculateCost(usage, costConfig);
    costUsd = breakdown.totalCost;

    const costRecord: CostRecord = {
      agentId,
      model: model ?? "unknown",
      provider: provider ?? "unknown",
      costUsd: breakdown.totalCost,
      inputTokens: usage.input ?? 0,
      outputTokens: usage.output ?? 0,
      cacheReadTokens: usage.cacheRead ?? 0,
      cacheWriteTokens: usage.cacheWrite ?? 0,
      timestamp: new Date(),
    };
    costAccumulator.record(costRecord);

    await upsertCostTracking(costRecord);
    await checkSpendingLimits(agentId);
  }

  const entry: AuditLogEntry = {
    agent_id: agentId,
    event_type: event.type,
    event_action: event.action,
    model,
    provider,
    input_tokens: usage?.input ?? null,
    output_tokens: usage?.output ?? null,
    cache_read_tokens: usage?.cacheRead ?? null,
    cache_write_tokens: usage?.cacheWrite ?? null,
    cost_usd: costUsd,
    session_key: event.sessionKey || null,
    payload: Object.keys(event.context).length > 0 ? event.context : null,
    created_at: new Date().toISOString(),
  };

  await insertAuditLog(entry);
};

export default postgresAuditHandler;

export { costAccumulator };
