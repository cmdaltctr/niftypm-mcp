/**
 * Contract tests for Projects tools on NiftyPM API v3
 * (9 migrated tools + start_project and add_project_field on v1.0).
 * Covers method, path, JSON body, query mapping, multi-call reporting,
 * 429 stop, cursor/offset/limit rules, unsupported inputs, customFields merge,
 * and stale_write guidance.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerProjectsTools } from "../../src/tools/projects.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerProjectsTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerProjectsTools(
      server as Parameters<typeof registerProjectsTools>[0],
      client as unknown as Parameters<typeof registerProjectsTools>[1],
    );
  });

  it("registers all 11 project tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(11);
    const names = server.getToolNames();
    expect(names).toContain("niftypm_list_projects");
    expect(names).toContain("niftypm_create_project");
    expect(names).toContain("niftypm_get_project");
    expect(names).toContain("niftypm_update_project");
    expect(names).toContain("niftypm_delete_project");
    expect(names).toContain("niftypm_invite_to_project");
    expect(names).toContain("niftypm_leave_project");
    expect(names).toContain("niftypm_start_project");
    expect(names).toContain("niftypm_add_project_field");
    expect(names).toContain("niftypm_get_project_fields");
    expect(names).toContain("niftypm_update_project_field");
  });

  // ── niftypm_list_projects ───────────────────────────────────────────

  describe("niftypm_list_projects", () => {
    it("calls v3List /projects with portfolioId[eq], archived[eq], limit, and cursor", async () => {
      const page = { data: [{ id: "p1", name: "Alpha" }], hasMore: true, nextCursor: "cur-2" };
      client.v3List.mockResolvedValueOnce(page);

      const raw = await server.getTool("niftypm_list_projects")!.execute({
        subteam_id: "pf-1",
        archived: false,
        limit: 200,
        cursor: "cur-1",
      });

      expect(client.v3List).toHaveBeenCalledWith("/projects", {
        "portfolioId[eq]": "pf-1",
        "archived[eq]": false,
        limit: 200,
        cursor: "cur-1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("maps legacy per_page to limit when limit is omitted", async () => {
      await server.getTool("niftypm_list_projects")!.execute({ per_page: 25 });

      expect(client.v3List).toHaveBeenCalledWith("/projects", { limit: 25 });
    });

    it("rejects non-zero offset naming cursor without calling API", async () => {
      await expect(
        server.getTool("niftypm_list_projects")!.execute({ offset: 50 }),
      ).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("allows offset: 0", async () => {
      await server.getTool("niftypm_list_projects")!.execute({ offset: 0, limit: 10 });

      expect(client.v3List).toHaveBeenCalledWith("/projects", { limit: 10 });
    });

    it("rejects legacy page parameter naming page and cursor without calling API", async () => {
      await expect(
        server.getTool("niftypm_list_projects")!.execute({ page: 2 }),
      ).rejects.toThrow(/page.*cursor|cursor.*page/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("rejects limit outside 1..200 without calling API", async () => {
      await expect(
        server.getTool("niftypm_list_projects")!.execute({ limit: 201 }),
      ).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_create_project ──────────────────────────────────────────

  describe("niftypm_create_project", () => {
    it("calls v3Post /projects with JSON body mapping subteam_id and access_type", async () => {
      await server.getTool("niftypm_create_project")!.execute({
        name: "New Project",
        description: "A test project",
        subteam_id: "pf-1",
        access_type: 0,
      });

      expect(client.v3Post).toHaveBeenCalledWith("/projects", {
        name: "New Project",
        description: "A test project",
        portfolioId: "pf-1",
        accessType: "public",
      });
      expect(client.formUpload).not.toHaveBeenCalled();
    });

    it("maps access_type 1 to limited and accepts string v3 access types", async () => {
      await server.getTool("niftypm_create_project")!.execute({
        name: "Limited Project",
        access_type: 1,
      });
      expect(client.v3Post).toHaveBeenLastCalledWith("/projects", {
        name: "Limited Project",
        accessType: "limited",
      });

      await server.getTool("niftypm_create_project")!.execute({
        name: "Workspace Project",
        access_type: "workspace",
      });
      expect(client.v3Post).toHaveBeenLastCalledWith("/projects", {
        name: "Workspace Project",
        accessType: "workspace",
      });
    });

    it("routes template_id to v3Post /projects/from-template", async () => {
      await server.getTool("niftypm_create_project")!.execute({
        name: "From Template",
        template_id: "tpl-9",
        subteam_id: "pf-2",
        access_type: 1,
      });

      expect(client.v3Post).toHaveBeenCalledWith("/projects/from-template", {
        templateId: "tpl-9",
        name: "From Template",
        portfolioId: "pf-2",
        accessType: "limited",
      });
      expect(client.formUpload).not.toHaveBeenCalled();
    });

    it("rejects unsupported legacy inputs nice_id, demo, and access_type=2 without calling API", async () => {
      await expect(
        server.getTool("niftypm_create_project")!.execute({ name: "P", nice_id: "PRJ" }),
      ).rejects.toThrow(/nice_id/);

      await expect(
        server.getTool("niftypm_create_project")!.execute({ name: "P", demo: "true" }),
      ).rejects.toThrow(/demo/);

      await expect(
        server.getTool("niftypm_create_project")!.execute({ name: "P", access_type: 2 }),
      ).rejects.toThrow(/access_type/);

      expect(client.v3Post).not.toHaveBeenCalled();
      expect(client.formUpload).not.toHaveBeenCalled();
    });

    it("rejects description alongside template_id (not allowed on /projects/from-template)", async () => {
      await expect(
        server.getTool("niftypm_create_project")!.execute({
          name: "From Template",
          template_id: "tpl-1",
          description: "Not supported on template endpoint",
        }),
      ).rejects.toThrow(/description/);
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_get_project ─────────────────────────────────────────────

  describe("niftypm_get_project", () => {
    it("calls v3Get /projects/:id", async () => {
      await server.getTool("niftypm_get_project")!.execute({ project_id: "proj-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/projects/proj-123");
      expect(client.get).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_update_project ──────────────────────────────────────────

  describe("niftypm_update_project", () => {
    it("calls v3Patch /projects/:id with only supplied fields and expectedUpdatedAt", async () => {
      await server.getTool("niftypm_update_project")!.execute({
        project_id: "proj-1",
        name: "Updated",
        description: "New desc",
        archived: true,
        expected_updated_at: "2026-05-01T10:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/projects/proj-1", {
        name: "Updated",
        description: "New desc",
        archived: true,
        expectedUpdatedAt: "2026-05-01T10:00:00.000Z",
      });
      expect(client.put).not.toHaveBeenCalled();
    });

    it("rejects unsupported legacy status input without calling API", async () => {
      await expect(
        server.getTool("niftypm_update_project")!.execute({
          project_id: "proj-1",
          status: "active",
        }),
      ).rejects.toThrow(/status/);
      expect(client.v3Patch).not.toHaveBeenCalled();
    });

    it("rejects whole-set members on PATCH through schema parse without calling API", async () => {
      const tool = server.getTool("niftypm_update_project")!;
      await expect(
        tool.execute(
          tool.parameters.parse({
            project_id: "proj-1",
            members: ["m-1"],
          }),
        ),
      ).rejects.toThrow(/members/i);
      expect(client.v3Patch).not.toHaveBeenCalled();
    });

    it("surfaces stale_write error with re-read guidance", async () => {
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (409) [stale_write]: Stale write. Read the record again and repeat the change.",
          409,
          "stale_write",
        ),
      );

      await expect(
        server.getTool("niftypm_update_project")!.execute({
          project_id: "proj-1",
          name: "Race",
          expected_updated_at: "2026-01-01T00:00:00.000Z",
        }),
      ).rejects.toThrow(/stale_write.*read the record again/i);
    });
  });

  // ── niftypm_delete_project ──────────────────────────────────────────

  describe("niftypm_delete_project", () => {
    it("calls v3Delete /projects/:id", async () => {
      await server.getTool("niftypm_delete_project")!.execute({ project_id: "proj-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/projects/proj-1");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_invite_to_project ───────────────────────────────────────

  describe("niftypm_invite_to_project", () => {
    it("adds an existing member via v3Post /projects/:id/members { memberId }", async () => {
      await server.getTool("niftypm_invite_to_project")!.execute({
        project_id: "proj-1",
        user_id: "user-1",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/projects/proj-1/members", {
        memberId: "user-1",
      });
      expect(client.post).not.toHaveBeenCalled();
    });

    it("rejects role when adding an existing member without calling API", async () => {
      await expect(
        server.getTool("niftypm_invite_to_project")!.execute({
          project_id: "proj-1",
          user_id: "user-1",
          role: "member",
        }),
      ).rejects.toThrow(/role/);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("invites a new person by email via v3Post /members { email, projectId, roleId }", async () => {
      await server.getTool("niftypm_invite_to_project")!.execute({
        project_id: "proj-1",
        email: "new@example.com",
        name: "New Person",
        role: "manager",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/members", {
        email: "new@example.com",
        name: "New Person",
        roleId: "manager",
        projectId: "proj-1",
      });
    });

    it("adds multiple existing members via runMultiCall and stops on first 429", async () => {
      client.v3Post
        .mockResolvedValueOnce({ ok: true })
        .mockRejectedValueOnce(
          new NiftyPMV3Error("NiftyPM API error (429) [rate_limited]: retry after 600 seconds", 429, "rate_limited", 600),
        );

      const raw = await server.getTool("niftypm_invite_to_project")!.execute({
        project_id: "proj-1",
        member_ids: ["m1", "m2", "m3"],
      });

      expect(client.v3Post).toHaveBeenCalledTimes(2);
      expect(client.v3Post).toHaveBeenNthCalledWith(1, "/projects/proj-1/members", { memberId: "m1" });
      expect(client.v3Post).toHaveBeenNthCalledWith(2, "/projects/proj-1/members", { memberId: "m2" });

      const report = JSON.parse(raw);
      expect(report.rateLimited).toBe(true);
      expect(report.succeeded).toHaveLength(1);
      expect(report.succeeded[0].item).toBe("m1");
      expect(report.failed).toHaveLength(2);
      expect(report.failed.map((f: any) => f.item)).toEqual(["m2", "m3"]);
    });

    it("invites multiple emails via runMultiCall to POST /members", async () => {
      client.v3Post.mockResolvedValue({ id: "mem-new" });

      const raw = await server.getTool("niftypm_invite_to_project")!.execute({
        project_id: "proj-1",
        emails: ["a@example.com", "b@example.com"],
        role: "member",
      });

      expect(client.v3Post).toHaveBeenCalledTimes(2);
      expect(client.v3Post).toHaveBeenNthCalledWith(1, "/members", {
        email: "a@example.com",
        projectId: "proj-1",
        roleId: "member",
      });
      expect(client.v3Post).toHaveBeenNthCalledWith(2, "/members", {
        email: "b@example.com",
        projectId: "proj-1",
        roleId: "member",
      });

      const report = JSON.parse(raw);
      expect(report.succeeded).toHaveLength(2);
      expect(report.failed).toHaveLength(0);
      expect(report.rateLimited).toBe(false);
    });

    it("throws when neither member ID nor email is provided", async () => {
      await expect(
        server.getTool("niftypm_invite_to_project")!.execute({ project_id: "proj-1" }),
      ).rejects.toThrow(/user_id|email/i);
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_leave_project ───────────────────────────────────────────

  describe("niftypm_leave_project", () => {
    it("reads /members/me then calls v3Post /projects/:id/members/remove with memberId", async () => {
      client.v3Get.mockResolvedValueOnce({ id: "me-42", name: "Current User" });

      await server.getTool("niftypm_leave_project")!.execute({ project_id: "proj-1" });

      expect(client.v3Get).toHaveBeenCalledWith("/members/me");
      expect(client.v3Post).toHaveBeenCalledWith("/projects/proj-1/members/remove", {
        memberId: "me-42",
      });
      expect(client.post).not.toHaveBeenCalled();
    });
  });

  // ── Legacy v1.0 tools (no v3 counterpart) ───────────────────────────

  describe("niftypm_start_project (legacy v1.0)", () => {
    it("stays on POST /api/v1.0/projects/:id/start", async () => {
      await server.getTool("niftypm_start_project")!.execute({ project_id: "proj-1" });

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/projects/proj-1/start", {});
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_add_project_field (legacy v1.0)", () => {
    it("stays on POST /api/v1.0/projects/:id/fields", async () => {
      await server.getTool("niftypm_add_project_field")!.execute({
        project_id: "proj-1",
        field_id: "field-1",
        value: "test",
      });

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/projects/proj-1/fields", {
        field_id: "field-1",
        value: "test",
      });
      expect(client.v3Post).not.toHaveBeenCalled();
      expect(client.v3Patch).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_get_project_fields ──────────────────────────────────────

  describe("niftypm_get_project_fields", () => {
    it("calls v3Get /projects/:id with expand=customFields", async () => {
      await server.getTool("niftypm_get_project_fields")!.execute({ project_id: "proj-1" });

      expect(client.v3Get).toHaveBeenCalledWith("/projects/proj-1", { expand: "customFields" });
      expect(client.get).not.toHaveBeenCalled();
    });
  });

  // ── niftypm_update_project_field ────────────────────────────────────

  describe("niftypm_update_project_field", () => {
    it("reads existing customFields, merges target field, and calls v3Patch /projects/:id", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "proj-1",
        customFields: [
          { customFieldId: "field-existing", value: "keep-me" },
          { customFieldId: "field-1", value: "old-val" },
        ],
      });

      await server.getTool("niftypm_update_project_field")!.execute({
        project_id: "proj-1",
        field_id: "field-1",
        value: "new-val",
        expected_updated_at: "2026-05-01T00:00:00.000Z",
      });

      expect(client.v3Get).toHaveBeenCalledWith("/projects/proj-1", { expand: "customFields" });
      expect(client.v3Patch).toHaveBeenCalledWith("/projects/proj-1", {
        customFields: [
          { customFieldId: "field-existing", value: "keep-me" },
          { customFieldId: "field-1", value: "new-val" },
        ],
        expectedUpdatedAt: "2026-05-01T00:00:00.000Z",
      });
      expect(client.put).not.toHaveBeenCalled();
    });

    it("appends field when not yet present and coerces null/undefined to empty string", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "proj-1",
        customFields: [{ customFieldId: "field-a", value: "1" }],
      });

      await server.getTool("niftypm_update_project_field")!.execute({
        project_id: "proj-1",
        field_id: "field-b",
        value: null,
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/projects/proj-1", {
        customFields: [
          { customFieldId: "field-a", value: "1" },
          { customFieldId: "field-b", value: "" },
        ],
      });
    });

    it("forwards project.updatedAt as expectedUpdatedAt when caller omits expected_updated_at", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "proj-1",
        updatedAt: "2026-05-10T08:00:00.000Z",
        customFields: [{ customFieldId: "field-a", value: "old" }],
      });

      await server.getTool("niftypm_update_project_field")!.execute({
        project_id: "proj-1",
        field_id: "field-a",
        value: "new",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/projects/proj-1", {
        customFields: [{ customFieldId: "field-a", value: "new" }],
        expectedUpdatedAt: "2026-05-10T08:00:00.000Z",
      });
    });

    it("prefers caller expected_updated_at over project.updatedAt when both are present", async () => {
      client.v3Get.mockResolvedValueOnce({
        id: "proj-1",
        updatedAt: "2026-05-10T08:00:00.000Z",
        customFields: [{ customFieldId: "field-a", value: "old" }],
      });

      await server.getTool("niftypm_update_project_field")!.execute({
        project_id: "proj-1",
        field_id: "field-a",
        value: "new",
        expected_updated_at: "2026-05-09T00:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/projects/proj-1", {
        customFields: [{ customFieldId: "field-a", value: "new" }],
        expectedUpdatedAt: "2026-05-09T00:00:00.000Z",
      });
    });
  });
});
