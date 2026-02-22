---
name: escalation
description: "Dynamically escalate model tier based on message complexity"
homepage: https://docs.openclaw.ai/automation/hooks#escalation
metadata:
  {
    "openclaw":
      {
        "emoji": "⬆️",
        "events": ["message"],
        "install": [{ "id": "bundled", "kind": "bundled", "label": "Bundled with OpenClaw" }],
      },
  }
---

# Model Escalation Hook

Automatically escalates from free-tier models to higher-quality models when a message appears to need it.

## What It Does

When a message arrives for a free-tier agent:

1. **Scans for keywords** - Checks for terms like "write script", "create content", "analyze", "code review"
2. **Checks complexity** - Messages over 500 characters suggest more complex tasks
3. **Escalates tier** - Sets `modelOverride` in event context so the session runner uses a better model

## Tiers

| Tier | Model | Triggers |
|------|-------|----------|
| Free | `openrouter/free` | Default |
| Cheap | `deepseek/deepseek-chat-v3-0324` | "analyze", "summarize", "draft email", long messages |
| Premium | `anthropic/claude-sonnet-4` | "write script", "create content", "use premium" |

## Configuration

No configuration needed. Only escalates agents currently on the free tier.

## Disabling

```bash
openclaw hooks disable escalation
```
