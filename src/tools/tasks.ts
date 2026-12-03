/**
 * NiftyPM Tasks Tools
 * MCP tools for managing tasks in NiftyPM.
 * 22 tools use NiftyPM API v3 (/api/v3/tasks); niftypm_clone_task stays on v1.0.
 */

import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { NiftyPMClient } from "../client.js";
import {
  assertNoOffset,
  assertSupportedInputs,
  assertValidV3Limit,
  LEGACY_V1_NOTICE,
  runMultiCall,
} from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

/**
 * Inputs on niftypm_list_tasks with no v3 counterpart in OpenAPI 0.185.0:
 * - include_subtasks: v3 always returns subtasks alongside parents
 * - meeting_id: no meeting filter on GET /api/v3/tasks
 * - completed_by: no completedBy filter on GET /api/v3/tasks
 * - include_archived: replaced by boolean `archived` -> `archived[eq]`
 * - order: replaced by `sort` with `-` prefix or `:asc`/`:desc` suffix
 * - from, to: replaced by field-specific date filters (completedAt, archivedAt, dueAt, startAt)
 *
 * niftypm_create_task: all inputs map to POST /api/v3/tasks (no unsupported legacy inputs).
 * niftypm_update_task: `assignees` is rejected on PATCH (whole-set replacement risk; use
 *   niftypm_assign_task / niftypm_unassign_task instead).
 */
const UNSUPPORTED_LIST_TASK_INPUTS = [
  "include_subtasks",
  "meeting_id",
  "completed_by",
  "include_archived",
  "order",
  "from",
  "to",
] as const;

function mapListTasksQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);
  assertSupportedInputs(params, UNSUPPORTED_LIST_TASK_INPUTS, "niftypm_list_tasks");

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query.projectId = params.project_id;
  if (params.project_ids !== undefined) query["projectId[in]"] = params.project_ids;
  if (params.task_group_id !== undefined) query["statusId[eq]"] = params.task_group_id;
  if (params.member_id !== undefined) query["assigneeId[eq]"] = params.member_id;
  if (params.assignee_ids !== undefined) query["assigneeId[in]"] = params.assignee_ids.join(",");
  if (params.milestone_id !== undefined) query["listId[eq]"] = params.milestone_id;
  if (params.completed !== undefined) query["completed[eq]"] = params.completed;
  if (params.archived !== undefined) query["archived[eq]"] = params.archived;
  if (params.task_id !== undefined) query["id[eq]"] = params.task_id;
  if (params.archived_from !== undefined) query["archivedAt[gte]"] = params.archived_from;
  if (params.archived_to !== undefined) query["archivedAt[lte]"] = params.archived_to;
  if (params.completed_from !== undefined) query["completedAt[gte]"] = params.completed_from;
  if (params.completed_to !== undefined) query["completedAt[lte]"] = params.completed_to;
  if (params.due_from !== undefined) query["dueAt[gte]"] = params.due_from;
  if (params.due_to !== undefined) query["dueAt[lte]"] = params.due_to;
  if (params.expand !== undefined) query.expand = params.expand;
  if (params.sort !== undefined) query.sort = params.sort;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapCreateTaskBody(params: Record<string, any>, projectId?: string): Record<string, any> {
  const body: Record<string, any> = {
    name: params.name,
    statusId: params.task_group_id,
  };
  const resolvedProjectId = params.project_id ?? projectId;
  if (resolvedProjectId !== undefined) body.projectId = resolvedProjectId;
  if (params.description !== undefined) body.description = params.description;
  if (params.assignees !== undefined) body.assignees = params.assignees;
  if (params.due_date !== undefined) body.dueAt = params.due_date;
  if (params.start_date !== undefined) body.startAt = params.start_date;
  if (params.milestone_id !== undefined) body.listId = params.milestone_id;
  if (params.labels !== undefined) body.labels = params.labels;
  if (params.story_points !== undefined) body.storyPoints = params.story_points;
  if (params.task_id !== undefined) body.parentTaskId = params.task_id;
  return body;
}

function mapUpdateTaskBody(params: Record<string, any>): Record<string, any> {
  if (params.assignees !== undefined) {
    throw new Error(
      "niftypm_update_task: 'assignees' cannot be sent on v3 PATCH because it replaces the whole set. Use niftypm_assign_task or niftypm_unassign_task instead.",
    );
  }
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.description !== undefined) body.description = params.description;
  if (params.due_date !== undefined) body.dueAt = params.due_date;
  if (params.start_date !== undefined) body.startAt = params.start_date;
  if (params.dependency !== undefined) body.dependencyId = params.dependency;
  if (params.milestone_id !== undefined) body.listId = params.milestone_id;
  if (params.story_points !== undefined) body.storyPoints = params.story_points;
  if (params.expected_updated_at !== undefined) body.expectedUpdatedAt = params.expected_updated_at;
  return body;
}

function computeFractionalOrder(
  neighbours: Array<{ id?: string; order?: number | null }>,
  excludeId: string,
  position: number,
): number {
  const others = neighbours.filter((t) => t.id !== excludeId);
  if (others.length === 0) return 100;

  const rankOf = (idx: number): number => {
    const raw = others[idx]?.order;
    return typeof raw === "number" && Number.isFinite(raw) ? raw : (idx + 1) * 100;
  };

  if (position <= 0) {
    const first = rankOf(0);
    return first > 0 ? first / 2 : first - 100;
  }
  if (position >= others.length) {
    return rankOf(others.length - 1) + 100;
  }
  return (rankOf(position - 1) + rankOf(position)) / 2;
}

function computeBatchFractionalOrders(
  neighbours: Array<{ id?: string; order?: number | null }>,
  excludeIds: ReadonlySet<string>,
  position: number,
  count: number,
): number[] {
  if (count === 0) return [];
  const others = neighbours.filter((t) => !t.id || !excludeIds.has(t.id));

  if (others.length === 0) {
    return Array.from({ length: count }, (_, i) => 100 * (i + 1));
  }

  const rankOf = (idx: number): number => {
    const raw = others[idx]?.order;
    return typeof raw === "number" && Number.isFinite(raw) ? raw : (idx + 1) * 100;
  };

  if (position <= 0) {
    const upper = rankOf(0);
    if (upper > 0) {
      const ranks = Array.from({ length: count }, (_, i) => (upper * (i + 1)) / (count + 1));
      let prev = 0;
      for (const r of ranks) {
        if (!(r > prev && r < upper)) {
          throw new Error(
            `Cannot allocate ${count} distinct fractional order rank(s) below ${upper}: floating-point precision exhausted.`,
          );
        }
        prev = r;
      }
      return ranks;
    }
    return Array.from({ length: count }, (_, i) => upper - (count - i) * 100);
  }

  if (position >= others.length) {
    const lower = rankOf(others.length - 1);
    return Array.from({ length: count }, (_, i) => lower + (i + 1) * 100);
  }

  const lower = rankOf(position - 1);
  const upper = rankOf(position);
  if (upper <= lower) {
    throw new Error(
      `Cannot allocate ${count} order rank(s) at position ${position}: neighbour ranks are not strictly increasing (${lower} >= ${upper}).`,
    );
  }

  const ranks = Array.from(
    { length: count },
    (_, i) => lower + ((upper - lower) * (i + 1)) / (count + 1),
  );
  let prev = lower;
  for (const r of ranks) {
    if (!(r > prev && r < upper)) {
      throw new Error(
        `Cannot allocate ${count} distinct fractional order rank(s) between ${lower} and ${upper}: floating-point precision exhausted.`,
      );
    }
    prev = r;
  }
  return ranks;
}

async function mergeAndPatchTaskCustomField(
  client: NiftyPMClient,
  taskId: string,
  fieldId: string,
  value: unknown,
): Promise<unknown> {
  const task = await client.v3Get<{
    updatedAt?: string;
    customFields?: Array<{ customFieldId?: string; id?: string; value?: unknown }>;
  }>(`/tasks/${taskId}`, { expand: "customFields" });

  const existing = Array.isArray(task?.customFields) ? task.customFields : [];
  const nextValue = value === null || value === undefined ? "" : String(value);
  const merged: Array<{ customFieldId: string; value: string }> = [];
  let replaced = false;

  for (const entry of existing) {
    const entryId = entry.customFieldId ?? entry.id;
    if (!entryId) continue;
    if (entryId === fieldId) {
      merged.push({ customFieldId: fieldId, value: nextValue });
      replaced = true;
    } else {
      merged.push({
        customFieldId: entryId,
        value: entry.value === null || entry.value === undefined ? "" : String(entry.value),
      });
    }
  }
  if (!replaced) {
    merged.push({ customFieldId: fieldId, value: nextValue });
  }

  const body: Record<string, unknown> = { customFields: merged };
  if (task?.updatedAt) {
    body.expectedUpdatedAt = task.updatedAt;
  }

  return client.v3Patch(`/tasks/${taskId}`, body);
}

export function registerTasksTools(server: FastMCP, client: NiftyPMClient, disabledTools: string[] = []) {
  // List tasks
  const ListTasksSchema = z.object({
    project_id: idSchema.optional().describe("Filter by project ID"),
    task_group_id: idSchema.optional().describe("Filter by task group/status ID"),
    member_id: idSchema.optional().describe("Filter by assigned member ID"),
    milestone_id: idSchema.optional().describe("Filter by milestone/list ID"),
    completed: z.boolean().optional().describe("Filter by completion status"),
    archived: z.boolean().optional().describe("Filter by archived status"),
    limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
    cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
    offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
    include_subtasks: z.string().optional().describe("Deprecated on v3 (subtasks are always returned)"),
    task_id: idSchema.optional().describe("Filter to a single task by internal ID"),
    meeting_id: idSchema.optional().describe("Deprecated on v3 (no meeting filter)"),
    completed_by: idSchema.optional().describe("Deprecated on v3 (no completedBy filter)"),
    include_archived: z.string().optional().describe("Deprecated on v3 (use archived boolean)"),
    order: z.string().optional().describe("Deprecated on v3 (use sort with '-' prefix)"),
    sort: z.string().optional().describe("Sort field (e.g. 'order', '-updatedAt')"),
    from: z.string().optional().describe("Deprecated on v3"),
    to: z.string().optional().describe("Deprecated on v3"),
    archived_from: z.string().optional().describe("Archived date range start (ISO 8601)"),
    archived_to: z.string().optional().describe("Archived date range end (ISO 8601)"),
    completed_from: z.string().optional().describe("Completed date range start (ISO 8601)"),
    completed_to: z.string().optional().describe("Completed date range end (ISO 8601)"),
    due_from: z.string().optional().describe("Due date range start (ISO 8601)"),
    due_to: z.string().optional().describe("Due date range end (ISO 8601)"),
    expand: z.string().optional().describe("Comma-separated relations to expand (e.g. 'labels,assignees')"),
    project_ids: z.string().optional().describe("Comma-separated project IDs for multi-project filter"),
    assignee_ids: z.array(z.string()).optional().describe("Array of member IDs for multi-assignee filter"),
  });

  if (!disabledTools.includes("niftypm_list_tasks")) {
    server.addTool({
      name: "niftypm_list_tasks",
      description: "List tasks with optional filters (project, member, milestone, status)",
      parameters: ListTasksSchema,
      execute: async (params: z.infer<typeof ListTasksSchema>) => {
        const query = mapListTasksQuery(params);
        const tasks = await client.v3List("/tasks", query);
        return JSON.stringify(tasks, null, 2);
      },
    });
  }

  // Get task by ID
  const GetTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
  });

  if (!disabledTools.includes("niftypm_get_task")) {
    server.addTool({
      name: "niftypm_get_task",
      description: "Get a specific task by ID",
      parameters: GetTaskSchema,
      execute: async ({ task_id }: z.infer<typeof GetTaskSchema>) => {
        const task = await client.v3Get(`/tasks/${task_id}`);
        return JSON.stringify(task, null, 2);
      },
    });
  }

  // Create task
  const CreateTaskSchema = z.object({
    name: z.string().describe("Task name"),
    task_group_id: idSchema.describe("Task group/status ID (required)"),
    project_id: idSchema.optional().describe("Project ID (optional; resolved automatically from task_group_id if omitted)"),
    description: z.string().optional().describe("Task description"),
    assignees: z.array(idSchema).optional().describe("Array of member IDs to assign"),
    due_date: z.string().optional().describe("Due date (ISO 8601 format)"),
    start_date: z.string().optional().describe("Start date (ISO 8601 format)"),
    milestone_id: idSchema.optional().describe("Milestone/list ID"),
    labels: z.array(idSchema).optional().describe("Array of label IDs"),
    story_points: z.number().optional().describe("Story points"),
    task_id: idSchema.optional().describe("Parent task ID if creating a subtask"),
  });

  if (!disabledTools.includes("niftypm_create_task")) {
    server.addTool({
      name: "niftypm_create_task",
      description: "Create a new task or subtask",
      parameters: CreateTaskSchema,
      execute: async (params: z.infer<typeof CreateTaskSchema>) => {
        let projectId = params.project_id;
        if (!projectId) {
          const status = await client.v3Get<{ projectId?: string }>(
            `/statuses/${params.task_group_id}`,
          );
          projectId = status?.projectId;
        }
        const task = await client.v3Post("/tasks", mapCreateTaskBody(params, projectId));
        return JSON.stringify(task, null, 2);
      },
    });
  }

  // Update task
  const UpdateTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    name: z.string().optional().describe("Task name"),
    description: z.string().optional().describe("Task description"),
    due_date: z.string().optional().describe("Due date (ISO 8601 format)"),
    start_date: z.string().optional().describe("Start date (ISO 8601 format)"),
    dependency: idSchema.optional().describe("Predecessor task ID this task depends on (blocking dependency)"),
    milestone_id: idSchema.optional().describe("Milestone/list ID"),
    assignees: z.array(idSchema).optional().describe("Not allowed on v3 PATCH; use niftypm_assign_task / niftypm_unassign_task"),
    story_points: z.number().optional().describe("Story points"),
    expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_task")) {
    server.addTool({
      name: "niftypm_update_task",
      description: "Update an existing task",
      parameters: UpdateTaskSchema,
      execute: async ({ task_id, ...params }: z.infer<typeof UpdateTaskSchema>) => {
        const body = mapUpdateTaskBody(params);
        const task = await client.v3Patch(`/tasks/${task_id}`, body);
        return JSON.stringify(task, null, 2);
      },
    });
  }

  // Delete task
  const DeleteTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
  });

  if (!disabledTools.includes("niftypm_delete_task")) {
    server.addTool({
      name: "niftypm_delete_task",
      description: "Delete a task",
      parameters: DeleteTaskSchema,
      execute: async ({ task_id }: z.infer<typeof DeleteTaskSchema>) => {
        const result = await client.v3Delete(`/tasks/${task_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Delete multiple tasks (multi-call on v3)
  const DeleteTasksSchema = z.object({
    task_ids: z.array(idSchema).min(1).describe("Array of task IDs to delete"),
    project_id: idSchema.optional().describe("Project ID (kept for caller compatibility)"),
  });

  if (!disabledTools.includes("niftypm_delete_tasks")) {
    server.addTool({
      name: "niftypm_delete_tasks",
      description: "Delete multiple tasks (one v3 DELETE per task, reporting each outcome)",
      parameters: DeleteTasksSchema,
      execute: async ({ task_ids }: z.infer<typeof DeleteTasksSchema>) => {
        const report = await runMultiCall(task_ids, (id) => client.v3Delete(`/tasks/${id}`));
        return JSON.stringify(report, null, 2);
      },
    });
  }

  // Complete task
  const CompleteTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_complete_task")) {
    server.addTool({
      name: "niftypm_complete_task",
      description: "Mark a task as complete",
      parameters: CompleteTaskSchema,
      execute: async ({ task_id, expected_updated_at }: z.infer<typeof CompleteTaskSchema>) => {
        const body: Record<string, unknown> = { completed: true };
        if (expected_updated_at !== undefined) body.expectedUpdatedAt = expected_updated_at;
        const result = await client.v3Patch(`/tasks/${task_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Archive task
  const ArchiveTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_archive_task")) {
    server.addTool({
      name: "niftypm_archive_task",
      description: "Archive a task",
      parameters: ArchiveTaskSchema,
      execute: async ({ task_id, expected_updated_at }: z.infer<typeof ArchiveTaskSchema>) => {
        const body: Record<string, unknown> = { archived: true };
        if (expected_updated_at !== undefined) body.expectedUpdatedAt = expected_updated_at;
        const result = await client.v3Patch(`/tasks/${task_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Get personal tasks
  const GetPersonalTasksSchema = z.object({
    limit: z.number().int().min(1).max(200).optional().default(25).describe("Number of results to return (1-200, default 25)"),
    cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
    offset: z.number().min(0).optional().default(0).describe("Deprecated (rejected if non-zero); use cursor instead"),
    completed: z.boolean().optional().describe("Filter by completion status"),
  });

  if (!disabledTools.includes("niftypm_get_personal_tasks")) {
    server.addTool({
      name: "niftypm_get_personal_tasks",
      description: "List personal tasks assigned to the current user",
      parameters: GetPersonalTasksSchema,
      execute: async (params: z.infer<typeof GetPersonalTasksSchema>) => {
        assertNoOffset(params.offset);
        assertValidV3Limit(params.limit);
        const query: Record<string, any> = { scope: "personal" };
        if (params.limit !== undefined) query.limit = params.limit;
        if (params.cursor !== undefined) query.cursor = params.cursor;
        if (params.completed !== undefined) query["completed[eq]"] = params.completed;
        const tasks = await client.v3List("/tasks", query);
        return JSON.stringify(tasks, null, 2);
      },
    });
  }

  // Create personal task
  const CreatePersonalTaskSchema = z.object({
    name: z.string().describe("Task name"),
    description: z.string().optional().describe("Task description"),
    due_date: z.string().optional().describe("Due date (ISO 8601 format)"),
  });

  if (!disabledTools.includes("niftypm_create_personal_task")) {
    server.addTool({
      name: "niftypm_create_personal_task",
      description: "Create a new personal task",
      parameters: CreatePersonalTaskSchema,
      execute: async ({ name, description, due_date }: z.infer<typeof CreatePersonalTaskSchema>) => {
        const body: Record<string, unknown> = { name };
        if (description !== undefined) body.description = description;
        if (due_date !== undefined) body.dueAt = due_date;
        const task = await client.v3Post("/tasks", body);
        return JSON.stringify(task, null, 2);
      },
    });
  }

  // Link task
  const LinkTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    linked_task_id: idSchema.describe("ID of the task to link to"),
  });

  if (!disabledTools.includes("niftypm_link_task")) {
    server.addTool({
      name: "niftypm_link_task",
      description: "Link a task to another task",
      parameters: LinkTaskSchema,
      execute: async ({ task_id, linked_task_id }: z.infer<typeof LinkTaskSchema>) => {
        const result = await client.v3Post(`/tasks/${task_id}/connected-tasks`, {
          ids: [linked_task_id],
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Update task milestone
  const UpdateTaskMilestoneSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    milestone_id: idSchema.optional().describe("Milestone/list ID (omit to remove)"),
    expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_task_milestone")) {
    server.addTool({
      name: "niftypm_update_task_milestone",
      description: "Update the milestone for a task",
      parameters: UpdateTaskMilestoneSchema,
      execute: async ({ task_id, milestone_id, expected_updated_at }: z.infer<typeof UpdateTaskMilestoneSchema>) => {
        const body: Record<string, unknown> = { listId: milestone_id ?? null };
        if (expected_updated_at !== undefined) body.expectedUpdatedAt = expected_updated_at;
        const result = await client.v3Patch(`/tasks/${task_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Move single task
  const MoveTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    target_task_group_id: idSchema.describe("Target Task Group/Status ID"),
    position: z.number().optional().describe("Position in the target group (0-based)"),
    expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_move_task")) {
    server.addTool({
      name: "niftypm_move_task",
      description: "Move a task to a different task group/status",
      parameters: MoveTaskSchema,
      execute: async ({ task_id, target_task_group_id, position, expected_updated_at }: z.infer<typeof MoveTaskSchema>) => {
        const body: Record<string, unknown> = { statusId: target_task_group_id };
        if (position !== undefined) {
          const neighbours = await client.v3ListAll<{ id?: string; order?: number | null }>(
            "/tasks",
            { "statusId[eq]": target_task_group_id, sort: "order" },
          );
          body.order = computeFractionalOrder(neighbours, task_id, position);
        }
        if (expected_updated_at !== undefined) body.expectedUpdatedAt = expected_updated_at;
        const result = await client.v3Patch(`/tasks/${task_id}`, body);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Move multiple tasks
  const MoveTasksSchema = z.object({
    task_ids: z.array(idSchema).describe("Array of Task IDs to move"),
    target_task_group_id: idSchema.describe("Target Task Group/Status ID"),
    position: z.number().optional().describe("Position in the target group (0-based)"),
  });

  if (!disabledTools.includes("niftypm_move_tasks")) {
    server.addTool({
      name: "niftypm_move_tasks",
      description: "Move multiple tasks to a different task group/status (one v3 PATCH per task)",
      parameters: MoveTasksSchema,
      execute: async ({ task_ids, target_task_group_id, position }: z.infer<typeof MoveTasksSchema>) => {
        let orders: number[] | undefined;
        if (position !== undefined) {
          const neighbours = await client.v3ListAll<{ id?: string; order?: number | null }>(
            "/tasks",
            { "statusId[eq]": target_task_group_id, sort: "order" },
          );
          orders = computeBatchFractionalOrders(neighbours, new Set(task_ids), position, task_ids.length);
        }

        let offsetIdx = 0;
        const report = await runMultiCall(task_ids, (id) => {
          const body: Record<string, unknown> = { statusId: target_task_group_id };
          if (orders !== undefined) {
            body.order = orders[offsetIdx];
            offsetIdx += 1;
          }
          return client.v3Patch(`/tasks/${id}`, body);
        });
        return JSON.stringify(report, null, 2);
      },
    });
  }

  // Assign task
  const AssignTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    member_id: idSchema.describe("Member ID to assign"),
  });

  if (!disabledTools.includes("niftypm_assign_task")) {
    server.addTool({
      name: "niftypm_assign_task",
      description: "Assign a user to a task",
      parameters: AssignTaskSchema,
      execute: async ({ task_id, member_id }: z.infer<typeof AssignTaskSchema>) => {
        const result = await client.v3Post(`/tasks/${task_id}/assignees`, { ids: [member_id] });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Unassign task
  const UnassignTaskSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    member_id: idSchema.describe("Member ID to unassign"),
  });

  if (!disabledTools.includes("niftypm_unassign_task")) {
    server.addTool({
      name: "niftypm_unassign_task",
      description: "Remove a user assignment from a task",
      parameters: UnassignTaskSchema,
      execute: async ({ task_id, member_id }: z.infer<typeof UnassignTaskSchema>) => {
        const result = await client.v3Post(`/tasks/${task_id}/assignees/remove`, {
          ids: [member_id],
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Add task labels
  const AddTaskLabelsSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    label_ids: z.array(z.string()).describe("Array of Label IDs to add"),
  });

  if (!disabledTools.includes("niftypm_add_task_labels")) {
    server.addTool({
      name: "niftypm_add_task_labels",
      description: "Add labels to a task",
      parameters: AddTaskLabelsSchema,
      execute: async ({ task_id, label_ids }: z.infer<typeof AddTaskLabelsSchema>) => {
        const result = await client.v3Post(`/tasks/${task_id}/labels`, { ids: label_ids });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Remove task labels
  const RemoveTaskLabelsSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    label_ids: z.array(z.string()).describe("Array of Label IDs to remove"),
  });

  if (!disabledTools.includes("niftypm_remove_task_labels")) {
    server.addTool({
      name: "niftypm_remove_task_labels",
      description: "Remove labels from a task",
      parameters: RemoveTaskLabelsSchema,
      execute: async ({ task_id, label_ids }: z.infer<typeof RemoveTaskLabelsSchema>) => {
        const result = await client.v3Post(`/tasks/${task_id}/labels/remove`, { ids: label_ids });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Add task field (read-merge-patch on v3)
  const AddTaskFieldSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    field_id: idSchema.describe("Field ID"),
    value: z.any().describe("Field value"),
  });

  if (!disabledTools.includes("niftypm_add_task_field")) {
    server.addTool({
      name: "niftypm_add_task_field",
      description: "Add a custom field value to a task",
      parameters: AddTaskFieldSchema,
      execute: async ({ task_id, field_id, value }: z.infer<typeof AddTaskFieldSchema>) => {
        const result = await mergeAndPatchTaskCustomField(client, task_id, field_id, value);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Get task fields
  const GetTaskFieldsSchema = z.object({
    task_id: idSchema.describe("Task ID"),
  });

  if (!disabledTools.includes("niftypm_get_task_fields")) {
    server.addTool({
      name: "niftypm_get_task_fields",
      description: "Get all custom fields for a task",
      parameters: GetTaskFieldsSchema,
      execute: async ({ task_id }: z.infer<typeof GetTaskFieldsSchema>) => {
        const result = await client.v3Get(`/tasks/${task_id}`, { expand: "customFields" });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Update task field (read-merge-patch on v3)
  const UpdateTaskFieldSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    field_id: idSchema.describe("Field ID"),
    value: z.any().describe("New field value"),
  });

  if (!disabledTools.includes("niftypm_update_task_field")) {
    server.addTool({
      name: "niftypm_update_task_field",
      description: "Update a custom field value for a task",
      parameters: UpdateTaskFieldSchema,
      execute: async ({ task_id, field_id, value }: z.infer<typeof UpdateTaskFieldSchema>) => {
        const result = await mergeAndPatchTaskCustomField(client, task_id, field_id, value);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Attach task document
  const AttachTaskDocumentSchema = z.object({
    task_id: idSchema.describe("Task ID"),
    document_id: idSchema.describe("Document ID to attach"),
  });

  if (!disabledTools.includes("niftypm_attach_task_document")) {
    server.addTool({
      name: "niftypm_attach_task_document",
      description: "Attach a document to a task",
      parameters: AttachTaskDocumentSchema,
      execute: async ({ task_id, document_id }: z.infer<typeof AttachTaskDocumentSchema>) => {
        const result = await client.v3Post(`/tasks/${task_id}/attach-document`, {
          documentId: document_id,
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Clone task (no v3 counterpart; stays on v1.0)
  const CloneTaskSchema = z.object({
    task_id: idSchema.describe("Task ID to clone"),
    target_task_group_id: idSchema.optional().describe("Target Task Group ID (defaults to current)"),
    name: z.string().optional().describe("New name for the cloned task"),
  });

  if (!disabledTools.includes("niftypm_clone_task")) {
    server.addTool({
      name: "niftypm_clone_task",
      description: `Clone/Copy a task. ${LEGACY_V1_NOTICE}`,
      parameters: CloneTaskSchema,
      execute: async ({ task_id, ...params }: z.infer<typeof CloneTaskSchema>) => {
        const result = await client.post(`/api/v1.0/tasks/${task_id}/clone`, params);
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
