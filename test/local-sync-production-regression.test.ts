import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { labels, tasks, tasksWithSubtasks, taskgroups, milestones, mirrorFixture, LAST_SYNCED } from "./fixtures/sync-regression-fixtures.js";
import { syncHarness, restoreSyncTest } from "./fixtures/sync-regression-harness.js";

afterEach(restoreSyncTest);

describe("production v3 LocalSync regression", () => {
  it("real cloud mutation and captured hook retain the populated 48/7/6/7 mirror (with 53 subtasks nested)", async () => {
    const h = syncHarness();
    const before = h.read();
    const result = await h.mutate();
    const after = h.read();
    expect(result).toEqual({ id: "task1", projectId: "proj1" });
    expect(h.captured).toHaveLength(1);
    expect.soft(after.tasks).toHaveLength(48);
    expect.soft(after.labels).toHaveLength(7);
    expect.soft(after.task_lists).toHaveLength(6);
    expect.soft(after.milestones).toHaveLength(7);
    expect.soft(after.meta.created).toBe(before.meta.created);
    expect.soft(after.custom_top_level).toEqual(before.custom_top_level);
    expect(h.getCalls().every(({ url }) => url.pathname.startsWith("/api/v3/"))).toBe(true);
    expect(h.getCalls().find(({ url }) => url.pathname === "/api/v3/tasks")?.url.searchParams.get("projectId")).toBe("proj1");
  });

  it("task-only refresh keeps 48 top-level tasks, 53 nested children, local fields and unrelated sections", async () => {
    const h = syncHarness();
    const before = h.read();
    expect(before.tasks.reduce((sum, t) => sum + t.subtasks.length, 0)).toBe(53);
    await h.mutate();
    const after = h.read();
    expect.soft(after.tasks).toHaveLength(48);
    expect.soft(after.tasks.map((t) => t.id)).toEqual(tasks.map((t) => t.id));
    expect.soft(after.tasks[0]?.name).toBe("Cloud synthetic task 1");
    expect.soft(after.tasks[0]?.story_points).toBe(3);
    expect.soft(after.tasks[1]?.dependency).toBe("SYN-1");
    expect.soft(after.tasks[0]?.task_list).toBe("Synthetic list 1");
    expect.soft(after.tasks[0]?.milestone).toBe("Synthetic milestone 1");
    expect.soft(after.tasks[0]?.labels).toEqual(["Synthetic label 1"]);
    expect.soft(after.tasks[0]?.due_date).toBe("2030-05-06");
    expect.soft(after.tasks.map((t) => t.subtasks)).toEqual(before.tasks.map((t) => t.subtasks));
    expect.soft(after.tasks.map((t) => t.subtask_details)).toEqual(before.tasks.map((t) => t.subtask_details));
    expect.soft(after.tasks[0]?.local_note).toBe(before.tasks[0].local_note);
    for (const key of ["labels", "task_lists", "milestones", "project", "_validation_checklist", "custom_top_level"] as const) {
      expect.soft(after[key]).toEqual(before[key]);
    }
    expect(after.meta.created).toBe(before.meta.created);
    expect(after.meta.last_synced).not.toBe(LAST_SYNCED);
  });

  it("label-only refresh uses local IDs, renames, removes absent IDs and leaves tasks untouched", async () => {
    const h = syncHarness();
    const before = h.read();
    const workspace = [
      { ...labels[0], name: "Renamed synthetic label", color: "#abcdef" },
      ...labels.slice(1, 6),
      { id: "workspaceOnly", name: "Unrelated synthetic label", color: "#000000" },
    ];
    h.http((url) => (url.pathname === "/api/v3/labels" ? { data: workspace, hasMore: false, nextCursor: null } : undefined));
    await h.mutate("/api/v3/labels/lab1");
    const after = h.read();
    expect.soft(after.labels.map((l) => l.id)).toEqual(labels.slice(0, 6).map((l) => l.id));
    expect.soft(after.labels[0]?.name).toBe("Renamed synthetic label");
    expect.soft(after.labels[0]?.color).toBe("#abcdef");
    expect.soft(after.tasks).toEqual(before.tasks);
    expect.soft(after.task_lists).toEqual(before.task_lists);
    expect(h.getCalls()).toHaveLength(1);
    expect(h.getCalls()[0].url.searchParams.has("projectId")).toBe(false);
  });

  it("preserves legacy string estimates without coercing when fresh value is null", async () => {
    const h = syncHarness();
    const mirror = mirrorFixture();
    (mirror.tasks[0] as any).story_points = "3";
    writeFileSync(h.filepath, JSON.stringify(mirror));
    h.http((url) =>
      url.pathname === "/api/v3/tasks"
        ? { data: tasksWithSubtasks.map((task) => ({ ...task, storyPoints: null })), hasMore: false, nextCursor: null }
        : undefined,
    );
    await h.mutate();
    expect(h.read().tasks[0].story_points).toBe("3");
  });

  it("task reference labels use workspace scope without replacing local reference sections", async () => {
    const h = syncHarness();
    await h.mutate();
    const labelReads = h.getCalls().filter(({ url }) => url.pathname === "/api/v3/labels");
    expect(labelReads.length).toBeGreaterThan(0);
    expect(labelReads.every(({ url }) => !url.searchParams.has("projectId"))).toBe(true);
  });

  it.each(["tasks", "labels", "task_lists", "milestones"] as const)(
    "refuses populated-to-empty %s with exact original bytes and timestamp",
    async (entity) => {
      const h = syncHarness();
      const endpoints = { tasks: "tasks", labels: "labels", task_lists: "statuses", milestones: "lists" };
      const path = `/api/v3/${endpoints[entity]}`;
      h.http((url) => (url.pathname === path ? { data: [], hasMore: false, nextCursor: null } : undefined));
      await h.mutate(`${path}/unknown1`);
      expect.soft(h.bytes() === h.original).toBe(true);
      expect(h.read().meta.last_synced === LAST_SYNCED).toBe(true);
    },
  );

  it("already-empty sections accept validated empty responses", async () => {
    const h = syncHarness();
    const empty = mirrorFixture();
    empty.tasks = [];
    writeFileSync(h.filepath, JSON.stringify(empty));
    h.http((url) => (url.pathname === "/api/v3/tasks" ? { data: [], hasMore: false, nextCursor: null } : undefined));
    await h.mutate();
    expect.soft(h.read().tasks).toEqual([]);
    expect.soft(h.read().labels).toEqual(empty.labels);
    expect(h.read().meta.last_synced).not.toBe(LAST_SYNCED);
  });

  it.each([
    ["statuses", "task_lists", taskgroups],
    ["lists", "milestones", milestones],
  ] as const)("%s refresh changes only its owned section", async (endpoint, section, records) => {
    const h = syncHarness();
    const before = h.read();
    h.http((url) => {
      if (url.pathname !== `/api/v3/${endpoint}`) return;
      return {
        data: records.map((r) => ({ ...r, name: "Updated synthetic reference" })),
        hasMore: false,
        nextCursor: null,
      };
    });
    await h.mutate(`/api/v3/${endpoint}/${records[0].id}`);
    const after = h.read();
    expect.soft(after[section]).toHaveLength(records.length);
    expect.soft(after[section][0]?.name).toBe("Updated synthetic reference");
    expect(after.tasks).toEqual(before.tasks);
    expect(after.project).toEqual(before.project);
    expect(after._validation_checklist).toEqual(before._validation_checklist);
  });
});
