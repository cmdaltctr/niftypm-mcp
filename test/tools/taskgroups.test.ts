/**
 * Contract tests for Task Groups tools on NiftyPM API v3 (/api/v3/statuses & /api/v3/tasks).
 * Verifies tool names, parameter mapping, cursor/offset rules, partial PATCH updates,
 * multi-call move_taskgroup_tasks reporting, 429 stop, and assignee actions.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerTaskGroupsTools } from "../../src/tools/taskgroups.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerTaskGroupsTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerTaskGroupsTools(server as any, client as any, []);
  });

  it("registers all 8 task group tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(8);
    expect(server.getToolNames()).toEqual([
      "niftypm_list_taskgroups",
      "niftypm_get_taskgroup",
      "niftypm_create_taskgroup",
      "niftypm_update_taskgroup",
      "niftypm_delete_taskgroup",
      "niftypm_move_taskgroup_tasks",
      "niftypm_assign_taskgroup_members",
      "niftypm_unassign_taskgroup_members",
    ]);
  });

  describe("niftypm_list_taskgroups", () => {
    it("sends v3List GET /statuses with projectId and returns v3 envelope", async () => {
      const page = {
        data: [{ id: "st-1", name: "To Do", projectId: "proj-1" }],
        hasMore: true,
        nextCursor: "cur-2",
      };
      client.v3List.mockResolvedValueOnce(page);

      const tool = server.getTool("niftypm_list_taskgroups")!;
      const raw = await tool.execute({ project_id: "proj-1" });

      expect(client.v3List).toHaveBeenCalledWith("/statuses", {
        projectId: "proj-1",
      });
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("maps archived, limit, cursor, and sort params", async () => {
      const tool = server.getTool("niftypm_list_taskgroups")!;
      await tool.execute({
        project_id: "proj-1",
        archived: false,
        limit: 200,
        cursor: "cur-1",
        sort: "descending",
      });

      expect(client.v3List).toHaveBeenCalledWith("/statuses", {
        projectId: "proj-1",
        "archived[eq]": false,
        limit: 200,
        cursor: "cur-1",
        sort: "-order",
      });
    });

    it("maps sort 'ascending' to 'order' and forwards v3 sort fields", async () => {
      const tool = server.getTool("niftypm_list_taskgroups")!;
      await tool.execute({ project_id: "proj-1", sort: "ascending" });
      expect(client.v3List).toHaveBeenLastCalledWith("/statuses", {
        projectId: "proj-1",
        sort: "order",
      });

      await tool.execute({ project_id: "proj-1", sort: "-updatedAt" });
      expect(client.v3List).toHaveBeenLastCalledWith("/statuses", {
        projectId: "proj-1",
        sort: "-updatedAt",
      });
    });

    it("allows offset 0 without forwarding offset to v3", async () => {
      const tool = server.getTool("niftypm_list_taskgroups")!;
      await tool.execute({ project_id: "proj-1", offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/statuses", {
        projectId: "proj-1",
      });
    });

    it("rejects non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_taskgroups")!;
      await expect(
        tool.execute({ project_id: "proj-1", offset: 25 }),
      ).rejects.toThrow(/cursor/i);

      expect(client.v3List).not.toHaveBeenCalled();
      expect(client.get).not.toHaveBeenCalled();
    });

    it("rejects out-of-range limit without calling API", async () => {
      const tool = server.getTool("niftypm_list_taskgroups")!;
      await expect(
        tool.execute({ project_id: "proj-1", limit: 201 }),
      ).rejects.toThrow(/limit/i);

      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_taskgroup", () => {
    it("sends v3Get GET /statuses/:id", async () => {
      client.v3Get.mockResolvedValueOnce({ id: "tg-123", name: "To Do" });
      const tool = server.getTool("niftypm_get_taskgroup")!;
      const raw = await tool.execute({ taskgroup_id: "tg-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/statuses/tg-123");
      expect(JSON.parse(raw)).toEqual({ id: "tg-123", name: "To Do" });
    });
  });

  describe("niftypm_create_taskgroup", () => {
    it("sends v3Post POST /statuses with name and projectId", async () => {
      const tool = server.getTool("niftypm_create_taskgroup")!;
      await tool.execute({ name: "To Do", project_id: "proj-1" });

      expect(client.v3Post).toHaveBeenCalledWith("/statuses", {
        name: "To Do",
        projectId: "proj-1",
      });
    });

    it("forwards optional v3 status fields mapped to camelCase", async () => {
      const tool = server.getTool("niftypm_create_taskgroup")!;
      await tool.execute({
        name: "Review",
        project_id: "proj-1",
        color: "#00A99B",
        order: 150,
        description: "Awaiting peer review",
        archived: false,
        requires_approval: true,
      });

      expect(client.v3Post).toHaveBeenCalledWith("/statuses", {
        name: "Review",
        projectId: "proj-1",
        color: "#00A99B",
        order: 150,
        description: "Awaiting peer review",
        archived: false,
        requiresApproval: true,
      });
    });
  });

  describe("niftypm_update_taskgroup", () => {
    it("sends v3Patch PATCH /statuses/:id with only supplied fields", async () => {
      const tool = server.getTool("niftypm_update_taskgroup")!;
      await tool.execute({ taskgroup_id: "tg-1", name: "In Progress" });

      expect(client.v3Patch).toHaveBeenCalledWith("/statuses/tg-1", {
        name: "In Progress",
      });
    });

    it("maps optional fields including expected_updated_at -> expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_taskgroup")!;
      await tool.execute({
        taskgroup_id: "tg-1",
        name: "Done",
        color: "#22C55E",
        order: 300,
        description: "Completed work",
        archived: true,
        requires_approval: false,
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/statuses/tg-1", {
        name: "Done",
        color: "#22C55E",
        order: 300,
        description: "Completed work",
        archived: true,
        requiresApproval: false,
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
    });

    it("surfaces stale_write 409 error from v3Patch", async () => {
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (409) [stale_write]: Stale write. Read the record again and repeat the change.",
          409,
          "stale_write",
        ),
      );

      const tool = server.getTool("niftypm_update_taskgroup")!;
      await expect(
        tool.execute({
          taskgroup_id: "tg-1",
          name: "Done",
          expected_updated_at: "2026-05-31T12:00:00.000Z",
        }),
      ).rejects.toThrow(/stale_write/);
    });
  });

  describe("niftypm_delete_taskgroup", () => {
    it("sends v3Delete DELETE /statuses/:id", async () => {
      const tool = server.getTool("niftypm_delete_taskgroup")!;
      await tool.execute({ taskgroup_id: "tg-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/statuses/tg-1");
    });
  });

  describe("niftypm_move_taskgroup_tasks", () => {
    it("lists all tasks by statusId[eq] then patches each task statusId", async () => {
      const t1 = { id: "task-1", name: "First" };
      const t2 = { id: "task-2", name: "Second" };
      client.v3ListAll.mockResolvedValueOnce([t1, t2]);
      client.v3Patch
        .mockResolvedValueOnce({ id: "task-1", statusId: "tg-2" })
        .mockResolvedValueOnce({ id: "task-2", statusId: "tg-2" });

      const tool = server.getTool("niftypm_move_taskgroup_tasks")!;
      const raw = await tool.execute({
        taskgroup_id: "tg-1",
        target_taskgroup_id: "tg-2",
      });

      expect(client.v3ListAll).toHaveBeenCalledWith("/tasks", {
        "statusId[eq]": "tg-1",
      });
      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/task-1", {
        statusId: "tg-2",
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/task-2", {
        statusId: "tg-2",
      });

      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(2);
      expect(parsed.failed).toHaveLength(0);
      expect(parsed.rateLimited).toBe(false);
    });

    it("forwards each task's updatedAt as expectedUpdatedAt when present", async () => {
      const t1 = { id: "task-1", updatedAt: "2026-06-01T10:00:00.000Z" };
      const t2 = { id: "task-2" };
      client.v3ListAll.mockResolvedValueOnce([t1, t2]);
      client.v3Patch
        .mockResolvedValueOnce({ id: "task-1", statusId: "tg-2" })
        .mockResolvedValueOnce({ id: "task-2", statusId: "tg-2" });

      const tool = server.getTool("niftypm_move_taskgroup_tasks")!;
      await tool.execute({
        taskgroup_id: "tg-1",
        target_taskgroup_id: "tg-2",
      });

      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/task-1", {
        statusId: "tg-2",
        expectedUpdatedAt: "2026-06-01T10:00:00.000Z",
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/task-2", {
        statusId: "tg-2",
      });
    });

    it("returns empty report without patching when source task group has no tasks", async () => {
      client.v3ListAll.mockResolvedValueOnce([]);

      const tool = server.getTool("niftypm_move_taskgroup_tasks")!;
      const raw = await tool.execute({
        taskgroup_id: "tg-empty",
        target_taskgroup_id: "tg-2",
      });

      expect(client.v3ListAll).toHaveBeenCalledWith("/tasks", {
        "statusId[eq]": "tg-empty",
      });
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual({
        succeeded: [],
        failed: [],
        rateLimited: false,
      });
    });

    it("stops at the first 429 and marks remaining tasks as failed", async () => {
      const tasks = [{ id: "t-1" }, { id: "t-2" }, { id: "t-3" }];
      client.v3ListAll.mockResolvedValueOnce(tasks);
      client.v3Patch
        .mockResolvedValueOnce({ id: "t-1", statusId: "tg-2" })
        .mockRejectedValueOnce(
          new NiftyPMV3Error(
            "NiftyPM API error (429): retry after 600 seconds",
            429,
            "rate_limited",
            "600",
          ),
        );

      const tool = server.getTool("niftypm_move_taskgroup_tasks")!;
      const raw = await tool.execute({
        taskgroup_id: "tg-1",
        target_taskgroup_id: "tg-2",
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.succeeded[0].item).toEqual({ id: "t-1" });
      expect(parsed.failed).toHaveLength(2);
      expect(parsed.failed[0].item).toEqual({ id: "t-2" });
      expect(parsed.failed[1].item).toEqual({ id: "t-3" });
      expect(parsed.failed[0].error).toContain("600");
      expect(parsed.rateLimited).toBe(true);
    });

    it("records non-429 per-item failures and continues moving remaining tasks", async () => {
      const tasks = [{ id: "t-1" }, { id: "t-2" }];
      client.v3ListAll.mockResolvedValueOnce(tasks);
      client.v3Patch
        .mockRejectedValueOnce(new NiftyPMV3Error("Not found", 404, "not_found"))
        .mockResolvedValueOnce({ id: "t-2", statusId: "tg-2" });

      const tool = server.getTool("niftypm_move_taskgroup_tasks")!;
      const raw = await tool.execute({
        taskgroup_id: "tg-1",
        target_taskgroup_id: "tg-2",
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.failed).toHaveLength(1);
      expect(parsed.rateLimited).toBe(false);
    });
  });

  describe("niftypm_assign_taskgroup_members", () => {
    it("sends v3Post POST /statuses/:id/assignees with { ids }", async () => {
      const tool = server.getTool("niftypm_assign_taskgroup_members")!;
      await tool.execute({
        taskgroup_id: "tg-1",
        member_ids: ["m-1", "m-2"],
      });

      expect(client.v3Post).toHaveBeenCalledWith("/statuses/tg-1/assignees", {
        ids: ["m-1", "m-2"],
      });
    });
  });

  describe("niftypm_unassign_taskgroup_members", () => {
    it("sends v3Post POST /statuses/:id/assignees/remove with { ids }", async () => {
      const tool = server.getTool("niftypm_unassign_taskgroup_members")!;
      await tool.execute({
        taskgroup_id: "tg-1",
        member_ids: ["m-1", "m-2"],
      });

      expect(client.v3Post).toHaveBeenCalledWith(
        "/statuses/tg-1/assignees/remove",
        {
          ids: ["m-1", "m-2"],
        },
      );
    });
  });
});
