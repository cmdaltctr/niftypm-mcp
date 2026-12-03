/**
 * Contract tests for SubTeams (Portfolios) tools on NiftyPM API v3 (/api/v3/portfolios).
 * Covers all 8 tools: method, path, camelCase body, cursor/offset/limit rules,
 * expectedUpdatedAt, whole-set members rejection on PATCH, and multi-call leave_subteam.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerSubTeamsTools } from "../../src/tools/subteams.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerSubTeamsTools (v3 /portfolios)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerSubTeamsTools(server as any, client as any, []);
  });

  it("registers all 8 subteam tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(8);
    const names = server.getToolNames();
    expect(names).toContain("niftypm_list_subteams");
    expect(names).toContain("niftypm_get_subteam");
    expect(names).toContain("niftypm_create_subteam");
    expect(names).toContain("niftypm_update_subteam");
    expect(names).toContain("niftypm_delete_subteam");
    expect(names).toContain("niftypm_add_subteam_members");
    expect(names).toContain("niftypm_remove_subteam_members");
    expect(names).toContain("niftypm_leave_subteam");
  });

  describe("niftypm_list_subteams", () => {
    it("calls v3List /portfolios with limit and cursor", async () => {
      const page = { data: [{ id: "pf-1", name: "Engineering" }], hasMore: true, nextCursor: "c2" };
      client.v3List.mockResolvedValueOnce(page);

      const raw = await server.getTool("niftypm_list_subteams")!.execute({
        limit: 50,
        cursor: "c1",
        offset: 0,
      });

      expect(client.v3List).toHaveBeenCalledWith("/portfolios", {
        limit: 50,
        cursor: "c1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("rejects non-zero offset naming cursor without calling API", async () => {
      await expect(
        server.getTool("niftypm_list_subteams")!.execute({ offset: 20 }),
      ).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("rejects limit outside 1..200 without calling API", async () => {
      await expect(
        server.getTool("niftypm_list_subteams")!.execute({ limit: 250 }),
      ).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_subteam", () => {
    it("calls v3Get /portfolios/:id", async () => {
      await server.getTool("niftypm_get_subteam")!.execute({ subteam_id: "st-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/portfolios/st-123");
      expect(client.get).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_create_subteam", () => {
    it("calls v3Post /portfolios with body", async () => {
      const params = { name: "Engineering", description: "Eng team" };
      await server.getTool("niftypm_create_subteam")!.execute(params);

      expect(client.v3Post).toHaveBeenCalledWith("/portfolios", params);
      expect(client.post).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_update_subteam", () => {
    it("calls v3Patch /portfolios/:id with only supplied fields and expectedUpdatedAt", async () => {
      await server.getTool("niftypm_update_subteam")!.execute({
        subteam_id: "st-1",
        name: "Updated Team",
        expected_updated_at: "2026-05-01T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/portfolios/st-1", {
        name: "Updated Team",
        expectedUpdatedAt: "2026-05-01T12:00:00.000Z",
      });
      expect(client.put).not.toHaveBeenCalled();
    });

    it("rejects whole-set members on PATCH through schema parse without calling API", async () => {
      const tool = server.getTool("niftypm_update_subteam")!;
      await expect(
        tool.execute(
          tool.parameters.parse({
            subteam_id: "st-1",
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
        server.getTool("niftypm_update_subteam")!.execute({
          subteam_id: "st-1",
          name: "Race",
          expected_updated_at: "2026-01-01T00:00:00.000Z",
        }),
      ).rejects.toThrow(/stale_write.*read the record again/i);
    });
  });

  describe("niftypm_delete_subteam", () => {
    it("calls v3Delete /portfolios/:id", async () => {
      await server.getTool("niftypm_delete_subteam")!.execute({ subteam_id: "st-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/portfolios/st-1");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_add_subteam_members", () => {
    it("calls v3Post /portfolios/:id/members with { ids }", async () => {
      await server.getTool("niftypm_add_subteam_members")!.execute({
        subteam_id: "st-1",
        members_ids: ["member-1", "member-2"],
      });

      expect(client.v3Post).toHaveBeenCalledWith("/portfolios/st-1/members", {
        ids: ["member-1", "member-2"],
      });
      expect(client.put).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_remove_subteam_members", () => {
    it("calls v3Post /portfolios/:id/members/remove with { ids }", async () => {
      await server.getTool("niftypm_remove_subteam_members")!.execute({
        subteam_id: "st-1",
        members_ids: ["member-1", "member-2"],
      });

      expect(client.v3Post).toHaveBeenCalledWith("/portfolios/st-1/members/remove", {
        ids: ["member-1", "member-2"],
      });
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_leave_subteam", () => {
    it("reads /members/me then calls v3Post /portfolios/:id/members/remove with { ids: [me.id] }", async () => {
      client.v3Get.mockResolvedValueOnce({ id: "me-77", name: "Current User" });

      await server.getTool("niftypm_leave_subteam")!.execute({ subteam_id: "st-1" });

      expect(client.v3Get).toHaveBeenCalledWith("/members/me");
      expect(client.v3Post).toHaveBeenCalledWith("/portfolios/st-1/members/remove", {
        ids: ["me-77"],
      });
      expect(client.post).not.toHaveBeenCalled();
    });
  });
});
