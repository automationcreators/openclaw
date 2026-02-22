---
name: postgres-audit
description: "Log all agent events and track costs in PostgreSQL"
homepage: https://docs.openclaw.ai/automation/hooks#postgres-audit
metadata:
  {
    "openclaw":
      {
        "emoji": "🗄️",
        "events": ["message", "agent", "session", "gateway"],
        "requires": { "env": ["DATABASE_URL"] },
        "install": [{ "id": "bundled", "kind": "bundled", "label": "Bundled with OpenClaw" }],
      },
  }
---

# PostgreSQL Audit Hook

Logs all agent events to PostgreSQL `audit_logs` table, tracks costs in `cost_tracking`, and enforces `spending_limits`.

## What It Does

For every message, agent, session, or gateway event:

1. **Inserts audit log** - Writes agent_id, event type, model, token counts, and cost to `audit_logs`
2. **Tracks costs** - Upserts aggregated spend per agent/model/day into `cost_tracking`
3. **Enforces limits** - Checks `spending_limits` table and warns when thresholds are exceeded

## Requirements

- `DATABASE_URL` environment variable pointing to a PostgreSQL database
- Database must have the bot army schema applied (`db/migrations/001_botarmy_schema.sql`)
- `pg` npm package installed

## Configuration

No additional configuration needed. The hook automatically:

- Lazily connects to PostgreSQL on first event
- Falls back silently if DATABASE_URL is not set
- Keeps an in-memory cost accumulator as backup

## Disabling

```bash
openclaw hooks disable postgres-audit
```
