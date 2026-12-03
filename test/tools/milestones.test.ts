/**
 * Contract tests for Milestones tools on NiftyPM API v3 (8 tools on /api/v3/lists & /api/v3/tasks;
 * niftypm_move_milestone stays on v1.0).
 * Verifies inverted is_list -> isMilestone mapping, start_date/end_date/due_date handling,
 * cursor/offset rules, partial PATCH updates, and multi-call tie/untie reporting with 429 stop.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerMilestonesTools } from "../../src/tools/milestones.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerMilestonesTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerMilestonesTools(server as any, client as any, []);
  });

  it("registers all 9 milestone tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(9);
    expect(server.getToolNames()).toEqual([
      "niftypm_list_milestones",
      "niftypm_get_milestone",
      "niftypm_create_milestone",
      "niftypm_update_milestone",
      "niftypm_delete_milestone",
      "niftypm_archive_milestone",
      "niftypm_move_milestone",
      "niftypm_tie_milestone_tasks",
      "niftypm_untie_milestone_tasks",
    ]);
  });

  describe("niftypm_list_milestones", () => {
    it("sends v3List GET /lists with projectId and returns v3 envelope", async () => {
      const page = {
        data: [{ id: "ms-1", name: "Sprint 1", isMilestone: true }],
        hasMore: true,
        nextCursor: "cur-2",
      };
      client.v3List.mockResolvedValueOnce(page);

      const tool = server.getTool("niftypm_list_milestones")!;
      const raw = await tool.execute({ project_id: "proj-1" });

      expect(client.v3List).toHaveBeenCalledWith("/lists", {
        projectId: "proj-1",
      });
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("inverts boolean and string is_list to isMilestone[eq]", async () => {
      const tool = server.getTool("niftypm_list_milestones")!;

      await tool.execute({ project_id: "proj-1", is_list: true });
      expect(client.v3List).toHaveBeenLastCalledWith("/lists", {
        projectId: "proj-1",
        "isMilestone[eq]": false,
      });

      await tool.execute({ project_id: "proj-1", is_list: "true" });
      expect(client.v3List).toHaveBeenLastCalledWith("/lists", {
        projectId: "proj-1",
        "isMilestone[eq]": false,
      });

      await tool.execute({ project_id: "proj-1", is_list: false });
      expect(client.v3List).toHaveBeenLastCalledWith("/lists", {
        projectId: "proj-1",
        "isMilestone[eq]": true,
      });

      await tool.execute({ project_id: "proj-1", is_list: "false" });
      expect(client.v3List).toHaveBeenLastCalledWith("/lists", {
        projectId: "proj-1",
        "isMilestone[eq]": true,
      });
    });

    it("maps archived, limit, cursor, and sort params", async () => {
      const tool = server.getTool("niftypm_list_milestones")!;
      await tool.execute({
        project_id: "proj-1",
        archived: false,
        limit: 200,
        cursor: "cur-1",
        sort: "descending",
      });

      expect(client.v3List).toHaveBeenCalledWith("/lists", {
        projectId: "proj-1",
        "archived[eq]": false,
        limit: 200,
        cursor: "cur-1",
        sort: "-order",
      });
    });

    it("maps sort 'ascending' to 'order' and forwards v3 sort fields", async () => {
      const tool = server.getTool("niftypm_list_milestones")!;
      await tool.execute({ project_id: "proj-1", sort: "ascending" });
      expect(client.v3List).toHaveBeenLastCalledWith("/lists", {
        projectId: "proj-1",
        sort: "order",
      });

      await tool.execute({ project_id: "proj-1", sort: "-end" });
      expect(client.v3List).toHaveBeenLastCalledWith("/lists", {
        projectId: "proj-1",
        sort: "-end",
      });
    });

    it("allows offset 0 without forwarding offset to v3", async () => {
      const tool = server.getTool("niftypm_list_milestones")!;
      await tool.execute({ project_id: "proj-1", offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/lists", {
        projectId: "proj-1",
      });
    });

    it("rejects non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_milestones")!;
      await expect(
        tool.execute({ project_id: "proj-1", offset: 10 }),
      ).rejects.toThrow(/cursor/i);

      expect(client.v3List).not.toHaveBeenCalled();
      expect(client.get).not.toHaveBeenCalled();
    });

    it("rejects out-of-range limit without calling API", async () => {
      const tool = server.getTool("niftypm_list_milestones")!;
      await expect(
        tool.execute({ project_id: "proj-1", limit: 250 }),
      ).rejects.toThrow(/limit/i);

      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_milestone", () => {
    it("sends v3Get GET /lists/:id", async () => {
      client.v3Get.mockResolvedValueOnce({ id: "ms-123", name: "Sprint 1" });
      const tool = server.getTool("niftypm_get_milestone")!;
      const raw = await tool.execute({ milestone_id: "ms-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/lists/ms-123");
      expect(JSON.parse(raw)).toEqual({ id: "ms-123", name: "Sprint 1" });
    });
  });

  describe("niftypm_create_milestone", () => {
    it("sends v3Post POST /lists with projectId and isMilestone: true by default when valid dates are provided", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Sprint 1",
        project_id: "proj-1",
        start_date: "2025-01-01",
        end_date: "2025-01-31",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/lists", {
        name: "Sprint 1",
        projectId: "proj-1",
        isMilestone: true,
        start: "2025-01-01",
        end: "2025-01-31",
      });
    });

    it("rejects creating a milestone without start_date or end_date without calling API", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await expect(
        tool.execute({ name: "Sprint 1", project_id: "proj-1" }),
      ).rejects.toThrow(/start_date.*end_date|dates/i);
      await expect(
        tool.execute({ name: "Sprint 1", project_id: "proj-1", start_date: "2025-01-01" }),
      ).rejects.toThrow(/start_date.*end_date|dates/i);
      await expect(
        tool.execute({ name: "Sprint 1", project_id: "proj-1", end_date: "2025-01-31" }),
      ).rejects.toThrow(/start_date.*end_date|dates/i);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("rejects creating a milestone when end_date is less than 2 days after start_date", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await expect(
        tool.execute({
          name: "Short Sprint",
          project_id: "proj-1",
          start_date: "2025-01-01",
          end_date: "2025-01-02",
        }),
      ).rejects.toThrow(/2 days/i);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("allows creating a milestone when end_date is exactly 2 days after start_date", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Two-Day Sprint",
        project_id: "proj-1",
        start_date: "2025-01-01",
        end_date: "2025-01-03",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/lists", {
        name: "Two-Day Sprint",
        projectId: "proj-1",
        isMilestone: true,
        start: "2025-01-01",
        end: "2025-01-03",
      });
    });

    it("sets isMilestone: false when is_list is true and allows omitting dates", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Backlog",
        project_id: "proj-1",
        is_list: true,
      });

      expect(client.v3Post).toHaveBeenCalledWith("/lists", {
        name: "Backlog",
        projectId: "proj-1",
        isMilestone: false,
      });
    });

    it("sends start_date and end_date as start and end", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Sprint 1",
        project_id: "proj-1",
        start_date: "2025-01-01",
        end_date: "2025-01-31",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/lists", {
        name: "Sprint 1",
        projectId: "proj-1",
        isMilestone: true,
        start: "2025-01-01",
        end: "2025-01-31",
      });
    });

    it("maps due_date to end and never forwards due_date", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Sprint 1",
        project_id: "proj-1",
        start_date: "2025-01-01",
        due_date: "2025-01-31",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/lists", {
        name: "Sprint 1",
        projectId: "proj-1",
        isMilestone: true,
        start: "2025-01-01",
        end: "2025-01-31",
      });
    });

    it("lets end_date win over due_date", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Sprint 1",
        project_id: "proj-1",
        start_date: "2025-01-01",
        due_date: "2025-02-15",
        end_date: "2025-01-31",
      });

      const body = client.v3Post.mock.calls[0][1];
      expect(body.end).toBe("2025-01-31");
      expect(body).not.toHaveProperty("due_date");
      expect(body).not.toHaveProperty("end_date");
    });

    it("forwards optional v3 fields mapped to camelCase", async () => {
      const tool = server.getTool("niftypm_create_milestone")!;
      await tool.execute({
        name: "Release 1",
        project_id: "proj-1",
        start_date: "2025-01-01",
        end_date: "2025-01-31",
        description: "Launch phase",
        color: "#00A99B",
        order: 200,
        archived: false,
        dependency_id: "ms-0",
        status_id: "st-1",
        assignees: ["m-1"],
        goals: ["g-1"],
      });

      expect(client.v3Post).toHaveBeenCalledWith("/lists", {
        name: "Release 1",
        projectId: "proj-1",
        isMilestone: true,
        start: "2025-01-01",
        end: "2025-01-31",
        description: "Launch phase",
        color: "#00A99B",
        order: 200,
        archived: false,
        dependencyId: "ms-0",
        statusId: "st-1",
        assignees: ["m-1"],
        goals: ["g-1"],
      });
    });
  });

  describe("niftypm_update_milestone", () => {
    it("documents that converting a flat list to a milestone requires dates at least 2 days apart", () => {
      const tool = server.getTool("niftypm_update_milestone")!;
      expect(tool.description).toMatch(/is_list.*false/i);
      expect(tool.description).toMatch(/2 days/i);
    });
    it("sends v3Patch PATCH /lists/:id with only supplied fields", async () => {
      const tool = server.getTool("niftypm_update_milestone")!;
      await tool.execute({ milestone_id: "ms-1", name: "Updated Sprint" });

      expect(client.v3Patch).toHaveBeenCalledWith("/lists/ms-1", {
        name: "Updated Sprint",
      });
    });

    it("sends start_date and end_date as start and end", async () => {
      const tool = server.getTool("niftypm_update_milestone")!;
      await tool.execute({
        milestone_id: "ms-1",
        start_date: "2025-01-01",
        end_date: "2025-01-31",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/lists/ms-1", {
        start: "2025-01-01",
        end: "2025-01-31",
      });
    });

    it("maps due_date to end and never forwards due_date", async () => {
      const tool = server.getTool("niftypm_update_milestone")!;
      await tool.execute({ milestone_id: "ms-1", due_date: "2025-01-31" });

      expect(client.v3Patch).toHaveBeenCalledWith("/lists/ms-1", {
        end: "2025-01-31",
      });
    });

    it("lets end_date win over due_date", async () => {
      const tool = server.getTool("niftypm_update_milestone")!;
      await tool.execute({
        milestone_id: "ms-1",
        due_date: "2025-02-15",
        end_date: "2025-01-31",
      });

      const body = client.v3Patch.mock.calls[0][1];
      expect(body.end).toBe("2025-01-31");
      expect(body).not.toHaveProperty("due_date");
      expect(body).not.toHaveProperty("end_date");
    });

    it("maps optional fields including expected_updated_at -> expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_milestone")!;
      await tool.execute({
        milestone_id: "ms-1",
        description: "Updated desc",
        color: "#00A99B",
        order: 300,
        archived: false,
        is_list: true,
        dependency_id: "ms-0",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/lists/ms-1", {
        description: "Updated desc",
        color: "#00A99B",
        order: 300,
        archived: false,
        isMilestone: false,
        dependencyId: "ms-0",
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

      const tool = server.getTool("niftypm_update_milestone")!;
      await expect(
        tool.execute({
          milestone_id: "ms-1",
          name: "Renamed",
          expected_updated_at: "2026-05-31T12:00:00.000Z",
        }),
      ).rejects.toThrow(/stale_write/);
    });
  });

  describe("niftypm_delete_milestone", () => {
    it("sends v3Delete DELETE /lists/:id", async () => {
      const tool = server.getTool("niftypm_delete_milestone")!;
      await tool.execute({ milestone_id: "ms-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/lists/ms-1");
    });
  });

  describe("niftypm_archive_milestone", () => {
    it("sends v3Patch PATCH /lists/:id with { archived: true }", async () => {
      const tool = server.getTool("niftypm_archive_milestone")!;
      await tool.execute({ milestone_id: "ms-1" });

      expect(client.v3Patch).toHaveBeenCalledWith("/lists/ms-1", {
        archived: true,
      });
    });

    it("forwards expected_updated_at as expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_archive_milestone")!;
      await tool.execute({
        milestone_id: "ms-1",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/lists/ms-1", {
        archived: true,
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
    });
  });

  describe("niftypm_move_milestone (legacy v1.0)", () => {
    it("stays on PUT /api/v1.0/milestones/:id/move_to_project", async () => {
      const tool = server.getTool("niftypm_move_milestone")!;
      await tool.execute({ milestone_id: "ms-1", project_id: "proj-2" });

      expect(client.put).toHaveBeenCalledWith(
        "/api/v1.0/milestones/ms-1/move_to_project",
        { project_id: "proj-2" },
      );
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_tie_milestone_tasks", () => {
    it("patches each task with { listId: milestone_id } and reports per-item outcomes", async () => {
      client.v3Patch
        .mockResolvedValueOnce({ id: "task-1", listId: "ms-1" })
        .mockResolvedValueOnce({ id: "task-2", listId: "ms-1" });

      const tool = server.getTool("niftypm_tie_milestone_tasks")!;
      const raw = await tool.execute({
        milestone_id: "ms-1",
        task_ids: ["task-1", "task-2"],
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/task-1", {
        listId: "ms-1",
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/task-2", {
        listId: "ms-1",
      });

      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(2);
      expect(parsed.failed).toHaveLength(0);
      expect(parsed.rateLimited).toBe(false);
    });

    it("stops at the first 429 and marks remaining task IDs as failed", async () => {
      client.v3Patch
        .mockResolvedValueOnce({ id: "task-1", listId: "ms-1" })
        .mockRejectedValueOnce(
          new NiftyPMV3Error(
            "NiftyPM API error (429): retry after 600 seconds",
            429,
            "rate_limited",
            "600",
          ),
        );

      const tool = server.getTool("niftypm_tie_milestone_tasks")!;
      const raw = await tool.execute({
        milestone_id: "ms-1",
        task_ids: ["task-1", "task-2", "task-3"],
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.failed).toHaveLength(2);
      expect(parsed.failed[0].item).toBe("task-2");
      expect(parsed.failed[1].item).toBe("task-3");
      expect(parsed.rateLimited).toBe(true);
    });
  });

  describe("niftypm_untie_milestone_tasks", () => {
    it("verifies each task belongs to milestone_id, patches with expectedUpdatedAt, and reports per-item outcomes", async () => {
      client.v3Get
        .mockResolvedValueOnce({ id: "task-1", listId: "ms-1", updatedAt: "2026-06-01T10:00:00.000Z" })
        .mockResolvedValueOnce({ id: "task-2", listId: "ms-1" });
      client.v3Patch
        .mockResolvedValueOnce({ id: "task-1", listId: null })
        .mockResolvedValueOnce({ id: "task-2", listId: null });

      const tool = server.getTool("niftypm_untie_milestone_tasks")!;
      const raw = await tool.execute({
        milestone_id: "ms-1",
        task_ids: ["task-1", "task-2"],
      });

      expect(client.v3Get).toHaveBeenCalledTimes(2);
      expect(client.v3Get).toHaveBeenNthCalledWith(1, "/tasks/task-1");
      expect(client.v3Get).toHaveBeenNthCalledWith(2, "/tasks/task-2");
      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      expect(client.v3Patch).toHaveBeenNthCalledWith(1, "/tasks/task-1", {
        listId: null,
        expectedUpdatedAt: "2026-06-01T10:00:00.000Z",
      });
      expect(client.v3Patch).toHaveBeenNthCalledWith(2, "/tasks/task-2", {
        listId: null,
      });

      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(2);
      expect(parsed.failed).toHaveLength(0);
      expect(parsed.rateLimited).toBe(false);
    });

    it("fails reassigned tasks without calling v3Patch while continuing matching tasks", async () => {
      client.v3Get
        .mockResolvedValueOnce({ id: "task-1", listId: "ms-other", updatedAt: "2026-06-01T10:00:00.000Z" })
        .mockResolvedValueOnce({ id: "task-2", listId: "ms-1", updatedAt: "2026-06-01T11:00:00.000Z" });
      client.v3Patch.mockResolvedValueOnce({ id: "task-2", listId: null });

      const tool = server.getTool("niftypm_untie_milestone_tasks")!;
      const raw = await tool.execute({
        milestone_id: "ms-1",
        task_ids: ["task-1", "task-2"],
      });

      expect(client.v3Patch).toHaveBeenCalledTimes(1);
      expect(client.v3Patch).toHaveBeenCalledWith("/tasks/task-2", {
        listId: null,
        expectedUpdatedAt: "2026-06-01T11:00:00.000Z",
      });

      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.succeeded[0].item).toBe("task-2");
      expect(parsed.failed).toHaveLength(1);
      expect(parsed.failed[0].item).toBe("task-1");
      expect(parsed.failed[0].error).toContain("ms-1");
      expect(parsed.rateLimited).toBe(false);
    });

    it("stops at the first 429 and marks remaining task IDs as failed", async () => {
      client.v3Get
        .mockResolvedValueOnce({ id: "task-1", listId: "ms-1", updatedAt: "2026-06-01T10:00:00.000Z" })
        .mockResolvedValueOnce({ id: "task-2", listId: "ms-1", updatedAt: "2026-06-01T10:00:00.000Z" });
      client.v3Patch
        .mockResolvedValueOnce({ id: "task-1", listId: null })
        .mockRejectedValueOnce(
          new NiftyPMV3Error(
            "NiftyPM API error (429): retry after 600 seconds",
            429,
            "rate_limited",
            "600",
          ),
        );

      const tool = server.getTool("niftypm_untie_milestone_tasks")!;
      const raw = await tool.execute({
        milestone_id: "ms-1",
        task_ids: ["task-1", "task-2", "task-3"],
      });

      expect(client.v3Get).toHaveBeenCalledTimes(2);
      expect(client.v3Patch).toHaveBeenCalledTimes(2);
      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.failed).toHaveLength(2);
      expect(parsed.failed[0].item).toBe("task-2");
      expect(parsed.failed[1].item).toBe("task-3");
      expect(parsed.rateLimited).toBe(true);
    });
  });
});
