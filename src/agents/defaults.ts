// Defaults for agent metadata when upstream does not supply them.
// Uses OpenRouter free tier by default for cost optimization.
export const DEFAULT_PROVIDER = "openrouter";
export const DEFAULT_MODEL = "openrouter/free";
// Conservative fallback used when model metadata is unavailable.
export const DEFAULT_CONTEXT_TOKENS = 200_000;
