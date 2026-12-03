/**
 * NiftyPM Checklist Tools
 * Full checklist and checklist-item CRUD through the public NiftyPM v3 API
 * (/api/v3/checklists and /api/v3/checklist-items).
 */

import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { NiftyPMClient } from "../client.js";
import { runMultiCall } from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

export function registerChecklistsTools(server: FastMCP, client: NiftyPMClient, disabledTools: string[] = []) {
  // ── Checklist CRUD ─────────────────────────────────────────────────

  const CreateChecklistSchema = z.object({
    task_id: idSchema.describe("Internal task ID to attach the checklist to"),
    name: z.string().describe("Checklist name"),
  });

  if (!disabledTools.includes("niftypm_create_checklist")) {
    server.addTool({
      name: "niftypm_create_checklist",
      description: "Create a new checklist on a task",
      parameters: CreateChecklistSchema,
      execute: async ({ task_id, name }: z.infer<typeof CreateChecklistSchema>) => {
        const result = await client.v3Post("/checklists", { taskId: task_id, name });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  const GetChecklistSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID"),
  });

  if (!disabledTools.includes("niftypm_get_checklist")) {
    server.addTool({
      name: "niftypm_get_checklist",
      description: "Get a checklist by ID, including its items",
      parameters: GetChecklistSchema,
      execute: async ({ checklist_id }: z.infer<typeof GetChecklistSchema>) => {
        const checklist = await client.v3Get<Record<string, unknown>>(
          `/checklists/${checklist_id}`,
        );
        const items = await client.v3ListAll("/checklist-items", {
          "checklistId[eq]": checklist_id,
        });
        return JSON.stringify({ ...checklist, items }, null, 2);
      },
    });
  }

  const UpdateChecklistSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID"),
    name: z.string().describe("New checklist name"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_checklist")) {
    server.addTool({
      name: "niftypm_update_checklist",
      description: "Rename a checklist",
      parameters: UpdateChecklistSchema,
      execute: async ({ checklist_id, name, expected_updated_at }: z.infer<typeof UpdateChecklistSchema>) => {
        const body: Record<string, unknown> = { name };
        if (expected_updated_at !== undefined) {
          body.expectedUpdatedAt = expected_updated_at;
        }
        const result = await client.v3Patch(`/checklists/${checklist_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  const DeleteChecklistSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID"),
  });

  if (!disabledTools.includes("niftypm_delete_checklist")) {
    server.addTool({
      name: "niftypm_delete_checklist",
      description: "Delete a checklist and all its items",
      parameters: DeleteChecklistSchema,
      execute: async ({ checklist_id }: z.infer<typeof DeleteChecklistSchema>) => {
        const result = await client.v3Delete(`/checklists/${checklist_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // ── Checklist Item CRUD ────────────────────────────────────────────

  const CreateChecklistItemsSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID to add items to"),
    names: z.array(z.string()).min(1).describe("Array of item names to create"),
  });

  if (!disabledTools.includes("niftypm_create_checklist_items")) {
    server.addTool({
      name: "niftypm_create_checklist_items",
      description: "Add one or more items to a checklist (one v3 request per item, reporting each outcome).",
      parameters: CreateChecklistItemsSchema,
      execute: async ({ checklist_id, names }: z.infer<typeof CreateChecklistItemsSchema>) => {
        const report = await runMultiCall(names, (name) =>
          client.v3Post("/checklist-items", { checklistId: checklist_id, name }),
        );
        return JSON.stringify(report, null, 2);
      },
    });
  }

  const UpdateChecklistItemSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID (kept for caller compatibility)"),
    item_id: idSchema.describe("Checklist item ID"),
    name: z.string().describe("New item name"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_checklist_item")) {
    server.addTool({
      name: "niftypm_update_checklist_item",
      description: "Rename a checklist item",
      parameters: UpdateChecklistItemSchema,
      execute: async ({ item_id, name, expected_updated_at }: z.infer<typeof UpdateChecklistItemSchema>) => {
        const body: Record<string, unknown> = { name };
        if (expected_updated_at !== undefined) {
          body.expectedUpdatedAt = expected_updated_at;
        }
        const result = await client.v3Patch(`/checklist-items/${item_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  const ToggleChecklistItemSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID (kept for caller compatibility)"),
    item_id: idSchema.describe("Checklist item ID"),
    completed: z.boolean().describe("Set true to mark complete, false to uncomplete"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_toggle_checklist_item")) {
    server.addTool({
      name: "niftypm_toggle_checklist_item",
      description: "Toggle the completion status of a checklist item",
      parameters: ToggleChecklistItemSchema,
      execute: async ({ item_id, completed, expected_updated_at }: z.infer<typeof ToggleChecklistItemSchema>) => {
        const body: Record<string, unknown> = { completed };
        if (expected_updated_at !== undefined) {
          body.expectedUpdatedAt = expected_updated_at;
        }
        const result = await client.v3Patch(`/checklist-items/${item_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  const DeleteChecklistItemSchema = z.object({
    checklist_id: idSchema.describe("Checklist ID (kept for caller compatibility)"),
    item_id: idSchema.describe("Checklist item ID to delete"),
  });

  if (!disabledTools.includes("niftypm_delete_checklist_item")) {
    server.addTool({
      name: "niftypm_delete_checklist_item",
      description: "Delete a single checklist item",
      parameters: DeleteChecklistItemSchema,
      execute: async ({ item_id }: z.infer<typeof DeleteChecklistItemSchema>) => {
        const result = await client.v3Delete(`/checklist-items/${item_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
