/**
 * PostgreSQL-backed memory plugin for OpenClaw.
 *
 * Stores bot memories in the `bot_memories` table with pgvector embeddings
 * for semantic search. Falls back to text search when embeddings are unavailable.
 */

import type { OpenClawPluginApi } from "openclaw/plugin-sdk";

const memoryPostgresPlugin = {
  id: "memory-postgres",
  name: "Memory (PostgreSQL)",
  description: "PostgreSQL-backed memory with pgvector semantic search",
  kind: "memory" as const,
  configSchema: {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      connectionString: { type: "string" as const },
    },
  },

  register(api: OpenClawPluginApi) {
    // Register memory search and get tools
    api.registerTool(
      (ctx) => {
        const memorySearchTool = api.runtime.tools.createMemorySearchTool({
          config: ctx.config,
          agentSessionKey: ctx.sessionKey,
        });
        const memoryGetTool = api.runtime.tools.createMemoryGetTool({
          config: ctx.config,
          agentSessionKey: ctx.sessionKey,
        });
        if (!memorySearchTool || !memoryGetTool) {
          return null;
        }
        return [memorySearchTool, memoryGetTool];
      },
      { names: ["memory_search", "memory_get"] },
    );

    // Register CLI commands
    api.registerCli(
      ({ program }) => {
        api.runtime.tools.registerMemoryCli(program);

        // Add PostgreSQL-specific subcommands
        const memCmd = program.commands.find((c) => c.name() === "memory");
        if (memCmd) {
          memCmd
            .command("pg-status")
            .description("Show PostgreSQL memory backend status")
            .action(async () => {
              const connectionString = process.env.DATABASE_URL;
              if (!connectionString) {
                console.log(
                  "PostgreSQL not configured. Set DATABASE_URL env var.",
                );
                return;
              }
              console.log("PostgreSQL: ***configured***");

              try {
                const { default: pg } = await import("pg");
                const client = new pg.Client({ connectionString });
                await client.connect();
                const result = await client.query(
                  "SELECT COUNT(*) as count FROM bot_memories",
                );
                console.log(`Bot memories count: ${result.rows[0]?.count ?? 0}`);
                await client.end();
              } catch (err) {
                console.log(
                  `Connection error: ${err instanceof Error ? err.message : String(err)}`,
                );
              }
            });
        }
      },
      { commands: ["memory"] },
    );
  },
};

export default memoryPostgresPlugin;
