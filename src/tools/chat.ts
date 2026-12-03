/**
 * NiftyPM Chat Tools
 * MCP tools for managing chats in NiftyPM via API v3 (/api/v3/chats).
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import {
  assertNoOffset,
  assertSupportedInputs,
  assertValidV3Limit,
} from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

/**
 * Legacy inputs on niftypm_list_chats with no v3 counterpart in OpenAPI 0.185.0:
 * - project_id: GET /api/v3/chats has no projectId filter
 */
const UNSUPPORTED_LIST_CHAT_INPUTS = ["project_id"] as const;

function mapListChatsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);
  assertSupportedInputs(params, UNSUPPORTED_LIST_CHAT_INPUTS, "niftypm_list_chats");

  const query: Record<string, any> = {};
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

export function registerChatTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List chats
  if (!disabledTools.includes("niftypm_list_chats")) {
    server.addTool({
      name: "niftypm_list_chats",
      description: "List all chat conversations",
      parameters: z.object({
        project_id: idSchema.optional().describe("Deprecated on v3 (no project filter on GET /chats; rejected if supplied)"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
      }),
      execute: async (params: any) => {
        const query = mapListChatsQuery(params);
        const chats = await client.v3List("/chats", query);
        return JSON.stringify(chats, null, 2);
      },
    });
  }

  // Get chat
  if (!disabledTools.includes("niftypm_get_chat")) {
    server.addTool({
      name: "niftypm_get_chat",
      description: "Get a specific chat conversation by ID",
      parameters: z.object({
        chat_id: idSchema.describe("Chat ID"),
      }),
      execute: async ({ chat_id }: any) => {
        const chat = await client.v3Get(`/chats/${chat_id}`);
        return JSON.stringify(chat, null, 2);
      },
    });
  }
}
