/**
 * NiftyPM Task Groups Tools
 * MCP tools for managing task groups (statuses) in NiftyPM via API v3
 * (/api/v3/statuses and /api/v3/tasks).
 */

import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { NiftyPMClient } from "../client.js";
import {
  assertNoOffset,
  assertValidV3Limit,
  runMultiCall,
} from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

function mapSort(sort: string): string {
  if (sort === "ascending") return "order";
  if (sort === "descending") return "-order";
  return sort;
}

/**
 * Map niftypm_list_taskgroups inputs to GET /api/v3/statuses query params.
 * All legacy task group list inputs map to v3 (except non-zero offset, rejected via assertNoOffset).
 */
function mapListTaskGroupsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query.projectId = params.project_id;
  if (params.archived !== undefined) query["archived[eq]"] = params.archived;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  if (params.sort !== undefined) query.sort = mapSort(params.sort);
  return query;
}

function mapCreateTaskGroupBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {
    name: params.name,
    projectId: params.project_id,
  };
  if (params.color !== undefined) body.color = params.color;
  if (params.order !== undefined) body.order = params.order;
  if (params.description !== undefined) body.description = params.description;
  if (params.archived !== undefined) body.archived = params.archived;
  if (params.requires_approval !== undefined) body.requiresApproval = params.requires_approval;
  return body;
}

function mapUpdateTaskGroupBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.color !== undefined) body.color = params.color;
  if (params.order !== undefined) body.order = params.order;
  if (params.description !== undefined) body.description = params.description;
  if (params.archived !== undefined) body.archived = params.archived;
  if (params.requires_approval !== undefined) body.requiresApproval = params.requires_approval;
  if (params.expected_updated_at !== undefined) body.expectedUpdatedAt = params.expected_updated_at;
  return body;
}

export function registerTaskGroupsTools(server: FastMCP, client: NiftyPMClient, disabledTools: string[] = []) {
  // List task groups
  const ListTaskGroupsSchema = z.object({
    project_id: idSchema.optional().describe("Project ID"),
    archived: z.boolean().optional().describe("Filter by archived status"),
    limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
    cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
    offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
    sort: z
      .string()
      .optional()
      .describe("Sort field (e.g. 'order', '-order', 'name', '-updatedAt'; legacy 'ascending'/'descending' map to 'order'/'-order')"),
  });

  if (!disabledTools.includes("niftypm_list_taskgroups")) {
    server.addTool({
      name: "niftypm_list_taskgroups",
      description: "List all task groups",
      parameters: ListTaskGroupsSchema,
      execute: async (params: z.infer<typeof ListTaskGroupsSchema>) => {
        const query = mapListTaskGroupsQuery(params);
        const groups = await client.v3List("/statuses", query);
        return JSON.stringify(groups, null, 2);
      },
    });
  }

  // Get task group by ID
  const GetTaskGroupSchema = z.object({
    taskgroup_id: idSchema.describe("Task group ID"),
  });

  if (!disabledTools.includes("niftypm_get_taskgroup")) {
    server.addTool({
      name: "niftypm_get_taskgroup",
      description: "Get a specific task group by ID",
      parameters: GetTaskGroupSchema,
      execute: async ({ taskgroup_id }: z.infer<typeof GetTaskGroupSchema>) => {
        const group = await client.v3Get(`/statuses/${taskgroup_id}`);
        return JSON.stringify(group, null, 2);
      },
    });
  }

  // Create task group
  const CreateTaskGroupSchema = z.object({
    name: z.string().describe("Task group name"),
    project_id: idSchema.describe("Project ID"),
    color: z.string().optional().describe("Hex colour (#RGB or #RRGGBB)"),
    order: z.number().optional().describe("Fractional rank of the status column within the project"),
    description: z.string().optional().describe("Status description (1-500 characters)"),
    archived: z.boolean().optional().describe("Whether this status column is archived"),
    requires_approval: z.boolean().optional().describe("Whether tasks entering this status need assignee approval"),
  });

  if (!disabledTools.includes("niftypm_create_taskgroup")) {
    server.addTool({
      name: "niftypm_create_taskgroup",
      description: "Create a new task group",
      parameters: CreateTaskGroupSchema,
      execute: async (params: z.infer<typeof CreateTaskGroupSchema>) => {
        const group = await client.v3Post("/statuses", mapCreateTaskGroupBody(params));
        return JSON.stringify(group, null, 2);
      },
    });
  }

  // Update task group
  const UpdateTaskGroupSchema = z.object({
    taskgroup_id: idSchema.describe("Task group ID"),
    name: z.string().optional().describe("Task group name"),
    color: z.string().optional().describe("Hex colour (#RGB or #RRGGBB)"),
    order: z.number().optional().describe("Fractional rank of the status column within the project"),
    description: z.string().optional().describe("Status description (1-500 characters)"),
    archived: z.boolean().optional().describe("Whether this status column is archived"),
    requires_approval: z.boolean().optional().describe("Whether tasks entering this status need assignee approval"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_taskgroup")) {
    server.addTool({
      name: "niftypm_update_taskgroup",
      description: "Update an existing task group",
      parameters: UpdateTaskGroupSchema,
      execute: async ({ taskgroup_id, ...params }: z.infer<typeof UpdateTaskGroupSchema>) => {
        const group = await client.v3Patch(`/statuses/${taskgroup_id}`, mapUpdateTaskGroupBody(params));
        return JSON.stringify(group, null, 2);
      },
    });
  }

  // Delete task group
  const DeleteTaskGroupSchema = z.object({
    taskgroup_id: idSchema.describe("Task group ID"),
  });

  if (!disabledTools.includes("niftypm_delete_taskgroup")) {
    server.addTool({
      name: "niftypm_delete_taskgroup",
      description: "Delete a task group",
      parameters: DeleteTaskGroupSchema,
      execute: async ({ taskgroup_id }: z.infer<typeof DeleteTaskGroupSchema>) => {
        const result = await client.v3Delete(`/statuses/${taskgroup_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // ── Task group task management ──────────────────────────────────────

  // Move taskgroup tasks (multi-call on v3)
  const MoveTaskGroupTasksSchema = z.object({
    taskgroup_id: idSchema.describe("Source Task Group ID"),
    target_taskgroup_id: idSchema.describe("Target Task Group ID"),
  });

  if (!disabledTools.includes("niftypm_move_taskgroup_tasks")) {
    server.addTool({
      name: "niftypm_move_taskgroup_tasks",
      description: "Move all tasks from one task group to another (one v3 PATCH per task, reporting each outcome)",
      parameters: MoveTaskGroupTasksSchema,
      execute: async ({ taskgroup_id, target_taskgroup_id }: z.infer<typeof MoveTaskGroupTasksSchema>) => {
        const tasks = await client.v3ListAll<{ id: string; updatedAt?: string }>("/tasks", {
          "statusId[eq]": taskgroup_id,
        });
        const report = await runMultiCall(tasks, (task) =>
          client.v3Patch(`/tasks/${task.id}`, {
            statusId: target_taskgroup_id,
            ...(task.updatedAt ? { expectedUpdatedAt: task.updatedAt } : {}),
          }),
        );
        return JSON.stringify(report, null, 2);
      },
    });
  }

  // ── Task group member assignment ────────────────────────────────────

  // Assign taskgroup members
  const AssignTaskGroupMembersSchema = z.object({
    taskgroup_id: idSchema.describe("Task Group ID"),
    member_ids: z.array(idSchema).describe("Array of Member IDs to assign"),
  });

  if (!disabledTools.includes("niftypm_assign_taskgroup_members")) {
    server.addTool({
      name: "niftypm_assign_taskgroup_members",
      description: "Set the assignees for all tasks in a task group",
      parameters: AssignTaskGroupMembersSchema,
      execute: async ({ taskgroup_id, member_ids }: z.infer<typeof AssignTaskGroupMembersSchema>) => {
        const result = await client.v3Post(`/statuses/${taskgroup_id}/assignees`, {
          ids: member_ids,
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Unassign taskgroup members
  const UnassignTaskGroupMembersSchema = z.object({
    taskgroup_id: idSchema.describe("Task Group ID"),
    member_ids: z.array(idSchema).describe("Array of Member IDs to remove"),
  });

  if (!disabledTools.includes("niftypm_unassign_taskgroup_members")) {
    server.addTool({
      name: "niftypm_unassign_taskgroup_members",
      description: "Remove members from all tasks in a task group",
      parameters: UnassignTaskGroupMembersSchema,
      execute: async ({ taskgroup_id, member_ids }: z.infer<typeof UnassignTaskGroupMembersSchema>) => {
        const result = await client.v3Post(`/statuses/${taskgroup_id}/assignees/remove`, {
          ids: member_ids,
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
