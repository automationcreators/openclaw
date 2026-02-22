/**
 * PostgreSQL-backed approval system for human-in-the-loop actions.
 *
 * When an agent requests a sensitive action:
 * 1. Insert into approval_queue table
 * 2. Send Telegram message with inline buttons (Approve/Reject)
 * 3. Block agent until resolved
 *
 * Integrates with the existing ExecApprovalManager.
 */

import type { ExecApprovalRequestPayload } from "../gateway/exec-approval-manager.js";

export type ApprovalRequest = {
  agentId: string;
  actionType: string;
  description: string;
  payload: Record<string, unknown>;
  sessionKey?: string;
};

export type ApprovalStatus = "pending" | "approved" | "rejected" | "expired";

export type ApprovalRecord = {
  id: number;
  agent_id: string;
  action_type: string;
  description: string;
  payload: Record<string, unknown> | null;
  status: ApprovalStatus;
  requested_at: string;
  resolved_at: string | null;
  resolved_by: string | null;
  session_key: string | null;
  telegram_message_id: number | null;
  expires_at: string;
};

// Lazy pg Pool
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

export async function createApprovalRequest(
  request: ApprovalRequest,
): Promise<ApprovalRecord | null> {
  const pool = await getPool();
  if (!pool) {
    console.warn("[pg-approval] PostgreSQL not configured, skipping approval queue.");
    return null;
  }

  try {
    const result = await pool.query(
      `INSERT INTO approval_queue (agent_id, action_type, description, payload, session_key, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING *`,
      [
        request.agentId,
        request.actionType,
        request.description,
        JSON.stringify(request.payload),
        request.sessionKey ?? null,
      ],
    );

    return result.rows[0] as ApprovalRecord;
  } catch (err) {
    console.warn(
      `[pg-approval] Failed to create approval: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

export async function resolveApproval(
  approvalId: number,
  decision: "approved" | "rejected",
  resolvedBy: string,
): Promise<boolean> {
  const pool = await getPool();
  if (!pool) {
    return false;
  }

  try {
    const result = await pool.query(
      `UPDATE approval_queue
       SET status = $1, resolved_at = $2, resolved_by = $3
       WHERE id = $4`,
      [decision, new Date().toISOString(), resolvedBy, approvalId],
    );
    return (result.rowCount ?? 0) > 0;
  } catch (err) {
    console.warn(
      `[pg-approval] Failed to resolve approval: ${err instanceof Error ? err.message : String(err)}`,
    );
    return false;
  }
}

export async function getPendingApprovals(
  agentId?: string,
): Promise<ApprovalRecord[]> {
  const pool = await getPool();
  if (!pool) {
    return [];
  }

  try {
    const query = agentId
      ? {
          text: "SELECT * FROM approval_queue WHERE status = 'pending' AND agent_id = $1 ORDER BY requested_at DESC",
          values: [agentId],
        }
      : {
          text: "SELECT * FROM approval_queue WHERE status = 'pending' ORDER BY requested_at DESC",
          values: [],
        };

    const result = await pool.query(query.text, query.values);
    return result.rows as ApprovalRecord[];
  } catch (err) {
    console.warn(
      `[pg-approval] Failed to get pending approvals: ${err instanceof Error ? err.message : String(err)}`,
    );
    return [];
  }
}

export function execPayloadToApprovalRequest(
  payload: ExecApprovalRequestPayload,
): ApprovalRequest {
  return {
    agentId: payload.agentId ?? "default",
    actionType: "exec",
    description: `Command: ${payload.command}${payload.cwd ? ` (in ${payload.cwd})` : ""}`,
    payload: {
      command: payload.command,
      cwd: payload.cwd,
      host: payload.host,
      security: payload.security,
    },
    sessionKey: payload.sessionKey ?? undefined,
  };
}

export async function updateTelegramMessageId(
  approvalId: number,
  telegramMessageId: number,
): Promise<void> {
  const pool = await getPool();
  if (!pool) {
    return;
  }

  try {
    await pool.query(
      "UPDATE approval_queue SET telegram_message_id = $1 WHERE id = $2",
      [telegramMessageId, approvalId],
    );
  } catch {
    // Best-effort
  }
}
