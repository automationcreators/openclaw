/**
 * Dynamic model escalation hook handler.
 *
 * When a free-tier agent encounters a task that likely needs higher quality,
 * this hook escalates the model tier for the current run.
 *
 * Escalation heuristics:
 * - Long/complex messages (> threshold chars)
 * - Keywords indicating analysis, code generation, or creative writing
 * - Explicit user request for higher quality
 */

import type { HookHandler } from "../../hooks.js";

// Model tier definitions (OpenRouter model IDs)
const MODEL_TIERS = {
  free: "openrouter/free",
  cheap: "deepseek/deepseek-chat-v3-0324",
  premium: "anthropic/claude-sonnet-4",
} as const;

type ModelTier = keyof typeof MODEL_TIERS;

// Keywords that suggest a task needs higher-quality reasoning
const TIER2_KEYWORDS = [
  "analyze",
  "compare",
  "draft email",
  "respond to",
  "summarize",
  "translate",
  "explain in detail",
  "code review",
];

const TIER3_KEYWORDS = [
  "write script",
  "create content",
  "blog post",
  "video script",
  "creative",
  "marketing copy",
  "use claude",
  "use premium",
  "high quality",
];

// Message length threshold for escalation consideration
const COMPLEXITY_CHAR_THRESHOLD = 500;

export function detectRequiredTier(message: string): ModelTier {
  const lower = message.toLowerCase();

  for (const keyword of TIER3_KEYWORDS) {
    if (lower.includes(keyword)) {
      return "premium";
    }
  }

  for (const keyword of TIER2_KEYWORDS) {
    if (lower.includes(keyword)) {
      return "cheap";
    }
  }

  if (message.length > COMPLEXITY_CHAR_THRESHOLD) {
    return "cheap";
  }

  return "free";
}

export function resolveModelForTier(tier: ModelTier): string {
  return MODEL_TIERS[tier];
}

/**
 * Bundled hook handler — receives all events, processes "message" type only.
 * Only escalates agents currently on the free tier.
 */
const escalationHandler: HookHandler = async (event) => {
  if (event.type !== "message") {
    return;
  }

  const content =
    typeof event.context.content === "string" ? event.context.content : "";
  if (!content) {
    return;
  }

  const currentModel =
    typeof event.context.model === "string" ? event.context.model : "";

  // Only escalate if currently on free tier
  if (currentModel && currentModel !== MODEL_TIERS.free) {
    return;
  }

  const requiredTier = detectRequiredTier(content);
  if (requiredTier === "free") {
    return;
  }

  const escalatedModel = resolveModelForTier(requiredTier);
  event.context.modelOverride = escalatedModel;
  event.context.escalatedFrom = currentModel || MODEL_TIERS.free;
  event.context.escalatedTo = escalatedModel;
  event.context.escalationTier = requiredTier;
};

export default escalationHandler;
