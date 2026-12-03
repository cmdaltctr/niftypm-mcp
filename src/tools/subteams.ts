/**
 * NiftyPM SubTeams Tools (Portfolios)
 * MCP tools for managing subteams/portfolios via NiftyPM API v3 (/api/v3/portfolios).
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import { assertNoOffset, assertValidV3Limit } from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

function mapListSubteamsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapUpdateSubteamBody(params: Record<string, any>): Record<string, any> {
  if (params.members !== undefined) {
    throw new Error(
      "niftypm_update_subteam: 'members' cannot be sent on v3 PATCH because it replaces the whole set. Use niftypm_add_subteam_members or niftypm_remove_subteam_members instead.",
    );
  }
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.description !== undefined) body.description = params.description;
  if (params.expected_updated_at !== undefined) body.expectedUpdatedAt = params.expected_updated_at;
  return body;
}

export function registerSubTeamsTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List subteams/portfolios
  if (!disabledTools.includes("niftypm_list_subteams")) {
    server.addTool({
      name: "niftypm_list_subteams",
      description: "List all subteams/portfolios",
      parameters: z.object({
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
      }),
      execute: async (params: any) => {
        const query = mapListSubteamsQuery(params);
        const subteams = await client.v3List("/portfolios", query);
        return JSON.stringify(subteams, null, 2);
      },
    });
  }

  // Get subteam/portfolio by ID
  if (!disabledTools.includes("niftypm_get_subteam")) {
    server.addTool({
      name: "niftypm_get_subteam",
      description: "Get a specific subteam/portfolio by ID",
      parameters: z.object({
        subteam_id: idSchema.describe("Subteam/Portfolio ID"),
      }),
      execute: async ({ subteam_id }: any) => {
        const subteam = await client.v3Get(`/portfolios/${subteam_id}`);
        return JSON.stringify(subteam, null, 2);
      },
    });
  }

  // Create subteam/portfolio
  if (!disabledTools.includes("niftypm_create_subteam")) {
    server.addTool({
      name: "niftypm_create_subteam",
      description: "Create a new subteam/portfolio",
      parameters: z.object({
        name: z.string().describe("Subteam/Portfolio name"),
        description: z.string().optional().describe("Subteam/Portfolio description"),
      }),
      execute: async ({ name, description }: any) => {
        const body: Record<string, unknown> = { name };
        if (description !== undefined) body.description = description;
        const subteam = await client.v3Post("/portfolios", body);
        return JSON.stringify(subteam, null, 2);
      },
    });
  }

  // Update subteam/portfolio
  if (!disabledTools.includes("niftypm_update_subteam")) {
    server.addTool({
      name: "niftypm_update_subteam",
      description: "Update an existing subteam/portfolio",
      parameters: z.object({
        subteam_id: idSchema.describe("Subteam/Portfolio ID"),
        name: z.string().optional().describe("Subteam/Portfolio name"),
        description: z.string().optional().describe("Subteam/Portfolio description"),
        members: z
          .array(idSchema)
          .optional()
          .describe("Not allowed on v3 PATCH; use niftypm_add_subteam_members / niftypm_remove_subteam_members instead"),
        expected_updated_at: z
          .string()
          .optional()
          .describe("Optional updatedAt timestamp for optimistic concurrency check"),
      }),
      execute: async ({ subteam_id, ...params }: any) => {
        const body = mapUpdateSubteamBody(params);
        const subteam = await client.v3Patch(`/portfolios/${subteam_id}`, body);
        return JSON.stringify(subteam, null, 2);
      },
    });
  }

  // Delete subteam/portfolio
  if (!disabledTools.includes("niftypm_delete_subteam")) {
    server.addTool({
      name: "niftypm_delete_subteam",
      description: "Delete a subteam/portfolio",
      parameters: z.object({
        subteam_id: idSchema.describe("Subteam/Portfolio ID"),
      }),
      execute: async ({ subteam_id }: any) => {
        const result = await client.v3Delete(`/portfolios/${subteam_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Add subteam/portfolio members
  if (!disabledTools.includes("niftypm_add_subteam_members")) {
    server.addTool({
      name: "niftypm_add_subteam_members",
      description: "Add members to a subteam/portfolio",
      parameters: z.object({
        subteam_id: idSchema.describe("Subteam/Portfolio ID"),
        members_ids: z.array(idSchema).min(1).describe("Array of member IDs to add"),
      }),
      execute: async ({ subteam_id, members_ids }: any) => {
        const result = await client.v3Post(`/portfolios/${subteam_id}/members`, {
          ids: members_ids,
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Remove subteam/portfolio members
  if (!disabledTools.includes("niftypm_remove_subteam_members")) {
    server.addTool({
      name: "niftypm_remove_subteam_members",
      description: "Remove members from a subteam/portfolio",
      parameters: z.object({
        subteam_id: idSchema.describe("Subteam/Portfolio ID"),
        members_ids: z.array(idSchema).min(1).describe("Array of member IDs to remove"),
      }),
      execute: async ({ subteam_id, members_ids }: any) => {
        const result = await client.v3Post(`/portfolios/${subteam_id}/members/remove`, {
          ids: members_ids,
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Leave subteam/portfolio (GET /members/me -> POST /portfolios/:id/members/remove)
  if (!disabledTools.includes("niftypm_leave_subteam")) {
    server.addTool({
      name: "niftypm_leave_subteam",
      description: "Leave a subteam/portfolio",
      parameters: z.object({
        subteam_id: idSchema.describe("Subteam/Portfolio ID"),
      }),
      execute: async ({ subteam_id }: any) => {
        const me = await client.v3Get<{ id?: string }>("/members/me");
        if (!me?.id) {
          throw new Error("niftypm_leave_subteam: could not determine current member ID from /members/me.");
        }
        const result = await client.v3Post(`/portfolios/${subteam_id}/members/remove`, {
          ids: [me.id],
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
