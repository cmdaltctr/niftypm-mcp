/**
 * NiftyPM Milestones Tools
 * MCP tools for managing milestones (lists) in NiftyPM.
 * 8 tools use NiftyPM API v3 (/api/v3/lists and /api/v3/tasks);
 * niftypm_move_milestone stays on v1.0 because projectId is immutable on v3.
 */

import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { NiftyPMClient } from "../client.js";
import {
  assertNoOffset,
  assertValidV3Limit,
  LEGACY_V1_NOTICE,
  runMultiCall,
} from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);
const isListSchema = z.union([z.boolean(), z.enum(["true", "false"])]);

const DATE_NOTE = "The roadmap shows a milestone only when both start_date and end_date are set.";
const MIN_MILESTONE_SPAN_MS = 2 * 86_400_000;

function parseIsList(value: boolean | string): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  throw new Error(
    `Invalid 'is_list' value (${value}). Pass true/'true' for flat lists or false/'false' for milestones.`,
  );
}

function mapSort(sort: string): string {
  if (sort === "ascending") return "order";
  if (sort === "descending") return "-order";
  return sort;
}

/**
 * Map niftypm_list_milestones inputs to GET /api/v3/lists query params.
 * `is_list` is inverted onto `isMilestone[eq]`. Non-zero `offset` is rejected via assertNoOffset.
 */
function mapListMilestonesQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query.projectId = params.project_id;
  if (params.is_list !== undefined) query["isMilestone[eq]"] = !parseIsList(params.is_list);
  if (params.archived !== undefined) query["archived[eq]"] = params.archived;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  if (params.sort !== undefined) query.sort = mapSort(params.sort);
  return query;
}

/**
 * Apply start_date/end_date/due_date mapping onto a v3 list body (`start` and `end`).
 * NiftyPM ignores `due_date`, so it is an alias for `end` and is never forwarded.
 * If both `end_date` and `due_date` are given, `end_date` wins.
 */
function applyMilestoneDates(
  body: Record<string, unknown>,
  params: { start_date?: string; end_date?: string; due_date?: string },
): void {
  if (params.start_date !== undefined) body.start = params.start_date;
  const end = params.end_date ?? params.due_date;
  if (end !== undefined) body.end = end;
}

function mapCreateMilestoneBody(params: Record<string, any>): Record<string, any> {
  const isMilestone = params.is_list !== undefined ? !parseIsList(params.is_list) : true;
  if (isMilestone) {
    const start = params.start_date;
    const end = params.end_date ?? params.due_date;
    if (!start || !end) {
      throw new Error(
        "niftypm_create_milestone: creating a milestone requires both start_date and end_date (or due_date). Pass is_list: true to create a flat list without dates.",
      );
    }
    const startMs = Date.parse(start);
    const endMs = Date.parse(end);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs - startMs < MIN_MILESTONE_SPAN_MS) {
      throw new Error(
        "niftypm_create_milestone: milestone end_date must be at least 2 days after start_date.",
      );
    }
  }

  const body: Record<string, any> = {
    name: params.name,
    projectId: params.project_id,
    isMilestone,
  };
  applyMilestoneDates(body, params);
  if (params.description !== undefined) body.description = params.description;
  if (params.color !== undefined) body.color = params.color;
  if (params.order !== undefined) body.order = params.order;
  if (params.archived !== undefined) body.archived = params.archived;
  if (params.dependency_id !== undefined) body.dependencyId = params.dependency_id;
  if (params.status_id !== undefined) body.statusId = params.status_id;
  if (params.assignees !== undefined) body.assignees = params.assignees;
  if (params.goals !== undefined) body.goals = params.goals;
  return body;
}

function mapUpdateMilestoneBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  applyMilestoneDates(body, params);
  if (params.description !== undefined) body.description = params.description;
  if (params.color !== undefined) body.color = params.color;
  if (params.order !== undefined) body.order = params.order;
  if (params.archived !== undefined) body.archived = params.archived;
  if (params.is_list !== undefined) body.isMilestone = !parseIsList(params.is_list);
  if (params.dependency_id !== undefined) body.dependencyId = params.dependency_id;
  if (params.expected_updated_at !== undefined) body.expectedUpdatedAt = params.expected_updated_at;
  return body;
}

export function registerMilestonesTools(server: FastMCP, client: NiftyPMClient, disabledTools: string[] = []) {
  // List milestones
  const ListMilestonesSchema = z.object({
    project_id: idSchema.optional().describe("Filter by project ID"),
    archived: z.boolean().optional().describe("Filter by archived status"),
    limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
    cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
    offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
    sort: z
      .string()
      .optional()
      .describe("Sort field (e.g. 'order', '-order', 'start', '-end', '-updatedAt'; legacy 'ascending'/'descending' map to 'order'/'-order')"),
    is_list: isListSchema
      .optional()
      .describe("List flag (pass true/'true' for flat lists, false/'false' for date-spanning milestones; inverted onto v3 isMilestone[eq])"),
  });

  if (!disabledTools.includes("niftypm_list_milestones")) {
    server.addTool({
      name: "niftypm_list_milestones",
      description: "List milestones in a project",
      parameters: ListMilestonesSchema,
      execute: async (params: z.infer<typeof ListMilestonesSchema>) => {
        const query = mapListMilestonesQuery(params);
        const milestones = await client.v3List("/lists", query);
        return JSON.stringify(milestones, null, 2);
      },
    });
  }

  // Get milestone by ID
  const GetMilestoneSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID"),
  });

  if (!disabledTools.includes("niftypm_get_milestone")) {
    server.addTool({
      name: "niftypm_get_milestone",
      description: "Get a specific milestone by ID",
      parameters: GetMilestoneSchema,
      execute: async ({ milestone_id }: z.infer<typeof GetMilestoneSchema>) => {
        const milestone = await client.v3Get(`/lists/${milestone_id}`);
        return JSON.stringify(milestone, null, 2);
      },
    });
  }

  // Create milestone
  const CreateMilestoneSchema = z.object({
    name: z.string().describe("Milestone name"),
    project_id: idSchema.describe("Project ID"),
    start_date: z.string().optional().describe("Start date (ISO 8601 format), sent to the API as start"),
    end_date: z.string().optional().describe("End date (ISO 8601 format), sent to the API as end"),
    due_date: z.string().optional().describe("Deprecated alias for end_date. Ignored when end_date is set"),
    description: z.string().optional().describe("Milestone description"),
    color: z.string().optional().describe("Hex colour (#RGB or #RRGGBB)"),
    order: z.number().optional().describe("Sort order within the project timeline"),
    archived: z.boolean().optional().describe("Whether this milestone/list is archived"),
    is_list: isListSchema
      .optional()
      .describe("Set true/'true' to create a flat list instead of a date-spanning milestone (defaults to isMilestone: true)"),
    dependency_id: idSchema.optional().describe("ID of the list that must finish before this one starts"),
    status_id: idSchema.optional().describe("Status ID to back this list as a column on the project board"),
    assignees: z.array(idSchema).optional().describe("Team member IDs assigned to this milestone/list"),
    goals: z.array(idSchema).optional().describe("Goal IDs this milestone/list contributes toward"),
  });

  if (!disabledTools.includes("niftypm_create_milestone")) {
    server.addTool({
      name: "niftypm_create_milestone",
      description: `Create a new milestone. ${DATE_NOTE}`,
      parameters: CreateMilestoneSchema,
      execute: async (params: z.infer<typeof CreateMilestoneSchema>) => {
        const milestone = await client.v3Post("/lists", mapCreateMilestoneBody(params));
        return JSON.stringify(milestone, null, 2);
      },
    });
  }

  // Update milestone
  const UpdateMilestoneSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID"),
    name: z.string().optional().describe("Milestone name"),
    start_date: z.string().optional().describe("Start date (ISO 8601 format), sent to the API as start"),
    end_date: z.string().optional().describe("End date (ISO 8601 format), sent to the API as end"),
    due_date: z.string().optional().describe("Deprecated alias for end_date. Ignored when end_date is set"),
    description: z.string().optional().describe("Milestone description"),
    color: z.string().optional().describe("Hex colour (#RGB or #RRGGBB)"),
    order: z.number().optional().describe("Sort order within the project timeline"),
    archived: z.boolean().optional().describe("Whether this milestone/list is archived"),
    is_list: isListSchema
      .optional()
      .describe("Toggle between flat list (true/'true') and milestone (false/'false'); inverted onto v3 isMilestone"),
    dependency_id: idSchema.optional().describe("ID of the list that must finish before this one starts"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_milestone")) {
    server.addTool({
      name: "niftypm_update_milestone",
      description: `Update an existing milestone. ${DATE_NOTE} Converting a flat list to a milestone (is_list: false) also requires start_date and end_date at least 2 days apart.`,
      parameters: UpdateMilestoneSchema,
      execute: async ({ milestone_id, ...params }: z.infer<typeof UpdateMilestoneSchema>) => {
        const milestone = await client.v3Patch(`/lists/${milestone_id}`, mapUpdateMilestoneBody(params));
        return JSON.stringify(milestone, null, 2);
      },
    });
  }

  // Delete milestone
  const DeleteMilestoneSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID"),
  });

  if (!disabledTools.includes("niftypm_delete_milestone")) {
    server.addTool({
      name: "niftypm_delete_milestone",
      description: "Delete a milestone",
      parameters: DeleteMilestoneSchema,
      execute: async ({ milestone_id }: z.infer<typeof DeleteMilestoneSchema>) => {
        const result = await client.v3Delete(`/lists/${milestone_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Archive milestone
  const ArchiveMilestoneSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_archive_milestone")) {
    server.addTool({
      name: "niftypm_archive_milestone",
      description: "Archive a milestone",
      parameters: ArchiveMilestoneSchema,
      execute: async ({ milestone_id, expected_updated_at }: z.infer<typeof ArchiveMilestoneSchema>) => {
        const body: Record<string, unknown> = { archived: true };
        if (expected_updated_at !== undefined) body.expectedUpdatedAt = expected_updated_at;
        const result = await client.v3Patch(`/lists/${milestone_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Move milestone to project (stays on legacy v1.0; projectId is immutable on v3)
  const MoveMilestoneSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID"),
    project_id: idSchema.describe("Target project ID"),
  });

  if (!disabledTools.includes("niftypm_move_milestone")) {
    server.addTool({
      name: "niftypm_move_milestone",
      description: `Move a milestone to another project. ${LEGACY_V1_NOTICE}`,
      parameters: MoveMilestoneSchema,
      execute: async ({ milestone_id, project_id }: z.infer<typeof MoveMilestoneSchema>) => {
        const result = await client.put(`/api/v1.0/milestones/${milestone_id}/move_to_project`, { project_id });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Tie tasks to milestone (multi-call on v3)
  const TieMilestoneTasksSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID"),
    task_ids: z.array(idSchema).min(1).describe("Array of task IDs to tie"),
  });

  if (!disabledTools.includes("niftypm_tie_milestone_tasks")) {
    server.addTool({
      name: "niftypm_tie_milestone_tasks",
      description: "Tie tasks to a milestone (one v3 PATCH per task, reporting each outcome)",
      parameters: TieMilestoneTasksSchema,
      execute: async ({ milestone_id, task_ids }: z.infer<typeof TieMilestoneTasksSchema>) => {
        const report = await runMultiCall(task_ids, (tid) =>
          client.v3Patch(`/tasks/${tid}`, { listId: milestone_id }),
        );
        return JSON.stringify(report, null, 2);
      },
    });
  }

  // Untie tasks from milestone (multi-call on v3)
  const UntieMilestoneTasksSchema = z.object({
    milestone_id: idSchema.describe("Milestone ID (verified against each task's current listId before untying)"),
    task_ids: z.array(idSchema).min(1).describe("Array of task IDs to untie"),
  });

  if (!disabledTools.includes("niftypm_untie_milestone_tasks")) {
    server.addTool({
      name: "niftypm_untie_milestone_tasks",
      description: "Untie tasks from a milestone (verifies current listId then sends one v3 PATCH per task, reporting each outcome)",
      parameters: UntieMilestoneTasksSchema,
      execute: async ({ milestone_id, task_ids }: z.infer<typeof UntieMilestoneTasksSchema>) => {
        const report = await runMultiCall(task_ids, async (tid) => {
          const task = await client.v3Get<{ listId?: string | null; updatedAt?: string }>(
            `/tasks/${tid}`,
          );
          if (task?.listId !== milestone_id) {
            throw new Error(
              `Task ${tid} is not assigned to milestone ${milestone_id} (current listId: ${task?.listId ?? "none"}).`,
            );
          }
          return client.v3Patch(`/tasks/${tid}`, {
            listId: null,
            ...(task.updatedAt ? { expectedUpdatedAt: task.updatedAt } : {}),
          });
        });
        return JSON.stringify(report, null, 2);
      },
    });
  }
}
