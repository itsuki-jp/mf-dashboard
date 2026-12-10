import { createAnalysisTools } from "@mf-dashboard/analytics/insights/analysis-tools";
import { createFinancialTools } from "@mf-dashboard/analytics/insights/tools";
import { createProfileScopeId, resolveGroupIds, type Db } from "@mf-dashboard/db";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ZodObject, ZodRawShape } from "zod";

type AnalyticsTool = {
  description: string;
  inputSchema: ZodObject<ZodRawShape>;
  execute: (input: Record<string, unknown>) => Promise<unknown>;
};

function createAnalyticsTools(db: Db, groupId: string) {
  return {
    ...createFinancialTools(db, groupId),
    ...createAnalysisTools(db, groupId),
  };
}

async function getRequiredCurrentGroupId(db: Db, profileId?: string) {
  const scope = profileId ? createProfileScopeId(profileId) : undefined;
  const groups = await resolveGroupIds(db, scope);
  if (groups.length === 0) throw new Error("No current group found in database");
  if (groups.length !== 1)
    throw new Error("Set MCP_PROFILE_ID to select one Money Forward profile");
  return groups[0];
}

export function createMcpServer(db: Db, initialGroupId: string, profileId?: string) {
  const server = new McpServer({
    name: "moneyforward-dashboard",
    version: "1.0.0",
  });
  const tools = createAnalyticsTools(db, initialGroupId);

  for (const [name, tool] of Object.entries(tools)) {
    const { description, inputSchema } = tool as unknown as AnalyticsTool;

    server.registerTool(
      name,
      {
        description,
        inputSchema,
        annotations: { readOnlyHint: true, destructiveHint: false },
      },
      async (input) => {
        const groupId = await getRequiredCurrentGroupId(db, profileId);
        const currentTools = createAnalyticsTools(db, groupId) as unknown as Record<
          string,
          AnalyticsTool
        >;
        const currentTool = currentTools[name];

        if (!currentTool) {
          throw new Error(`Tool no longer available: ${name}`);
        }

        const result = await currentTool.execute(input);
        const text = JSON.stringify(result, null, 2) ?? "null";

        return {
          content: [{ type: "text", text }],
        };
      },
    );
  }

  return server;
}

export async function startMcpServer(
  db: Db,
  transport: Parameters<McpServer["connect"]>[0],
  profileId?: string,
) {
  const groupId = await getRequiredCurrentGroupId(db, profileId);
  const server = createMcpServer(db, groupId, profileId);
  await server.connect(transport);

  return server;
}
