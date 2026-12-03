/**
 * Contract tests for niftypm_list_tasks v3 query mapping and unsupported legacy parameters.
 * Verifies every mapped query filter and verifies every unsupported legacy input
 * throws a clear error naming the parameter without sending a request.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerTasksTools } from "../../src/tools/tasks.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("niftypm_list_tasks — v3 query mapping & unsupported legacy inputs", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerTasksTools(server as any, client as any, []);
  });

  it("maps supported legacy filters to v3 query params", async () => {
    const tool = server.getTool("niftypm_list_tasks")!;
    await tool.execute({
      task_id: "n4kd7Mzub2",
      project_ids: "proj1,proj2",
      assignee_ids: ["user1", "user2"],
      archived_from: "2026-01-01T00:00:00.000Z",
      archived_to: "2026-12-31T00:00:00.000Z",
      completed_from: "2026-02-01T00:00:00.000Z",
      completed_to: "2026-11-30T00:00:00.000Z",
      due_from: "2026-03-01T00:00:00.000Z",
      due_to: "2026-09-30T00:00:00.000Z",
      expand: "labels,assignees",
      sort: "-updatedAt",
      limit: 150,
      cursor: "cur_next",
    });

    expect(client.v3List).toHaveBeenCalledWith("/tasks", {
      "id[eq]": "n4kd7Mzub2",
      "projectId[in]": "proj1,proj2",
      "assigneeId[in]": "user1,user2",
      "archivedAt[gte]": "2026-01-01T00:00:00.000Z",
      "archivedAt[lte]": "2026-12-31T00:00:00.000Z",
      "completedAt[gte]": "2026-02-01T00:00:00.000Z",
      "completedAt[lte]": "2026-11-30T00:00:00.000Z",
      "dueAt[gte]": "2026-03-01T00:00:00.000Z",
      "dueAt[lte]": "2026-09-30T00:00:00.000Z",
      expand: "labels,assignees",
      sort: "-updatedAt",
      limit: 150,
      cursor: "cur_next",
    });
  });

  it("maps expand, due_from, and due_to individually to v3 query params", async () => {
    const tool = server.getTool("niftypm_list_tasks")!;
    const parsed = tool.parameters.parse({
      expand: "labels,assignees",
      due_from: "2026-05-01T00:00:00.000Z",
      due_to: "2026-05-31T23:59:59.000Z",
    });
    await tool.execute(parsed);

    expect(client.v3List).toHaveBeenCalledWith("/tasks", {
      expand: "labels,assignees",
      "dueAt[gte]": "2026-05-01T00:00:00.000Z",
      "dueAt[lte]": "2026-05-31T23:59:59.000Z",
    });
  });

  const unsupportedInputs: Array<[string, unknown]> = [
    ["include_subtasks", "true"],
    ["meeting_id", "mtg-123"],
    ["completed_by", "k4D7O7fEol"],
    ["include_archived", "true"],
    ["order", "desc"],
    ["from", "2026-01-01"],
    ["to", "2026-12-31"],
  ];

  it.each(unsupportedInputs)(
    "rejects unsupported legacy parameter '%s' with an error naming it and sends no request",
    async (param, value) => {
      const tool = server.getTool("niftypm_list_tasks")!;
      await expect(tool.execute({ [param]: value })).rejects.toThrow(new RegExp(param));
      expect(client.v3List).not.toHaveBeenCalled();
      expect(client.get).not.toHaveBeenCalled();
    },
  );

  it("rejects non-zero offset naming cursor and sends no request", async () => {
    const tool = server.getTool("niftypm_list_tasks")!;
    await expect(tool.execute({ project_id: "KJ1kaUGQe8", limit: 50, offset: 10 })).rejects.toThrow(
      /cursor/i,
    );
    expect(client.v3List).not.toHaveBeenCalled();
  });
});
