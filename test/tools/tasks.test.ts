/**
 * Contract tests for Tasks tools on NiftyPM API v3 (22 migrated tools + clone_task on v1.0).
 * Covers method, path, camelCase body, query mapping, multi-call reporting,
 * 429 stop, cursor/offset rules, unsupported inputs, and stale_write guidance.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerTasksTools } from "../../src/tools/tasks.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerTasksTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerTasksTools(server as any, client as any, []);
  });

  it("registers all 23 task tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(23);
    const names = server.getToolNames();
    expect(names).toContain("niftypm_list_tasks");
    expect(names).toContain("niftypm_get_task");
    expect(names).toContain("niftypm_create_task");
    expect(names).toContain("niftypm_update_task");
    expect(names).toContain("niftypm_delete_task");
    expect(names).toContain("niftypm_delete_tasks");
    expect(names).toContain("niftypm_complete_task");
    expect(names).toContain("niftypm_archive_task");
    expect(names).toContain("niftypm_get_personal_tasks");
    expect(names).toContain("niftypm_create_personal_task");
    expect(names).toContain("niftypm_link_task");
    expect(names).toContain("niftypm_update_task_milestone");
    expect(names).toContain("niftypm_move_task");
    expect(names).toContain("niftypm_move_tasks");
    expect(names).toContain("niftypm_assign_task");
    expect(names).toContain("niftypm_unassign_task");
    expect(names).toContain("niftypm_add_task_labels");
    expect(names).toContain("niftypm_remove_task_labels");
    expect(names).toContain("niftypm_add_task_field");
    expect(names).toContain("niftypm_get_task_fields");
    expect(names).toContain("niftypm_update_task_field");
    expect(names).toContain("niftypm_attach_task_document");
    expect(names).toContain("niftypm_clone_task");
  });

  // ── 1:1 tools ──────────────────────────────────────────────────────

  it("niftypm_list_tasks sends v3List /tasks with camelCase filters and cursor", async () => {
    const page = { data: [{ id: "t1", name: "Task 1" }], hasMore: true, nextCursor: "c2" };
    client.v3List.mockResolvedValueOnce(page);

    const raw = await server.getTool("niftypm_list_tasks")!.execute({
      project_id: "proj-1",
      task_group_id: "st-1",
      milestone_id: "ls-1",
      member_id: "m-1",
      completed: false,
      archived: false,
      limit: 200,
      cursor: "c1",
    });

    expect(client.v3List).toHaveBeenCalledWith("/tasks", {
      projectId: "proj-1",
      "statusId[eq]": "st-1",
      "listId[eq]": "ls-1",
      "assigneeId[eq]": "m-1",
      "completed[eq]": false,
      "archived[eq]": false,
      limit: 200,
      cursor: "c1",
    });
    expect(JSON.parse(raw)).toEqual(page);
  });

  it("niftypm_list_tasks rejects non-zero offset naming cursor without calling API", async () => {
    await expect(
      server.getTool("niftypm_list_tasks")!.execute({ project_id: "p1", offset: 100 }),
    ).rejects.toThrow(/cursor/i);
    expect(client.v3List).not.toHaveBeenCalled();
  });

  it("niftypm_get_task sends GET /tasks/:id", async () => {
    await server.getTool("niftypm_get_task")!.execute({ task_id: "task-123" });
    expect(client.v3Get).toHaveBeenCalledWith("/tasks/task-123");
  });

  it("niftypm_create_task maps snake_case inputs and explicit project_id to camelCase v3 body", async () => {
    await server.getTool("niftypm_create_task")!.execute({
      name: "Subtask",
      project_id: "proj-1",
      task_group_id: "s1",
      milestone_id: "l1",
      task_id: "p1",
      story_points: 3,
      due_date: "2026-06-01T00:00:00.000Z",
      start_date: "2026-05-01T00:00:00.000Z",
      assignees: ["m1"],
      labels: ["lb1"],
      description: "Details",
    });

    expect(client.v3Get).not.toHaveBeenCalled();
    expect(client.v3Post).toHaveBeenCalledWith("/tasks", {
      name: "Subtask",
      projectId: "proj-1",
      statusId: "s1",
      listId: "l1",
      parentTaskId: "p1",
      storyPoints: 3,
      dueAt: "2026-06-01T00:00:00.000Z",
      startAt: "2026-05-01T00:00:00.000Z",
      assignees: ["m1"],
      labels: ["lb1"],
      description: "Details",
    });
  });

  it("niftypm_create_task resolves projectId from GET /statuses/:id when project_id is omitted", async () => {
    client.v3Get.mockResolvedValueOnce({ id: "s1", projectId: "proj-resolved" });

    await server.getTool("niftypm_create_task")!.execute({
      name: "Legacy-call task",
      task_group_id: "s1",
    });

    expect(client.v3Get).toHaveBeenCalledWith("/statuses/s1");
    expect(client.v3Post).toHaveBeenCalledWith("/tasks", {
      name: "Legacy-call task",
      projectId: "proj-resolved",
      statusId: "s1",
    });
  });

  it("niftypm_update_task sends PATCH /tasks/:id with only supplied fields and expectedUpdatedAt", async () => {
    await server.getTool("niftypm_update_task")!.execute({
      task_id: "task-1",
      dependency: "task-0",
      milestone_id: "ms-1",
      story_points: 5,
      due_date: "2026-07-01T00:00:00.000Z",
      start_date: "2026-06-01T00:00:00.000Z",
      expected_updated_at: "2026-05-31T12:00:00.000Z",
    });

    expect(client.v3Patch).toHaveBeenCalledWith("/tasks/task-1", {
      dependencyId: "task-0",
      listId: "ms-1",
      storyPoints: 5,
      dueAt: "2026-07-01T00:00:00.000Z",
      startAt: "2026-06-01T00:00:00.000Z",
      expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
    });
  });

  it("niftypm_update_task rejects whole-set assignees on PATCH and never calls v3Patch", async () => {
    await expect(
      server.getTool("niftypm_update_task")!.execute({
        task_id: "task-1",
        assignees: ["m-1"],
      }),
    ).rejects.toThrow(/assignees/i);
    expect(client.v3Patch).not.toHaveBeenCalled();
  });

  it("niftypm_update_task surfaces stale_write error with re-read guidance", async () => {
    client.v3Patch.mockRejectedValueOnce(
      new NiftyPMV3Error(
        "NiftyPM API error (409) [stale_write]: Stale write. Read the record again and repeat the change.",
        409,
        "stale_write",
      ),
    );

    const err = await server
      .getTool("niftypm_update_task")!
      .execute({ task_id: "t1", name: "x", expected_updated_at: "2026-01-01T00:00:00.000Z" })
      .catch((e: Error) => e);
    expect((err as Error).message).toContain("stale_write");
    expect((err as Error).message).toMatch(/read .* again/i);
  });

  it("niftypm_delete_task sends DELETE /tasks/:id", async () => {
    await server.getTool("niftypm_delete_task")!.execute({ task_id: "task-1" });
    expect(client.v3Delete).toHaveBeenCalledWith("/tasks/task-1");
  });

  it("niftypm_complete_task sends PATCH /tasks/:id with { completed: true }", async () => {
    await server.getTool("niftypm_complete_task")!.execute({ task_id: "task-1" });
    expect(client.v3Patch).toHaveBeenCalledWith("/tasks/task-1", { completed: true });
  });

  it("niftypm_archive_task sends PATCH /tasks/:id with { archived: true }", async () => {
    await server.getTool("niftypm_archive_task")!.execute({ task_id: "task-1" });
    expect(client.v3Patch).toHaveBeenCalledWith("/tasks/task-1", { archived: true });
  });

  it("niftypm_get_personal_tasks sends v3List /tasks with scope=personal and rejects offset", async () => {
    await server.getTool("niftypm_get_personal_tasks")!.execute({
      limit: 25,
      completed: false,
      cursor: "cur_1",
    });
    expect(client.v3List).toHaveBeenCalledWith("/tasks", {
      scope: "personal",
      limit: 25,
      cursor: "cur_1",
      "completed[eq]": false,
    });

    await expect(
      server.getTool("niftypm_get_personal_tasks")!.execute({ offset: 25 }),
    ).rejects.toThrow(/cursor/i);
  });

  it("niftypm_create_personal_task sends POST /tasks without projectId", async () => {
    await server.getTool("niftypm_create_personal_task")!.execute({
      name: "My task",
      description: "Notes",
      due_date: "2026-08-01T00:00:00.000Z",
    });

    expect(client.v3Post).toHaveBeenCalledWith("/tasks", {
      name: "My task",
      description: "Notes",
      dueAt: "2026-08-01T00:00:00.000Z",
    });
  });

  it("niftypm_link_task sends POST /tasks/:id/connected-tasks with { ids }", async () => {
    await server.getTool("niftypm_link_task")!.execute({
      task_id: "t1",
      linked_task_id: "t2",
    });
    expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/connected-tasks", {
      ids: ["t2"],
    });
  });

  it("niftypm_update_task_milestone sends PATCH /tasks/:id with { listId }", async () => {
    await server.getTool("niftypm_update_task_milestone")!.execute({
      task_id: "t1",
      milestone_id: "ms1",
    });
    expect(client.v3Patch).toHaveBeenCalledWith("/tasks/t1", { listId: "ms1" });

    await server.getTool("niftypm_update_task_milestone")!.execute({
      task_id: "t1",
    });
    expect(client.v3Patch).toHaveBeenLastCalledWith("/tasks/t1", { listId: null });
  });

  it("niftypm_assign_task sends POST /tasks/:id/assignees with { ids }", async () => {
    await server.getTool("niftypm_assign_task")!.execute({
      task_id: "t1",
      member_id: "m1",
    });
    expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/assignees", { ids: ["m1"] });
  });

  it("niftypm_unassign_task sends POST /tasks/:id/assignees/remove with { ids }", async () => {
    await server.getTool("niftypm_unassign_task")!.execute({
      task_id: "t1",
      member_id: "m1",
    });
    expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/assignees/remove", { ids: ["m1"] });
  });

  it("niftypm_add_task_labels sends POST /tasks/:id/labels with { ids }", async () => {
    await server.getTool("niftypm_add_task_labels")!.execute({
      task_id: "t1",
      label_ids: ["lb1", "lb2"],
    });
    expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/labels", {
      ids: ["lb1", "lb2"],
    });
  });

  it("niftypm_remove_task_labels sends POST /tasks/:id/labels/remove with { ids }", async () => {
    await server.getTool("niftypm_remove_task_labels")!.execute({
      task_id: "t1",
      label_ids: ["lb1"],
    });
    expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/labels/remove", {
      ids: ["lb1"],
    });
  });

  it("niftypm_get_task_fields sends GET /tasks/:id?expand=customFields", async () => {
    await server.getTool("niftypm_get_task_fields")!.execute({ task_id: "t1" });
    expect(client.v3Get).toHaveBeenCalledWith("/tasks/t1", { expand: "customFields" });
  });

  it("niftypm_attach_task_document sends POST /tasks/:id/attach-document with { documentId }", async () => {
    await server.getTool("niftypm_attach_task_document")!.execute({
      task_id: "task-1",
      document_id: "doc-1",
    });
    expect(client.v3Post).toHaveBeenCalledWith("/tasks/task-1/attach-document", {
      documentId: "doc-1",
    });
  });

  // ── Multi-call tools (Task 4.3) ────────────────────────────────────

  describe("multi-call task tools", () => {
    it("niftypm_delete_tasks deletes each task via v3Delete and stops at first 429", async () => {
      client.v3Delete
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(
          new NiftyPMV3Error("NiftyPM API error (429): retry after 600 seconds", 429, "rate_limited", "600"),
        );

      const raw = await server.getTool("niftypm_delete_tasks")!.execute({
        task_ids: ["t1", "t2", "t3", "t4", "t5"],
      });

      expect(client.v3Delete).toHaveBeenCalledTimes(3);
      expect(client.v3Delete).toHaveBeenNthCalledWith(1, "/tasks/t1");
      expect(client.v3Delete).toHaveBeenNthCalledWith(2, "/tasks/t2");
      expect(client.v3Delete).toHaveBeenNthCalledWith(3, "/tasks/t3");

      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(2);
      expect(parsed.failed).toHaveLength(3);
      expect(parsed.failed[0].error).toContain("600");
      expect(parsed.failed[2].item).toBe("t5");
      expect(parsed.rateLimited).toBe(true);
    });

    it("niftypm_move_task reads target status neighbours and computes fractional order", async () => {
      client.v3ListAll.mockResolvedValueOnce([
        { id: "a", order: 100 },
        { id: "b", order: 200 },
      ]);

      await server.getTool("niftypm_move_task")!.execute({
        task_id: "t1",
        target_task_group_id: "st-2",
        position: 1,
      });

      expect(client.v3ListAll).toHaveBeenCalledWith("/tasks", {
        "statusId[eq]": "st-2",
        sort: "order",
      });
      expect(client.v3Patch).toHaveBeenCalledWith("/tasks/t1", {
        statusId: "st-2",
        order: 150,
      });
    });

    it("niftypm_move_tasks patches each task and stops on first 429", async () => {
      client.v3Patch
        .mockResolvedValueOnce({ id: "t1", statusId: "st-2" })
        .mockRejectedValueOnce(
          new NiftyPMV3Error("NiftyPM API error (429): retry after 300 seconds", 429, "rate_limited", "300"),
        );

      const raw = await server.getTool("niftypm_move_tasks")!.execute({
        task_ids: ["t1", "t2", "t3"],
        target_task_group_id: "st-2",
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.failed).toHaveLength(2);
      expect(parsed.rateLimited).toBe(true);
    });

    it("niftypm_move_tasks distributes strictly increasing ranks inside tight neighbour bounds (100, 100.001)", async () => {
      client.v3ListAll.mockResolvedValueOnce([
        { id: "a", order: 100 },
        { id: "b", order: 100.001 },
      ]);
      client.v3Patch
        .mockResolvedValueOnce({ id: "t1", statusId: "st-2" })
        .mockResolvedValueOnce({ id: "t2", statusId: "st-2" });

      await server.getTool("niftypm_move_tasks")!.execute({
        task_ids: ["t1", "t2"],
        target_task_group_id: "st-2",
        position: 1,
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      const order1 = client.v3Patch.mock.calls[0][1].order;
      const order2 = client.v3Patch.mock.calls[1][1].order;
      expect(order1).toBeGreaterThan(100);
      expect(order2).toBeGreaterThan(order1);
      expect(order2).toBeLessThan(100.001);
    });

    it("niftypm_move_tasks handles empty target group, position <= 0 (positive and non-positive upper), and position >= others.length", async () => {
      // Empty target group
      client.v3ListAll.mockResolvedValueOnce([]);
      await server.getTool("niftypm_move_tasks")!.execute({
        task_ids: ["t1", "t2"],
        target_task_group_id: "st-empty",
        position: 0,
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/t1", { statusId: "st-empty", order: 100 });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/t2", { statusId: "st-empty", order: 200 });

      client.v3Patch.mockClear();

      // position <= 0 with upper > 0
      client.v3ListAll.mockResolvedValueOnce([{ id: "a", order: 30 }]);
      await server.getTool("niftypm_move_tasks")!.execute({
        task_ids: ["t1", "t2"],
        target_task_group_id: "st-top",
        position: 0,
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/t1", { statusId: "st-top", order: 10 });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/t2", { statusId: "st-top", order: 20 });

      client.v3Patch.mockClear();

      // position <= 0 with upper <= 0
      client.v3ListAll.mockResolvedValueOnce([{ id: "a", order: 0 }]);
      await server.getTool("niftypm_move_tasks")!.execute({
        task_ids: ["t1", "t2"],
        target_task_group_id: "st-neg",
        position: 0,
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/t1", { statusId: "st-neg", order: -200 });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/t2", { statusId: "st-neg", order: -100 });

      client.v3Patch.mockClear();

      // position >= others.length
      client.v3ListAll.mockResolvedValueOnce([{ id: "a", order: 500 }]);
      await server.getTool("niftypm_move_tasks")!.execute({
        task_ids: ["t1", "t2"],
        target_task_group_id: "st-end",
        position: 5,
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/t1", { statusId: "st-end", order: 600 });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/t2", { statusId: "st-end", order: 700 });
    });

    it("niftypm_move_tasks rejects before any PATCH when neighbour bounds are non-increasing or float precision is exhausted", async () => {
      // Equal neighbours (upper <= lower)
      client.v3ListAll.mockResolvedValueOnce([
        { id: "a", order: 100 },
        { id: "b", order: 100 },
      ]);
      await expect(
        server.getTool("niftypm_move_tasks")!.execute({
          task_ids: ["t1", "t2"],
          target_task_group_id: "st-2",
          position: 1,
        }),
      ).rejects.toThrow(/order|rank/i);
      expect(client.v3Patch).not.toHaveBeenCalled();

      // 1 ULP apart at 100: upper > lower, but cannot allocate 2 distinct floats strictly between them
      const oneUlp = 100 + 2 ** -46;
      expect(oneUlp).toBeGreaterThan(100);
      client.v3ListAll.mockResolvedValueOnce([
        { id: "a", order: 100 },
        { id: "b", order: oneUlp },
      ]);
      await expect(
        server.getTool("niftypm_move_tasks")!.execute({
          task_ids: ["t1", "t2"],
          target_task_group_id: "st-2",
          position: 1,
        }),
      ).rejects.toThrow(/precision|distinct|rank/i);
      expect(client.v3Patch).not.toHaveBeenCalled();
    });

    it("niftypm_add_task_field reads existing customFields and merges before PATCH", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "t1",
        customFields: [{ customFieldId: "cf-existing", value: "keep" }],
      });

      await server.getTool("niftypm_add_task_field")!.execute({
        task_id: "t1",
        field_id: "cf-new",
        value: 42,
      });

      expect(client.v3Get).toHaveBeenCalledWith("/tasks/t1", { expand: "customFields" });
      expect(client.v3Patch).toHaveBeenCalledWith("/tasks/t1", {
        customFields: [
          { customFieldId: "cf-existing", value: "keep" },
          { customFieldId: "cf-new", value: "42" },
        ],
      });
    });

    it("niftypm_add_task_field forwards expectedUpdatedAt from GET when updatedAt is present", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "t1",
        updatedAt: "2026-06-01T10:00:00.000Z",
        customFields: [{ customFieldId: "cf-existing", value: "keep" }],
      });

      await server.getTool("niftypm_add_task_field")!.execute({
        task_id: "t1",
        field_id: "cf-new",
        value: "hello",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/tasks/t1", {
        customFields: [
          { customFieldId: "cf-existing", value: "keep" },
          { customFieldId: "cf-new", value: "hello" },
        ],
        expectedUpdatedAt: "2026-06-01T10:00:00.000Z",
      });
    });

    it("niftypm_update_task_field forwards expectedUpdatedAt and surfaces stale_write re-read guidance", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "t1",
        updatedAt: "2026-06-01T10:00:00.000Z",
        customFields: [{ customFieldId: "cf-1", value: "old" }],
      });
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (409) [stale_write]: Stale write. Read the record again and repeat the change.",
          409,
          "stale_write",
        ),
      );

      const err = await server
        .getTool("niftypm_update_task_field")!
        .execute({ task_id: "t1", field_id: "cf-1", value: "new" })
        .catch((e: Error) => e);

      expect(client.v3Patch).toHaveBeenCalledWith("/tasks/t1", {
        customFields: [{ customFieldId: "cf-1", value: "new" }],
        expectedUpdatedAt: "2026-06-01T10:00:00.000Z",
      });
      expect((err as Error).message).toContain("stale_write");
      expect((err as Error).message).toMatch(/read .* again/i);
    });

    it("niftypm_update_task_field reads existing customFields and updates the matching entry", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "t1",
        customFields: [
          { customFieldId: "cf-1", value: "old" },
          { customFieldId: "cf-2", value: "untouched" },
        ],
      });

      await server.getTool("niftypm_update_task_field")!.execute({
        task_id: "t1",
        field_id: "cf-1",
        value: "updated",
      });

      expect(client.v3Get).toHaveBeenCalledWith("/tasks/t1", { expand: "customFields" });
      expect(client.v3Patch).toHaveBeenCalledWith("/tasks/t1", {
        customFields: [
          { customFieldId: "cf-1", value: "updated" },
          { customFieldId: "cf-2", value: "untouched" },
        ],
      });
    });
  });

  // ── Legacy v1.0 tool kept unchanged ─────────────────────────────────

  it("niftypm_clone_task stays on legacy POST /api/v1.0/tasks/:id/clone", async () => {
    await server.getTool("niftypm_clone_task")!.execute({
      task_id: "t1",
      name: "Clone",
    });

    expect(client.post).toHaveBeenCalledWith("/api/v1.0/tasks/t1/clone", {
      name: "Clone",
    });
    expect(client.v3Post).not.toHaveBeenCalled();
  });
});
