/**
 * Tool registration tests for Users (NiftyPM API v3)
 * Verifies niftypm_get_current_user calls GET /api/v3/members/me.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerUsersTools } from "../../src/tools/users.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerUsersTools", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerUsersTools(
      server as Parameters<typeof registerUsersTools>[0],
      client as unknown as Parameters<typeof registerUsersTools>[1],
    );
  });

  it("should register 1 user tool", () => {
    expect(server.addTool).toHaveBeenCalledTimes(1);
  });

  it("should register tools with correct names", () => {
    const names = server.getToolNames();
    expect(names).toEqual(["niftypm_get_current_user"]);
  });

  describe("niftypm_get_current_user", () => {
    it("should call v3Get /members/me and return the team member record", async () => {
      const member = {
        id: "mem-1",
        userId: "usr-1",
        name: "Aizat",
        email: "member@example.com",
      };
      client.v3Get.mockResolvedValueOnce(member);
      const tool = server.getTool("niftypm_get_current_user")!;

      const raw = await tool.execute({});

      expect(client.v3Get).toHaveBeenCalledWith("/members/me");
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(member);
    });
  });
});
