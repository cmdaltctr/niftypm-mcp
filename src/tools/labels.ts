/**
 * NiftyPM Labels/Tags Tools
 * MCP tools for managing labels in NiftyPM via API v3 (/api/v3/labels).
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
 * Legacy inputs with no v3 counterpart in OpenAPI 0.185.0:
 * - niftypm_list_labels:
 *   - project_id: labels are workspace-scoped; GET /api/v3/labels has no projectId filter
 *   - numeric type (0 | 1): v3 type[eq] accepts 'others' or 'member' only
 * - niftypm_create_label:
 *   - project_id: POST /api/v3/labels has no projectId field (additionalProperties: false)
 */
const UNSUPPORTED_LIST_LABEL_INPUTS = ["project_id"] as const;
const UNSUPPORTED_CREATE_LABEL_INPUTS = ["project_id"] as const;

function mapListLabelsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);
  assertSupportedInputs(params, UNSUPPORTED_LIST_LABEL_INPUTS, "niftypm_list_labels");

  if (typeof params.type === "number") {
    throw new Error(
      "niftypm_list_labels: numeric 'type' (0 or 1) is not supported by NiftyPM API v3. Use 'others' or 'member' instead.",
    );
  }

  const query: Record<string, any> = {};
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  if (params.type !== undefined) query["type[eq]"] = params.type;
  return query;
}

function mapCreateLabelBody(params: Record<string, any>): Record<string, any> {
  assertSupportedInputs(params, UNSUPPORTED_CREATE_LABEL_INPUTS, "niftypm_create_label");

  const body: Record<string, any> = { name: params.name };
  if (params.color !== undefined) body.color = params.color;
  return body;
}

function mapUpdateLabelBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.color !== undefined) body.color = params.color;
  if (params.expected_updated_at !== undefined) {
    body.expectedUpdatedAt = params.expected_updated_at;
  }
  return body;
}

export function registerLabelsTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List labels
  if (!disabledTools.includes("niftypm_list_labels")) {
    server.addTool({
      name: "niftypm_list_labels",
      description: "List all labels/tags",
      parameters: z.object({
        project_id: idSchema.optional().describe("Deprecated on v3 (labels are workspace-scoped; rejected if supplied)"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
        type: z
          .union([z.enum(["others", "member"]), z.literal(0), z.literal(1)])
          .optional()
          .describe("Label type filter ('others' or 'member'; legacy numeric 0/1 is rejected on v3)"),
      }),
      execute: async (params: any) => {
        const query = mapListLabelsQuery(params);
        const labels = await client.v3List("/labels", query);
        return JSON.stringify(labels, null, 2);
      },
    });
  }

  // Get label by ID
  if (!disabledTools.includes("niftypm_get_label")) {
    server.addTool({
      name: "niftypm_get_label",
      description: "Get a specific label by ID",
      parameters: z.object({
        label_id: idSchema.describe("Label ID"),
      }),
      execute: async ({ label_id }: any) => {
        const label = await client.v3Get(`/labels/${label_id}`);
        return JSON.stringify(label, null, 2);
      },
    });
  }

  // Create label
  if (!disabledTools.includes("niftypm_create_label")) {
    server.addTool({
      name: "niftypm_create_label",
      description: "Create a new label/tag",
      parameters: z.object({
        name: z.string().describe("Label name"),
        color: z.string().optional().describe("Label colour (hex format, #RGB or #RRGGBB)"),
        project_id: idSchema.optional().describe("Deprecated on v3 (labels are workspace-scoped; rejected if supplied)"),
      }),
      execute: async (params: any) => {
        const label = await client.v3Post("/labels", mapCreateLabelBody(params));
        return JSON.stringify(label, null, 2);
      },
    });
  }

  // Update label
  if (!disabledTools.includes("niftypm_update_label")) {
    server.addTool({
      name: "niftypm_update_label",
      description: "Update an existing label",
      parameters: z.object({
        label_id: idSchema.describe("Label ID"),
        name: z.string().optional().describe("Label name"),
        color: z.string().optional().describe("Label colour (hex format, #RGB or #RRGGBB)"),
        expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
      }),
      execute: async ({ label_id, ...params }: any) => {
        const label = await client.v3Patch(`/labels/${label_id}`, mapUpdateLabelBody(params));
        return JSON.stringify(label, null, 2);
      },
    });
  }

  // Delete label
  if (!disabledTools.includes("niftypm_delete_label")) {
    server.addTool({
      name: "niftypm_delete_label",
      description: "Delete a label",
      parameters: z.object({
        label_id: idSchema.describe("Label ID"),
      }),
      execute: async ({ label_id }: any) => {
        const result = await client.v3Delete(`/labels/${label_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
