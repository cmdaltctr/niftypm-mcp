/**
 * Contract tests for Members tools on NiftyPM API v3 (2 tools).
 * Verifies tool names, v3 endpoint/query mapping, cursor pagination,
 * and rejection of unsupported legacy inputs.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerMembersTools } from "../../src/tools/members.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerMembersTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerMembersTools(
      server as Parameters<typeof registerMembersTools>[0],
      client as unknown as Parameters<typeof registerMembersTools>[1],
    );
  });

  it("should register 2 member tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(2);
    expect(server.getToolNames()).toEqual([
      "niftypm_list_members",
      "niftypm_get_member",
    ]);
  });

  describe("niftypm_list_members", () => {
    it("should call v3List /members with cursor and limit (1..200)", async () => {
      const page = {
        data: [{ id: "m1", name: "Alice", email: "alice@example.com" }],
        hasMore: true,
        nextCursor: "c2",
      };
      client.v3List.mockResolvedValueOnce(page);

      const tool = server.getTool("niftypm_list_members")!;
      const raw = await tool.execute({ limit: 200, cursor: "c1" });

      expect(client.v3List).toHaveBeenCalledWith("/members", {
        limit: 200,
        cursor: "c1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("should allow empty params and zero offset without forwarding offset", async () => {
      const tool = server.getTool("niftypm_list_members")!;
      await tool.execute({ offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/members", {});
    });

    it("should reject non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_members")!;
      await expect(tool.execute({ offset: 50 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject limit outside 1..200 without calling API", async () => {
      const tool = server.getTool("niftypm_list_members")!;
      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject unsupported legacy project_id without calling API", async () => {
      const tool = server.getTool("niftypm_list_members")!;
      await expect(tool.execute({ project_id: "proj-1" })).rejects.toThrow(/project_id/);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should accept and preserve cursor and limit up to 200 in Zod schema", () => {
      const tool = server.getTool("niftypm_list_members")!;
      const parsed = tool.parameters.parse({ limit: 200, cursor: "next-1" });
      expect(parsed).toEqual({ limit: 200, cursor: "next-1" });
    });
  });

  describe("niftypm_get_member", () => {
    it("should call v3Get /members/:id", async () => {
      const record = { id: "member-123", name: "Alice" };
      client.v3Get.mockResolvedValueOnce(record);

      const tool = server.getTool("niftypm_get_member")!;
      const raw = await tool.execute({ member_id: "member-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/members/member-123");
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(record);
    });
  });
});
