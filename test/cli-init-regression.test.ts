import { afterEach, describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { tasks, tasksWithSubtasks, mirrorFixture } from "./fixtures/sync-regression-fixtures.js";
import { cliHarness, controls, expectRefused, projectRecord, PRIVATE_MARKER, restoreCliTest } from "./fixtures/cli-regression-harness.js";

afterEach(restoreCliTest);

describe("public runCli init selection and protected creation (v3)", () => {
  it("completes the cursor-paginated project list before selecting, without a project-detail GET", async () => {
    const h = cliHarness({ existing: false, answers: ["2"] });
    let projectPagesAtSelection = 0;
    controls.onQuestion = (question) => {
      if (question.includes("Select a project")) {
        projectPagesAtSelection = h.getCalls().filter(({ url }) => url.pathname === "/api/v3/projects").length;
      }
    };
    h.http((url) => {
      if (url.pathname !== "/api/v3/projects") return;
      const cursor = url.searchParams.get("cursor");
      if (!cursor) {
        return { data: [{ id: "other1", name: "Other synthetic project" }], hasMore: true, nextCursor: "cur_p2" };
      }
      return { data: [projectRecord], hasMore: false, nextCursor: null };
    });
    expect.soft(await h.run(["init"])).toEqual({ code: 0, escaped: false });
    expect.soft(controls.questions.some((question) => question.includes("Select a project"))).toBe(true);
    expect.soft(projectPagesAtSelection).toBe(2);
    expect.soft(h.getCalls().filter(({ url }) => url.pathname === "/api/v3/projects")
      .map(({ url }) => url.searchParams.get("cursor"))).toEqual([null, "cur_p2"]);
    expect.soft(h.getCalls().some(({ url }) => /^\/api\/v3\/projects\//.test(url.pathname))).toBe(false);
    expect.soft(h.exists()).toBe(true);
    if (h.exists()) {
      expect.soft(h.read().tasks.length).toBe(48);
      expect.soft(h.read().meta.niftypm_project_id).toBe("proj1");
      expect.soft(h.read().project.name).toBe(projectRecord.name);
      expect.soft(h.read().meta.last_synced.length > 0).toBe(true);
    }
    expect.soft(controls.renames.includes(h.filepath)).toBe(true);
    expect.soft(h.getCalls().filter(({ url }) => url.pathname.endsWith("/members"))
      .every(({ url }) => url.searchParams.get("limit") === "200" && !url.searchParams.has("projectId"))).toBe(true);
    expect(h.getCalls().filter(({ url }) => url.pathname.endsWith("/labels"))
      .every(({ url }) => !url.searchParams.has("projectId"))).toBe(true);
  });

  it.each([
    { data: [projectRecord], projects: [projectRecord], hasMore: false },
    { data: [projectRecord] },
    { data: [projectRecord], hasMore: "false" },
    { data: [projectRecord], hasMore: null },
    [projectRecord],
    { data: [{ ...projectRecord, id: "bad/id" }], hasMore: false },
    { data: [{ ...projectRecord, name: 42 }], hasMore: false },
  ].map((response) => [response]))("rejects unsafe project-list %j before prompts, collection fetches or writes", async (response) => {
    const h = cliHarness();
    h.http((url) => (url.pathname === "/api/v3/projects" ? response : undefined));
    expectRefused(h, await h.run(["init"]));
    expect.soft(controls.questions.length).toBe(0);
    expect.soft(controls.writes.length).toBe(0);
    expect(h.getCalls().every(({ url }) => url.pathname === "/api/v3/projects")).toBe(true);
  });

  it.each(["repeat", "failure", "no-progress"])("rejects project pagination %s before selection", async (fault) => {
    const h = cliHarness();
    h.http((url) => {
      if (url.pathname !== "/api/v3/projects") return;
      if (!url.searchParams.get("cursor")) {
        return { data: [projectRecord], hasMore: true, nextCursor: "cur_2" };
      }
      if (fault === "failure") return new Response(PRIVATE_MARKER, { status: 503 });
      return {
        data: fault === "repeat" ? [projectRecord] : [],
        hasMore: fault === "no-progress",
        nextCursor: fault === "no-progress" ? "cur_3" : null,
      };
    });
    expectRefused(h, await h.run(["init"]));
    expect.soft(controls.questions.length).toBe(0);
    expect(h.getCalls().filter(({ url }) => url.pathname === "/api/v3/projects")
      .map(({ url }) => url.searchParams.get("cursor"))).toEqual([null, "cur_2"]);
  });

  it("creates a valid new empty mirror atomically without --allow-empty or a backup", async () => {
    const h = cliHarness({ existing: false });
    h.http((url) => {
      if (/\/(tasks|labels|statuses|lists)$/.test(url.pathname)) {
        return { data: [], hasMore: false, nextCursor: null };
      }
    });
    expect.soft((await h.run(["init"])).code).toBe(0);
    expect.soft(h.exists()).toBe(true);
    if (h.exists()) expect.soft(h.read().tasks.length).toBe(0);
    expect.soft(h.backups().length).toBe(0);
    expect(controls.renames.includes(h.filepath)).toBe(true);
  });

  it("declining an existing target leaves its exact bytes unchanged", async () => {
    const h = cliHarness({ answers: ["1", "n"] });
    expect.soft(await h.run(["init"])).toEqual({ code: 0, escaped: false });
    expect.soft(controls.questions.some((question) => question.includes("Overwrite"))).toBe(true);
    expect.soft(h.bytes() === h.original).toBe(true);
    expect(controls.writes.length).toBe(0);
  });

  it("confirmed same-project overwrite preserves 48 parents, 53 children and local enrichment with an exact backup", async () => {
    const h = cliHarness();
    h.http((url) => {
      if (!url.pathname.endsWith("/tasks")) return;
      const cursor = url.searchParams.get("cursor");
      if (!cursor) {
        return { data: tasksWithSubtasks.slice(0, 50), hasMore: true, nextCursor: "cur_50" };
      }
      return { data: tasksWithSubtasks.slice(50), hasMore: false, nextCursor: null };
    });
    expect.soft(await h.run(["init"])).toEqual({ code: 0, escaped: false });
    expect.soft(controls.questions.some((question) => question.includes("Overwrite"))).toBe(true);
    const data = h.read();
    expect.soft(data.tasks.length).toBe(48);
    expect.soft(data.tasks.reduce((count, task) => count + task.subtasks.length, 0)).toBe(53);
    expect.soft(data.tasks[0].name === tasks[0].name).toBe(true);
    expect.soft(data.tasks[0].subtask_details).toEqual(mirrorFixture().tasks[0].subtask_details);
    expect.soft(data.tasks[0].local_note).toBe("Retain local-only field");
    expect.soft(data.meta.created).toBe(mirrorFixture().meta.created);
    expect.soft(data.custom_top_level).toEqual({ preserve: true });
    expect.soft(h.getCalls().filter(({ url }) => url.pathname.endsWith("/tasks"))
      .map(({ url }) => url.searchParams.get("cursor"))).toEqual([null, "cur_50"]);
    expect(h.backups().some((bytes) => bytes === h.original)).toBe(true);
  });

  it("rechecks the target project's binding even after overwrite confirmation", async () => {
    const h = cliHarness();
    let changed = false;
    controls.onQuestion = (question) => {
      if (!question.includes("Overwrite")) return;
      changed = true;
      const other = mirrorFixture();
      other.meta.niftypm_project_id = "other1";
      writeFileSync(h.filepath, JSON.stringify(other, null, 3) + "\n\n");
    };
    const result = await h.run(["init", "--allow-empty"]);
    const otherBytes = JSON.stringify({ ...mirrorFixture(), meta: { ...mirrorFixture().meta, niftypm_project_id: "other1" } }, null, 3) + "\n\n";
    expect.soft(changed).toBe(true);
    expect.soft(controls.questions.some((question) => question.includes("Overwrite"))).toBe(true);
    expect.soft(result).toEqual({ code: 1, escaped: false });
    expect.soft(h.bytes() === otherBytes).toBe(true);
    expect(h.safe()).toBe(true);
  });

  it("refuses to empty a confirmed populated target without --allow-empty", async () => {
    const h = cliHarness();
    h.http((url) => (url.pathname.endsWith("/tasks") ? { data: [], hasMore: false, nextCursor: null } : undefined));
    expectRefused(h, await h.run(["init"]));
    expect.soft(controls.questions.some((question) => question.includes("Overwrite"))).toBe(true);
    expect(h.stderr.mock.calls.some((args) => args.some((arg) => String(arg).includes("--allow-empty")))).toBe(true);
  });

  it("--allow-empty permits a confirmed validated clear with exact backup bytes", async () => {
    const h = cliHarness();
    h.http((url) => (url.pathname.endsWith("/tasks") ? { data: [], hasMore: false, nextCursor: null } : undefined));
    expect.soft((await h.run(["init", "--allow-empty"])).code).toBe(0);
    expect.soft(controls.questions.some((question) => question.includes("Overwrite"))).toBe(true);
    expect.soft(h.read().tasks.length).toBe(0);
    expect.soft(h.backups().some((bytes) => bytes === h.original)).toBe(true);
    expect(process.env.NIFTYPM_AUTO_SYNC).toBeUndefined();
  });

  it("paginates v3 members using cursor until hasMore=false", async () => {
    const h = cliHarness();
    h.http((url) => {
      if (!url.pathname.endsWith("/members")) return;
      if (!url.searchParams.get("cursor")) {
        return { data: [{ id: "member1" }], hasMore: true, nextCursor: "cur_m2" };
      }
      return { data: [{ id: "member2" }], hasMore: false, nextCursor: null };
    });
    expect.soft((await h.run(["init"])).code).toBe(0);
    expect.soft(h.read().tasks.length).toBe(48);
    const memberCalls = h.getCalls().filter(({ url }) => url.pathname.endsWith("/members"));
    expect.soft(memberCalls.map(({ url }) => url.searchParams.get("cursor"))).toEqual([null, "cur_m2"]);
  });

  it.each([
    { data: [], hasMore: true, nextCursor: "cur_stuck" },
    { data: [] },
    [{ id: "member1" }],
    { data: [], hasMore: "false" },
    { data: [{ id: "" }], hasMore: false },
  ].map((response) => [response]))("rejects unsafe v3 members %j even with --allow-empty", async (response) => {
    const h = cliHarness();
    h.http((url) => (url.pathname.endsWith("/members") ? response : undefined));
    expectRefused(h, await h.run(["init", "--allow-empty"]));
  });

  it.each(["backup", "temp", "rename"] as const)("owns a safe %s failure after confirmation without replacing the target", async (fault) => {
    const h = cliHarness();
    controls.fault = fault;
    expectRefused(h, await h.run(["init"]));
    expect.soft(controls.questions.some((question) => question.includes("Overwrite"))).toBe(true);
    expect(controls.injected).toBe(true);
  });

  it("owns a safe fetch-error exit without the index fallback", async () => {
    const h = cliHarness();
    h.http(() => { throw new Error(PRIVATE_MARKER); });
    expectRefused(h, await h.run(["init"]));
  });

  it.each(["init", "sync"])("%s with no configured credentials exits 1 before HTTP", async (command) => {
    const h = cliHarness();
    for (const key of ["API_TOKEN", "CLIENT_ID", "CLIENT_SECRET", "ACCESS_TOKEN", "REFRESH_TOKEN", "TEAM_TOKEN"]) {
      process.env[`NIFTYPM_${key}`] = "";
    }
    expectRefused(h, await h.run([command]));
    expect(h.calls.length).toBe(0);
  });
});
