import { afterEach, describe, expect, it } from "vitest";
import { tasks, labels, taskgroups, milestones, LAST_SYNCED } from "./fixtures/sync-regression-fixtures.js";
import { syncHarness, restoreSyncTest } from "./fixtures/sync-regression-harness.js";

afterEach(restoreSyncTest);

describe("LocalSync complete v3 envelopes", () => {
  it("fetches all task pages, advancing cursor until hasMore=false", async () => {
    const h = syncHarness();
    h.http((url) => {
      if (url.pathname !== "/api/v3/tasks") return;
      const cursor = url.searchParams.get("cursor");
      if (!cursor) {
        return { data: tasks.slice(0, 24), hasMore: true, nextCursor: "cur_24" };
      }
      return { data: tasks.slice(24), hasMore: false, nextCursor: null };
    });
    await h.mutate();
    const reads = h.getCalls().filter(({ url }) => url.pathname === "/api/v3/tasks");
    expect.soft(reads.map(({ url }) => url.searchParams.get("cursor"))).toEqual([null, "cur_24"]);
    expect.soft(reads.every(({ url }) => Number(url.searchParams.get("limit")) === 200)).toBe(true);
    expect(h.read().tasks.map((t) => t.id)).toEqual(tasks.map((t) => t.id));
  });

  it("fetches both milestones and plain lists in one v3 /lists call", async () => {
    const h = syncHarness();
    h.http((url) => {
      if (url.pathname !== "/api/v3/lists") return;
      const cursor = url.searchParams.get("cursor");
      if (!cursor) {
        return {
          data: [
            ...milestones.slice(0, 4),
          ],
          hasMore: true,
          nextCursor: "cur_4",
        };
      }
      return {
        data: [
          ...milestones.slice(4, 6),
          { ...milestones[6], isMilestone: false },
        ],
        hasMore: false,
        nextCursor: null,
      };
    });
    await h.mutate("/api/v3/lists/mile1");
    expect.soft(h.read().milestones.map((m) => m.id).sort()).toEqual(milestones.map((m) => m.id).sort());
    const reads = h.getCalls().filter(({ url }) => url.pathname === "/api/v3/lists");
    expect(reads.map(({ url }) => url.searchParams.get("cursor"))).toEqual([null, "cur_4"]);
  });

  const invalidTasks: [string, unknown][] = [
    ["bare API array", tasks],
    ["legacy wrapper instead of v3 data", { tasks, hasMore: false }],
    ["mixed wrapper keys", { data: tasks, tasks, hasMore: false }],
    ["missing required hasMore", { data: tasks }],
    ["string hasMore", { data: tasks, hasMore: "false" }],
    ["null hasMore", { data: tasks, hasMore: null }],
    ["non-array data", { data: {}, hasMore: false }],
    ["missing ID", { data: [{ name: "Synthetic invalid task" }], hasMore: false }],
    ["numeric ID", { data: [{ ...tasks[0], id: 1 }], hasMore: false }],
    ["empty ID", { data: [{ ...tasks[0], id: "" }], hasMore: false }],
    ["invalid consumed name", { data: [{ ...tasks[0], name: 123 }], hasMore: false }],
    ["invalid consumed labels", { data: [{ ...tasks[0], labels: "lab1" }], hasMore: false }],
    ["foreign project record", { data: [{ ...tasks[0], projectId: "proj2" }], hasMore: false }],
    ["conflicting ownership fields", { data: [{ ...tasks[0], project: "proj2" }], hasMore: false }],
    ["duplicate IDs within a page", { data: [tasks[0], tasks[0]], hasMore: false }],
    ["empty page claiming more", { data: [], hasMore: true, nextCursor: "cur_stuck" }],
    ["hasMore without nextCursor", { data: [tasks[0]], hasMore: true, nextCursor: null }],
  ];
  it.each(invalidTasks)("rejects %s without changing bytes or timestamp", async (_name, response) => {
    const h = syncHarness();
    h.http((url) => (url.pathname === "/api/v3/tasks" ? response : undefined));
    await h.mutate();
    expect.soft(h.bytes() === h.original).toBe(true);
    expect(h.read().meta.last_synced === LAST_SYNCED).toBe(true);
  });

  it.each([
    ["labels", { hasMore: 0 }, labels],
    ["statuses", { hasMore: "false" }, taskgroups],
    ["lists", {}, milestones],
    ["lists", { hasMore: "false" }, milestones],
  ] as const)("rejects invalid %s pagination contract %j", async (endpoint, flags, rows) => {
    const h = syncHarness();
    h.http((url) => (url.pathname === `/api/v3/${endpoint}` ? { data: rows, ...flags } : undefined));
    await h.mutate(`/api/v3/${endpoint}/${rows[0].id}`);
    expect(h.bytes() === h.original).toBe(true);
  });

  it.each(["labels", "statuses", "lists"] as const)("rejects bare %s arrays", async (endpoint) => {
    const h = syncHarness();
    const rows = endpoint === "labels" ? labels : endpoint === "statuses" ? taskgroups : milestones;
    h.http((url) => (url.pathname === `/api/v3/${endpoint}` ? rows : undefined));
    await h.mutate(`/api/v3/${endpoint}/${rows[0].id}`);
    expect(h.bytes() === h.original).toBe(true);
  });

  it.each(["repeated IDs", "HTTP failure", "empty continuation", "repeated cursor"])(
    "rejects a later task page with %s",
    async (fault) => {
      const h = syncHarness();
      let laterPageSeen = false;
      h.http((url) => {
        if (url.pathname !== "/api/v3/tasks") return;
        if (!url.searchParams.get("cursor")) {
          return { data: tasks.slice(0, 24), hasMore: true, nextCursor: "cur_24" };
        }
        laterPageSeen = true;
        if (fault === "HTTP failure") return new Response(null, { status: 503, statusText: "Synthetic unavailable" });
        if (fault === "repeated cursor") {
          return { data: tasks.slice(24, 30), hasMore: true, nextCursor: "cur_24" };
        }
        return {
          data: fault === "repeated IDs" ? tasks.slice(0, 24) : [],
          hasMore: fault === "empty continuation",
          nextCursor: fault === "empty continuation" ? "cur_48" : null,
        };
      });
      await h.mutate();
      expect.soft(laterPageSeen).toBe(true);
      expect.soft(h.bytes() === h.original).toBe(true);
      expect(h.read().meta.last_synced === LAST_SYNCED).toBe(true);
    },
  );

  it("rejects a malformed supporting collection before committing tasks", async () => {
    const h = syncHarness();
    h.http((url) => (url.pathname === "/api/v3/labels" ? { data: [{ id: 7 }], hasMore: false } : undefined));
    await h.mutate();
    expect(h.bytes() === h.original).toBe(true);
  });
});
