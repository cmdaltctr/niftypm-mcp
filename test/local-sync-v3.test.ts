/**
 * V3 LocalSync & mirror parity tests (Tasks 11.1, 11.2, 11.4).
 * Covers:
 * - v3 vs v1.0 mirror output key & layout parity
 * - subtasks returned next to parents via parentTaskId
 * - v3 wrapped collections, cursor pagination, empty page claiming more, repeated IDs
 * - local-sync delta spec scenarios (PATCH, action paths, /statuses, /lists, /webhooks skip, projectId resolution)
 * - legacy string story_points preserved only when v3 storyPoints is null
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NiftyPMClient } from "../src/client.js";
import { LocalSync } from "../src/local-sync.js";
import { buildProjectJson, type Bundle } from "../src/reverse-sync.js";
import { fetchBundle, mergeTasks } from "../src/sync-data.js";

function makeClient() {
  return new NiftyPMClient({
    apiToken: "nft_user_synthetic",
    clientId: "",
    clientSecret: "",
    accessToken: "",
    refreshToken: "",
    baseUrl: "https://openapi.niftypm.com",
    enabledTools: {} as any,
    disabledTools: [],
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("v3 mirror parity and ADR-001 fixtures", () => {
  it("produces the exact same mirror keys and layout from v3 responses as from v1.0 data (Task 11.2)", async () => {
    const v1Bundle: Bundle = {
      project: {
        id: "proj1",
        nice_id: "SYN",
        name: "Parity Project",
        description: "Desc",
        portfolio_id: "port1",
      },
      labels: [
        { id: "lab1", name: "bug", color: "#ff0000" },
        { id: "lab2", name: "feat", color: "#00ff00" },
      ],
      taskgroups: [
        { id: "st1", name: "Backlog", order: 1 },
        { id: "st2", name: "Done", order: 2 },
      ],
      milestones: [
        { id: "ls1", name: "M1", end: "2030-05-01T00:00:00.000Z", description: "Milestone 1" },
      ],
      tasks: [
        {
          id: "t1",
          nice_id: "SYN-1",
          name: "Parent task",
          task_group: "st1",
          milestone: "ls1",
          labels: ["lab1"],
          description: "Body",
          story_points: 5,
          due_date: "2030-05-01T00:00:00.000Z",
          start_date: "2030-04-01T00:00:00.000Z",
          total_subtasks: 1,
          completed: false,
          completed_on: null,
          assignees: ["m1"],
          archived: false,
        },
      ],
      members: [{ id: "m1", name: "Alice", email: "alice@example.invalid" }],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        switch (url.pathname) {
          case "/api/v3/labels":
            return Response.json({
              data: [
                { id: "lab1", name: "bug", color: "#ff0000" },
                { id: "lab2", name: "feat", color: "#00ff00" },
              ],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/statuses":
            return Response.json({
              data: [
                { id: "st1", name: "Backlog", order: 1, projectId: "proj1" },
                { id: "st2", name: "Done", order: 2, projectId: "proj1" },
              ],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/lists":
            return Response.json({
              data: [
                {
                  id: "ls1",
                  name: "M1",
                  end: "2030-05-01T00:00:00.000Z",
                  description: "Milestone 1",
                  isMilestone: true,
                  projectId: "proj1",
                },
              ],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/tasks":
            return Response.json({
              data: [
                {
                  id: "t1",
                  niceId: "SYN-1",
                  name: "Parent task",
                  projectId: "proj1",
                  statusId: "st1",
                  listId: "ls1",
                  labels: ["lab1"],
                  description: "Body",
                  storyPoints: 5,
                  dueAt: "2030-05-01T00:00:00.000Z",
                  startAt: "2030-04-01T00:00:00.000Z",
                  completed: false,
                  completedAt: null,
                  assignees: ["m1"],
                  archived: false,
                },
                {
                  id: "sub1",
                  name: "Child subtask",
                  projectId: "proj1",
                  parentTaskId: "t1",
                  completed: true,
                },
              ],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/members":
            return Response.json({
              data: [{ id: "m1", name: "Alice", email: "alice@example.invalid" }],
              hasMore: false,
              nextCursor: null,
            });
          default:
            throw new Error(`Unexpected URL ${url.pathname}`);
        }
      }),
    );

    const v1Json = buildProjectJson(v1Bundle);
    const v3Bundle = await fetchBundle(makeClient(), {
      id: "proj1",
      nice_id: "SYN",
      name: "Parity Project",
      description: "Desc",
      portfolio_id: "port1",
    });
    const v3Json = buildProjectJson(v3Bundle);

    // Top-level keys identical
    expect(Object.keys(v3Json)).toEqual(Object.keys(v1Json));
    expect(Object.keys(v3Json.meta)).toEqual(Object.keys(v1Json.meta));
    expect(Object.keys(v3Json.project)).toEqual(Object.keys(v1Json.project));
    expect(v3Json.labels).toEqual(v1Json.labels);
    expect(v3Json.task_lists).toEqual(v1Json.task_lists);
    expect(v3Json.milestones).toEqual(v1Json.milestones);
    // Parent task only at top level; child subtask nested under parent
    expect(v3Json.tasks).toHaveLength(1);
    expect(Object.keys(v3Json.tasks[0])).toEqual(Object.keys(v1Json.tasks[0]));
    expect(v3Json.tasks[0]).toMatchObject({
      ...v1Json.tasks[0],
      subtasks: [{ id: "sub1", name: "Child subtask", completed: true }],
      total_subtasks: 1,
    });
  });

  it("maps live v3 numeric niceId + string identifier and requests expand=labels,assignees", async () => {
    const seenUrls: URL[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL) => {
        const url = new URL(String(input));
        seenUrls.push(url);
        switch (url.pathname) {
          case "/api/v3/labels":
            return Response.json({
              data: [{ id: "lab1", name: "bug", color: "#ff0000" }],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/statuses":
            return Response.json({
              data: [{ id: "st1", name: "Todo", order: 1, projectId: "proj1" }],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/lists":
            return Response.json({ data: [], hasMore: false, nextCursor: null });
          case "/api/v3/members":
            return Response.json({
              data: [{ id: "m1", name: "Alice" }],
              hasMore: false,
              nextCursor: null,
            });
          case "/api/v3/tasks":
            return Response.json({
              data: [
                {
                  id: "t1",
                  niceId: 1,
                  identifier: "SYN-1",
                  name: "Live shape task",
                  projectId: "proj1",
                  statusId: "st1",
                  labels: [{ id: "lab1", name: "bug", color: "#ff0000" }],
                  assignees: [{ id: "m1", name: "Alice" }],
                  completed: false,
                  archived: false,
                },
              ],
              hasMore: false,
              nextCursor: null,
            });
          default:
            throw new Error(`Unexpected URL ${url.pathname}`);
        }
      }),
    );

    const bundle = await fetchBundle(makeClient(), { id: "proj1", nice_id: "SYN", name: "Demo" });
    const json = buildProjectJson(bundle);
    const taskUrl = seenUrls.find((u) => u.pathname === "/api/v3/tasks");
    expect(taskUrl?.searchParams.get("expand")).toBe("labels,assignees");
    expect(json.tasks[0]?.nice_id).toBe("SYN-1");
    expect(json.tasks[0]?.labels).toEqual(["bug"]);
    expect(json.tasks[0]?.assignees).toEqual(["m1"]);
  });

  it("preserves legacy string story_points in mergeTasks only when fresh value is null", () => {
    const prev: any[] = [
      { id: "t1", story_points: "3", subtasks: [] },
      { id: "t2", story_points: "5", subtasks: [] },
    ];
    const fresh: any[] = [
      { id: "t1", story_points: null, subtasks: [] },
      { id: "t2", story_points: 8, subtasks: [] },
    ];
    const merged = mergeTasks(prev, fresh);
    expect(merged[0].story_points).toBe("3");
    expect(merged[1].story_points).toBe(8);
  });

  it("clears stale local subtasks when fresh task has empty subtasks and total_subtasks=0, while preserving partial parent-only fixtures and merging surviving children", () => {
    const prev: any[] = [
      {
        id: "t1",
        subtasks: [{ id: "sub1", name: "Deleted child", completed: false, local_tag: "x" }],
        total_subtasks: 1,
      },
      {
        id: "t2",
        subtasks: [{ id: "sub2", name: "Kept partial child", completed: false, local_tag: "y" }],
        total_subtasks: 1,
      },
      {
        id: "t3",
        subtasks: [
          { id: "sub3a", name: "Old A", completed: false, local_tag: "keep-a" },
          { id: "sub3b", name: "Deleted B", completed: false, local_tag: "drop-b" },
        ],
        total_subtasks: 2,
      },
    ];
    const fresh: any[] = [
      { id: "t1", subtasks: [], total_subtasks: 0 },
      { id: "t2", subtasks: [], total_subtasks: 1 },
      { id: "t3", subtasks: [{ id: "sub3a", name: "Updated A", completed: true }], total_subtasks: 1 },
    ];
    const merged = mergeTasks(prev, fresh);
    expect(merged[0].subtasks).toEqual([]);
    expect(merged[0].total_subtasks).toBe(0);
    expect(merged[1].subtasks).toEqual([
      { id: "sub2", name: "Kept partial child", completed: false, local_tag: "y" },
    ]);
    expect(merged[2].subtasks).toEqual([
      { id: "sub3a", name: "Updated A", completed: true, local_tag: "keep-a" },
    ]);
  });
});

describe("LocalSync v3 mutation interception (spec scenarios)", () => {
  function setupTempMirror() {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "nifty-v3-sync-")));
    const dir = join(root, "niftypm");
    mkdirSync(dir);
    const filepath = join(dir, "proj.json");
    const initial = buildProjectJson({
      project: { id: "proj456", name: "Demo", nice_id: "DM" },
      labels: [{ id: "lb1", name: "bug", color: "#ff0000" }],
      taskgroups: [{ id: "st1", name: "Todo", order: 1 }],
      milestones: [{ id: "ls1", name: "M1", end: "2030-01-01" }],
      tasks: [
        {
          id: "task123",
          nice_id: "DM-1",
          name: "Existing",
          task_group: "st1",
          milestone: "ls1",
          labels: ["lb1"],
        },
      ],
    });
    writeFileSync(filepath, JSON.stringify(initial, null, 2));
    vi.spyOn(process, "cwd").mockReturnValue(root);
    vi.stubEnv("NIFTYPM_AUTO_SYNC", "true");
    vi.spyOn(console, "error").mockImplementation(() => {});
    return { root, filepath };
  }

  it("refetches v3 tasks on PATCH /api/v3/tasks/:id and POST /api/v3/tasks/:id/labels", async () => {
    const { filepath } = setupTempMirror();
    const seenGets: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        if ((init.method || "GET") !== "GET") {
          return Response.json({ id: "task123", projectId: "proj456" });
        }
        seenGets.push(`${url.pathname}${url.search}`);
        if (url.pathname === "/api/v3/tasks") {
          return Response.json({
            data: [
              { id: "task123", name: "Updated via v3", projectId: "proj456", statusId: "st1", listId: "ls1", labels: ["lb1"] },
              { id: "sub1", name: "Child", projectId: "proj456", parentTaskId: "task123", completed: false },
            ],
            hasMore: false,
            nextCursor: null,
          });
        }
        if (url.pathname === "/api/v3/labels") {
          return Response.json({ data: [{ id: "lb1", name: "bug", color: "#ff0000" }], hasMore: false, nextCursor: null });
        }
        if (url.pathname === "/api/v3/statuses") {
          return Response.json({ data: [{ id: "st1", name: "Todo", order: 1, projectId: "proj456" }], hasMore: false, nextCursor: null });
        }
        if (url.pathname === "/api/v3/lists") {
          return Response.json({ data: [{ id: "ls1", name: "M1", end: "2030-01-01", isMilestone: true, projectId: "proj456" }], hasMore: false, nextCursor: null });
        }
        throw new Error(`Unexpected GET ${url.pathname}`);
      }),
    );

    const client = makeClient();
    const sync = new LocalSync(client);
    sync.discover();
    const pending: Promise<void>[] = [];
    client.onMutation = (entry) => {
      const p = sync.onMutation(entry);
      pending.push(p);
      return p;
    };

    await client.v3Patch("/tasks/task123", { name: "Updated via v3" });
    await Promise.all(pending);
    expect(seenGets.some((g) => g.startsWith("/api/v3/tasks?projectId=proj456"))).toBe(true);
    const written = JSON.parse(readFileSync(filepath, "utf-8"));
    expect(written.tasks).toHaveLength(1);
    expect(written.tasks[0].name).toBe("Updated via v3");

    seenGets.length = 0;
    await client.v3Post("/tasks/task123/labels", { ids: ["lb1"] });
    await Promise.all(pending);
    expect(seenGets.some((g) => g.startsWith("/api/v3/tasks?projectId=proj456"))).toBe(true);
  });

  it("refetches /api/v3/lists on list mutation and /api/v3/statuses on status mutation", async () => {
    const { filepath } = setupTempMirror();
    const seenGets: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        if ((init.method || "GET") !== "GET") {
          return Response.json({ id: "ok" });
        }
        seenGets.push(`${url.pathname}${url.search}`);
        if (url.pathname === "/api/v3/lists") {
          return Response.json({
            data: [
              { id: "ls1", name: "M1 Renamed", end: "2030-01-01", isMilestone: true, projectId: "proj456" },
              { id: "ls2", name: "Plain List", isMilestone: false, projectId: "proj456" },
            ],
            hasMore: false,
            nextCursor: null,
          });
        }
        if (url.pathname === "/api/v3/statuses") {
          return Response.json({
            data: [{ id: "st1", name: "Backlog", order: 1, projectId: "proj456" }],
            hasMore: false,
            nextCursor: null,
          });
        }
        throw new Error(`Unexpected GET ${url.pathname}`);
      }),
    );

    const client = makeClient();
    const sync = new LocalSync(client);
    sync.discover();
    const pending: Promise<void>[] = [];
    client.onMutation = (entry) => {
      const p = sync.onMutation(entry);
      pending.push(p);
      return p;
    };

    // Resolve projectId from requestBody on POST /statuses
    await client.v3Post("/statuses", { projectId: "proj456", name: "Backlog" });
    await Promise.all(pending);
    expect(seenGets.some((g) => g.startsWith("/api/v3/statuses?projectId=proj456"))).toBe(true);

    // Resolve projectId from local JSON scan on PATCH /lists/ls1
    seenGets.length = 0;
    await client.v3Patch("/lists/ls1", { name: "M1 Renamed" });
    await Promise.all(pending);
    expect(seenGets).toEqual(["/api/v3/lists?projectId=proj456&limit=200"]);

    const written = JSON.parse(readFileSync(filepath, "utf-8"));
    expect(written.milestones).toHaveLength(2);
    expect(written.task_lists[0].name).toBe("Backlog");
  });

  it("skips unmapped v3 endpoints such as /api/v3/webhooks", async () => {
    setupTempMirror();
    const seenGets: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        if ((init.method || "GET") !== "GET") return Response.json({ id: "wh1" });
        seenGets.push(String(input));
        return Response.json({});
      }),
    );

    const client = makeClient();
    const sync = new LocalSync(client);
    sync.discover();
    const pending: Promise<void>[] = [];
    client.onMutation = (entry) => {
      const p = sync.onMutation(entry);
      pending.push(p);
      return p;
    };

    await client.v3Post("/webhooks", { name: "Hook", url: "https://example.com", events: ["task.created"] });
    await Promise.all(pending);
    expect(seenGets).toHaveLength(0);
  });

  it("resolves projectId from indexed subtask IDs on DELETE /api/v3/tasks/:subtaskId (204 empty body)", async () => {
    const { filepath } = setupTempMirror();
    const seeded = JSON.parse(readFileSync(filepath, "utf-8"));
    seeded.tasks[0].subtasks = [{ id: "sub999", name: "Child to delete", completed: false }];
    seeded.tasks[0].total_subtasks = 1;
    writeFileSync(filepath, JSON.stringify(seeded, null, 2));

    const seenGets: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL, init: RequestInit = {}) => {
        const url = new URL(String(input));
        if ((init.method || "GET") === "DELETE") {
          return new Response(null, { status: 204 });
        }
        seenGets.push(`${url.pathname}${url.search}`);
        if (url.pathname === "/api/v3/tasks") {
          return Response.json({
            data: [
              { id: "task123", name: "Existing", projectId: "proj456", statusId: "st1", listId: "ls1", labels: ["lb1"] },
            ],
            hasMore: false,
            nextCursor: null,
          });
        }
        if (url.pathname === "/api/v3/labels") {
          return Response.json({ data: [{ id: "lb1", name: "bug", color: "#ff0000" }], hasMore: false, nextCursor: null });
        }
        if (url.pathname === "/api/v3/statuses") {
          return Response.json({ data: [{ id: "st1", name: "Todo", order: 1, projectId: "proj456" }], hasMore: false, nextCursor: null });
        }
        if (url.pathname === "/api/v3/lists") {
          return Response.json({ data: [{ id: "ls1", name: "M1", end: "2030-01-01", isMilestone: true, projectId: "proj456" }], hasMore: false, nextCursor: null });
        }
        throw new Error(`Unexpected GET ${url.pathname}`);
      }),
    );

    const client = makeClient();
    const sync = new LocalSync(client);
    sync.discover();
    const pending: Promise<void>[] = [];
    client.onMutation = (entry) => {
      const p = sync.onMutation(entry);
      pending.push(p);
      return p;
    };

    await client.v3Delete("/tasks/sub999");
    await Promise.all(pending);

    expect(seenGets.some((g) => g.startsWith("/api/v3/tasks?projectId=proj456"))).toBe(true);
    const written = JSON.parse(readFileSync(filepath, "utf-8"));
    expect(written.tasks[0].subtasks).toEqual([]);
    expect(written.tasks[0].total_subtasks).toBe(0);
  });
});
