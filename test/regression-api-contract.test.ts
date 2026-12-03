/**
 * Regression tests for API contract bug fixes (updated for NiftyPM API v3).
 *
 * Each describe block locks in a corrected API contract so that
 * a future regression (e.g. reverting to an invalid request shape)
 * will cause a test failure.
 */

import { describe, it, expect } from "vitest";
import { registerTasksTools } from "../src/tools/tasks.js";
import { registerLabelsTools } from "../src/tools/labels.js";
import { registerDocumentsTools } from "../src/tools/documents.js";
import { registerAppsTools } from "../src/tools/apps.js";
import { registerTemplatesTools } from "../src/tools/templates.js";
import { registerTimeTools } from "../src/tools/time.js";
import { createMockServer, createMockClient } from "./helpers.js";

// ---------------------------------------------------------------------------
// 1. niftypm_link_task — v3 connected-tasks schema: { ids: string[] }
// ---------------------------------------------------------------------------

describe("Bug fix: niftypm_link_task body shape (v3)", () => {
  const server = createMockServer();
  const client = createMockClient();
  registerTasksTools(server as any, client as any, []);

  const tool = server.getTool("niftypm_link_task")!;

  it("should POST to /tasks/:id/connected-tasks with { ids: [linked_id] }", async () => {
    await tool.execute({ task_id: "task-42", linked_task_id: "task-99" });

    expect(client.v3Post).toHaveBeenCalledWith(
      "/tasks/task-42/connected-tasks",
      { ids: ["task-99"] },
    );
  });

  it("should NOT send the old { linked_task_id, link_type } body shape", async () => {
    await tool.execute({ task_id: "task-42", linked_task_id: "task-99" });

    const callArgs = client.v3Post.mock.calls.at(-1)!;
    const body = callArgs[1] as Record<string, unknown>;

    expect(body).not.toHaveProperty("linked_task_id");
    expect(body).not.toHaveProperty("link_type");
  });

  it("should NOT include link_type in the Zod schema", () => {
    const parsed = tool.parameters.safeParse({
      task_id: "t1",
      linked_task_id: "t2",
      link_type: "blocks",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty("link_type");
    }
  });
});

// ---------------------------------------------------------------------------
// 2. Label add/remove — v3 action endpoints use { ids: [...] }
// ---------------------------------------------------------------------------

describe("Bug fix: label update body uses v3 { ids } shape", () => {
  describe("task labels", () => {
    const server = createMockServer();
    const client = createMockClient();
    registerTasksTools(server as any, client as any, []);

    it("niftypm_add_task_labels sends { ids: [...] } via v3Post", async () => {
      const tool = server.getTool("niftypm_add_task_labels")!;
      await tool.execute({ task_id: "t1", label_ids: ["l1", "l2"] });

      expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/labels", {
        ids: ["l1", "l2"],
      });
    });

    it("niftypm_remove_task_labels sends { ids: [...] } via v3Post /labels/remove", async () => {
      const tool = server.getTool("niftypm_remove_task_labels")!;
      await tool.execute({ task_id: "t1", label_ids: ["l3"] });

      expect(client.v3Post).toHaveBeenCalledWith("/tasks/t1/labels/remove", {
        ids: ["l3"],
      });
    });

    it("add body does NOT contain 'label_ids' key", async () => {
      const tool = server.getTool("niftypm_add_task_labels")!;
      await tool.execute({ task_id: "t1", label_ids: ["l1"] });

      const body = (client.v3Post.mock.calls.at(-1) as any[])[1] as Record<string, unknown>;
      expect(body).not.toHaveProperty("label_ids");
    });

    it("remove body does NOT contain 'label_ids' key", async () => {
      const tool = server.getTool("niftypm_remove_task_labels")!;
      await tool.execute({ task_id: "t1", label_ids: ["l3"] });

      const body = (client.v3Post.mock.calls.at(-1) as any[])[1] as Record<string, unknown>;
      expect(body).not.toHaveProperty("label_ids");
    });
  });

  describe("document labels", () => {
    const server = createMockServer();
    const client = createMockClient();
    registerDocumentsTools(server as any, client as any, []);

    it("niftypm_add_document_labels sends { ids: [...] } via v3Post", async () => {
      const tool = server.getTool("niftypm_add_document_labels")!;
      await tool.execute({ document_id: "d1", label_ids: ["l1"] });

      expect(client.v3Post).toHaveBeenCalledWith("/documents/d1/labels", {
        ids: ["l1"],
      });
    });

    it("niftypm_remove_document_labels sends { ids: [...] } via v3Post /labels/remove", async () => {
      const tool = server.getTool("niftypm_remove_document_labels")!;
      await tool.execute({ document_id: "d1", label_ids: ["l1"] });

      expect(client.v3Post).toHaveBeenCalledWith("/documents/d1/labels/remove", {
        ids: ["l1"],
      });
    });

    it("remove document body does NOT contain 'label_ids' key", async () => {
      const tool = server.getTool("niftypm_remove_document_labels")!;
      await tool.execute({ document_id: "d1", label_ids: ["l1"] });

      const body = (client.v3Post.mock.calls.at(-1) as any[])[1] as Record<string, unknown>;
      expect(body).not.toHaveProperty("label_ids");
    });
  });
});

// ---------------------------------------------------------------------------
// 3. niftypm_list_labels — v3 pagination with limit/cursor (offset rejected)
// ---------------------------------------------------------------------------

describe("Bug fix: niftypm_list_labels v3 pagination", () => {
  const server = createMockServer();
  const client = createMockClient();
  registerLabelsTools(server as any, client as any, []);

  const tool = server.getTool("niftypm_list_labels")!;

  it("calls v3List /labels with empty query when no pagination is specified (v3 defaults to 50)", async () => {
    const parsed = tool.parameters.parse({});
    await tool.execute(parsed);

    expect(client.v3List).toHaveBeenCalledWith("/labels", {});
  });

  it("supports explicit limit and cursor", async () => {
    const parsed = tool.parameters.parse({ limit: 10, cursor: "cur_2" });
    await tool.execute(parsed);

    expect(client.v3List).toHaveBeenCalledWith("/labels", {
      limit: 10,
      cursor: "cur_2",
    });
  });

  it("rejects non-zero offset directing callers to cursor", async () => {
    const parsed = tool.parameters.parse({ limit: 10, offset: 50 });
    await expect(tool.execute(parsed)).rejects.toThrow(/cursor/i);
  });
});

// ---------------------------------------------------------------------------
// 4. ID regex widening — allows "!" in IDs
// ---------------------------------------------------------------------------

describe("Bug fix: ID regex allows exclamation mark", () => {
  const server = createMockServer();
  const client = createMockClient();
  registerTasksTools(server as any, client as any, []);

  const getTask = server.getTool("niftypm_get_task")!;

  it("accepts an ID containing '!'", () => {
    const result = getTask.parameters.safeParse({ task_id: "abc!def" });
    expect(result.success).toBe(true);
  });

  it("rejects an ID containing a space", () => {
    const result = getTask.parameters.safeParse({ task_id: "has space" });
    expect(result.success).toBe(false);
  });

  it("rejects an ID containing a dot", () => {
    const result = getTask.parameters.safeParse({ task_id: "bad.id" });
    expect(result.success).toBe(false);
  });

  it("accepts a standard alphanumeric-hyphen ID", () => {
    const result = getTask.parameters.safeParse({ task_id: "abc-123_XYZ" });
    expect(result.success).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 5. Mandatory query params on list endpoints (legacy v1.0 & migrated v3)
// ---------------------------------------------------------------------------

describe("Bug fix: mandatory query params on list endpoints", () => {
  it("niftypm_list_apps sends required limit + offset defaults (legacy v1.0)", async () => {
    const server = createMockServer();
    const client = createMockClient();
    registerAppsTools(server as any, client as any, []);
    const tool = server.getTool("niftypm_list_apps")!;

    const parsed = tool.parameters.parse({});
    await tool.execute(parsed);

    expect(client.get).toHaveBeenCalledWith("/api/v1.0/apps", {
      limit: 25,
      offset: 0,
    });
  });

  it("niftypm_list_templates requires `type` and sends pagination defaults (legacy v1.0)", async () => {
    const server = createMockServer();
    const client = createMockClient();
    registerTemplatesTools(server as any, client as any, []);
    const tool = server.getTool("niftypm_list_templates")!;

    expect(tool.parameters.safeParse({}).success).toBe(false);

    const parsed = tool.parameters.parse({ type: 1 });
    await tool.execute(parsed);

    expect(client.get).toHaveBeenCalledWith("/api/v1.0/templates", {
      type: 1,
      limit: 25,
      offset: 0,
    });
  });

  it("niftypm_get_personal_tasks sends scope=personal and limit (not page/per_page)", async () => {
    const server = createMockServer();
    const client = createMockClient();
    registerTasksTools(server as any, client as any, []);
    const tool = server.getTool("niftypm_get_personal_tasks")!;

    const parsed = tool.parameters.parse({});
    await tool.execute(parsed);

    const params = (client.v3List.mock.calls.at(-1) as any[])[1] as Record<string, unknown>;
    expect(params).toMatchObject({ scope: "personal", limit: 25 });
    expect(params).not.toHaveProperty("page");
    expect(params).not.toHaveProperty("per_page");
  });

  it("niftypm_get_time_duration requires `start` and `end`", () => {
    const server = createMockServer();
    const client = createMockClient();
    registerTimeTools(server as any, client as any, []);
    const tool = server.getTool("niftypm_get_time_duration")!;

    expect(tool.parameters.safeParse({ project_id: "p1" }).success).toBe(false);
    expect(
      tool.parameters.safeParse({ start: "2026-01-01", end: "2026-01-31" }).success,
    ).toBe(true);
  });
});
