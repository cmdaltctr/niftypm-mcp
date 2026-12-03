/**
 * NiftyPM Custom Fields Tools
 * MCP tools for managing custom fields in NiftyPM via API v3 (/api/v3/custom-fields).
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import { assertNoOffset, assertValidV3Limit } from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

function mapListCustomFieldsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query["projectId[eq]"] = params.project_id;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

export function registerFieldsTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List custom fields
  if (!disabledTools.includes("niftypm_list_custom_fields")) {
    server.addTool({
      name: "niftypm_list_custom_fields",
      description: "List all custom fields definitions",
      parameters: z.object({
        project_id: idSchema.optional().describe("Filter by project ID"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
      }),
      execute: async (params: any) => {
        const query = mapListCustomFieldsQuery(params);
        const fields = await client.v3List("/custom-fields", query);
        return JSON.stringify(fields, null, 2);
      },
    });
  }

  // Get custom field
  if (!disabledTools.includes("niftypm_get_custom_field")) {
    server.addTool({
      name: "niftypm_get_custom_field",
      description: "Get a specific custom field definition by ID",
      parameters: z.object({
        field_id: idSchema.describe("Field ID"),
      }),
      execute: async ({ field_id }: any) => {
        const field = await client.v3Get(`/custom-fields/${field_id}`);
        return JSON.stringify(field, null, 2);
      },
    });
  }
}
