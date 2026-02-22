/**
 * Bot Army Dashboard view.
 *
 * Displays per-agent cost tracking, audit log viewer,
 * approval queue management, and spending limit configuration.
 * Reads from PostgreSQL tables via the gateway API.
 */

import { html, nothing } from "lit";

export type BotArmyAgent = {
  id: string;
  name: string;
  model: string;
  status: "online" | "offline" | "error";
  dailyCost: number;
  weeklyCost: number;
  monthlyCost: number;
  lastRunAt: string | null;
};

export type AuditLogEntry = {
  id: number;
  agent_id: string;
  event_type: string;
  event_action: string;
  model: string | null;
  cost_usd: number | null;
  created_at: string;
};

export type ApprovalQueueEntry = {
  id: number;
  agent_id: string;
  action_type: string;
  description: string;
  status: "pending" | "approved" | "rejected" | "expired";
  requested_at: string;
};

export type SpendingLimitEntry = {
  agent_id: string;
  daily_limit_usd: number;
  weekly_limit_usd: number;
  monthly_limit_usd: number;
  enabled: boolean;
};

export type BotArmyDashboardProps = {
  agents: BotArmyAgent[];
  auditLogs: AuditLogEntry[];
  approvals: ApprovalQueueEntry[];
  spendingLimits: SpendingLimitEntry[];
  loading: boolean;
  error: string | null;
  onApprove?: (id: number) => void;
  onReject?: (id: number) => void;
};

function formatCurrency(amount: number): string {
  return `$${amount.toFixed(4)}`;
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function statusBadge(status: string) {
  const colors: Record<string, string> = {
    online: "#22c55e",
    offline: "#6b7280",
    error: "#ef4444",
    pending: "#f59e0b",
    approved: "#22c55e",
    rejected: "#ef4444",
    expired: "#6b7280",
  };
  const color = colors[status] || "#6b7280";
  return html`<span style="display:inline-block;padding:2px 8px;border-radius:12px;font-size:12px;background:${color}20;color:${color};font-weight:500">${status}</span>`;
}

function renderAgentCards(agents: BotArmyAgent[]) {
  if (agents.length === 0) {
    return html`<p style="color:var(--text-secondary)">No agents configured.</p>`;
  }
  return html`
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:12px">
      ${agents.map(
        (agent) => html`
          <div class="card" style="padding:16px">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong>${agent.name}</strong>
              ${statusBadge(agent.status)}
            </div>
            <div style="font-size:13px;color:var(--text-secondary);margin-bottom:8px">
              Model: <code>${agent.model}</code>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;font-size:12px">
              <div>
                <div style="color:var(--text-secondary)">Today</div>
                <div style="font-weight:600">${formatCurrency(agent.dailyCost)}</div>
              </div>
              <div>
                <div style="color:var(--text-secondary)">Week</div>
                <div style="font-weight:600">${formatCurrency(agent.weeklyCost)}</div>
              </div>
              <div>
                <div style="color:var(--text-secondary)">Month</div>
                <div style="font-weight:600">${formatCurrency(agent.monthlyCost)}</div>
              </div>
            </div>
            ${agent.lastRunAt
              ? html`<div style="font-size:11px;color:var(--text-secondary);margin-top:8px">
                  Last run: ${formatDate(agent.lastRunAt)}
                </div>`
              : nothing}
          </div>
        `,
      )}
    </div>
  `;
}

function renderAuditLog(logs: AuditLogEntry[]) {
  if (logs.length === 0) {
    return html`<p style="color:var(--text-secondary)">No audit logs yet.</p>`;
  }
  return html`
    <div style="overflow-x:auto">
      <table style="width:100%;font-size:13px;border-collapse:collapse">
        <thead>
          <tr style="border-bottom:1px solid var(--border)">
            <th style="text-align:left;padding:8px 4px">Time</th>
            <th style="text-align:left;padding:8px 4px">Agent</th>
            <th style="text-align:left;padding:8px 4px">Event</th>
            <th style="text-align:left;padding:8px 4px">Model</th>
            <th style="text-align:right;padding:8px 4px">Cost</th>
          </tr>
        </thead>
        <tbody>
          ${logs.slice(0, 50).map(
            (log) => html`
              <tr style="border-bottom:1px solid var(--border-light)">
                <td style="padding:6px 4px;white-space:nowrap">${formatDate(log.created_at)}</td>
                <td style="padding:6px 4px"><code>${log.agent_id}</code></td>
                <td style="padding:6px 4px">${log.event_type}:${log.event_action}</td>
                <td style="padding:6px 4px">${log.model ?? "-"}</td>
                <td style="padding:6px 4px;text-align:right">${log.cost_usd != null ? formatCurrency(log.cost_usd) : "-"}</td>
              </tr>
            `,
          )}
        </tbody>
      </table>
    </div>
  `;
}

function renderApprovalQueue(
  approvals: ApprovalQueueEntry[],
  onApprove?: (id: number) => void,
  onReject?: (id: number) => void,
) {
  const pending = approvals.filter((a) => a.status === "pending");
  const resolved = approvals.filter((a) => a.status !== "pending");

  return html`
    <div>
      ${pending.length > 0
        ? html`
            <h4 style="margin:0 0 8px">Pending (${pending.length})</h4>
            ${pending.map(
              (a) => html`
                <div class="card" style="padding:12px;margin-bottom:8px;border-left:3px solid #f59e0b">
                  <div style="display:flex;justify-content:space-between;align-items:start">
                    <div>
                      <div style="font-weight:500">${a.description}</div>
                      <div style="font-size:12px;color:var(--text-secondary)">
                        ${a.agent_id} / ${a.action_type} / ${formatDate(a.requested_at)}
                      </div>
                    </div>
                    <div style="display:flex;gap:4px">
                      ${onApprove
                        ? html`<button @click=${() => onApprove(a.id)} style="padding:4px 12px;background:#22c55e;color:white;border:none;border-radius:4px;cursor:pointer;font-size:12px">Approve</button>`
                        : nothing}
                      ${onReject
                        ? html`<button @click=${() => onReject(a.id)} style="padding:4px 12px;background:#ef4444;color:white;border:none;border-radius:4px;cursor:pointer;font-size:12px">Reject</button>`
                        : nothing}
                    </div>
                  </div>
                </div>
              `,
            )}
          `
        : html`<p style="color:var(--text-secondary)">No pending approvals.</p>`}
      ${resolved.length > 0
        ? html`
            <h4 style="margin:16px 0 8px">Recent Decisions</h4>
            ${resolved.slice(0, 10).map(
              (a) => html`
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;border-bottom:1px solid var(--border-light);font-size:13px">
                  <span>${a.description}</span>
                  ${statusBadge(a.status)}
                </div>
              `,
            )}
          `
        : nothing}
    </div>
  `;
}

function renderSpendingLimits(limits: SpendingLimitEntry[]) {
  if (limits.length === 0) {
    return html`<p style="color:var(--text-secondary)">No spending limits configured.</p>`;
  }
  return html`
    <table style="width:100%;font-size:13px;border-collapse:collapse">
      <thead>
        <tr style="border-bottom:1px solid var(--border)">
          <th style="text-align:left;padding:8px 4px">Agent</th>
          <th style="text-align:right;padding:8px 4px">Daily</th>
          <th style="text-align:right;padding:8px 4px">Weekly</th>
          <th style="text-align:right;padding:8px 4px">Monthly</th>
          <th style="text-align:center;padding:8px 4px">Status</th>
        </tr>
      </thead>
      <tbody>
        ${limits.map(
          (l) => html`
            <tr style="border-bottom:1px solid var(--border-light)">
              <td style="padding:6px 4px"><code>${l.agent_id}</code></td>
              <td style="padding:6px 4px;text-align:right">$${l.daily_limit_usd.toFixed(2)}</td>
              <td style="padding:6px 4px;text-align:right">$${l.weekly_limit_usd.toFixed(2)}</td>
              <td style="padding:6px 4px;text-align:right">$${l.monthly_limit_usd.toFixed(2)}</td>
              <td style="padding:6px 4px;text-align:center">${statusBadge(l.enabled ? "online" : "offline")}</td>
            </tr>
          `,
        )}
      </tbody>
    </table>
  `;
}

export function renderBotArmyDashboard(props: BotArmyDashboardProps) {
  if (props.loading) {
    return html`<section class="card" style="padding:24px;text-align:center">
      <div style="color:var(--text-secondary)">Loading bot army dashboard...</div>
    </section>`;
  }

  if (props.error) {
    return html`<section class="card" style="padding:24px">
      <div style="color:#ef4444">Error: ${props.error}</div>
    </section>`;
  }

  const totalDailyCost = props.agents.reduce((sum, a) => sum + a.dailyCost, 0);
  const totalMonthlyCost = props.agents.reduce((sum, a) => sum + a.monthlyCost, 0);

  return html`
    <section style="display:flex;flex-direction:column;gap:16px">
      <!-- Summary -->
      <div class="card" style="padding:16px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3 style="margin:0">Bot Army Dashboard</h3>
          <div style="display:flex;gap:16px;font-size:14px">
            <span>Today: <strong>${formatCurrency(totalDailyCost)}</strong></span>
            <span>Month: <strong>${formatCurrency(totalMonthlyCost)}</strong></span>
            <span>Agents: <strong>${props.agents.length}</strong></span>
          </div>
        </div>
      </div>

      <!-- Agent Cards -->
      <div>
        <h3 style="margin:0 0 8px">Agents</h3>
        ${renderAgentCards(props.agents)}
      </div>

      <!-- Approval Queue -->
      <div class="card" style="padding:16px">
        <h3 style="margin:0 0 12px">Approval Queue</h3>
        ${renderApprovalQueue(props.approvals, props.onApprove, props.onReject)}
      </div>

      <!-- Spending Limits -->
      <div class="card" style="padding:16px">
        <h3 style="margin:0 0 12px">Spending Limits</h3>
        ${renderSpendingLimits(props.spendingLimits)}
      </div>

      <!-- Audit Log -->
      <div class="card" style="padding:16px">
        <h3 style="margin:0 0 12px">Recent Audit Logs</h3>
        ${renderAuditLog(props.auditLogs)}
      </div>
    </section>
  `;
}
