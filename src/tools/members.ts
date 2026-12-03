/**
 * NiftyPM Members Tools
 * MCP tools for managing team members in NiftyPM via API v3 (/api/v3/members).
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
 * Legacy inputs on niftypm_list_members with no v3 counterpart in OpenAPI 0.185.0:
 * - project_id: GET /api/v3/members has no projectId filter
 */
const UNSUPPORTED_LIST_MEMBER_INPUTS = ["project_id"] as const;

function mapListMembersQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);
  assertSupportedInputs(params, UNSUPPORTED_LIST_MEMBER_INPUTS, "niftypm_list_members");

  const query: Record<string, any> = {};
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

export function registerMembersTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List members
  if (!disabledTools.includes("niftypm_list_members")) {
    server.addTool({
      name: "niftypm_list_members",
      description: "List all team members",
      parameters: z.object({
        project_id: idSchema.optional().describe("Deprecated on v3 (no project filter on GET /members; rejected if supplied)"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
      }),
      execute: async (params: any) => {
        const query = mapListMembersQuery(params);
        const members = await client.v3List("/members", query);
        return JSON.stringify(members, null, 2);
      },
    });
  }

  // Get member
  if (!disabledTools.includes("niftypm_get_member")) {
    server.addTool({
      name: "niftypm_get_member",
      description: "Get a specific team member by ID",
      parameters: z.object({
        member_id: idSchema.describe("Member ID"),
      }),
      execute: async ({ member_id }: any) => {
        const member = await client.v3Get(`/members/${member_id}`);
        return JSON.stringify(member, null, 2);
      },
    });
  }
}
