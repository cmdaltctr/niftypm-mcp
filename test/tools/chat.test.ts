/**
 * Contract tests for Chat tools on NiftyPM API v3 (2 tools).
 * Verifies tool names, v3 endpoint/query mapping, cursor pagination,
 * and rejection of unsupported legacy inputs.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerChatTools } from "../../src/tools/chat.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerChatTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerChatTools(
      server as Parameters<typeof registerChatTools>[0],
      client as unknown as Parameters<typeof registerChatTools>[1],
    );
  });

  it("should register 2 chat tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(2);
    expect(server.getToolNames()).toEqual([
      "niftypm_list_chats",
      "niftypm_get_chat",
    ]);
  });

  describe("niftypm_list_chats", () => {
    it("should call v3List /chats with cursor and limit (1..200)", async () => {
      const page = {
        data: [{ id: "ch1", name: "General", type: "group" }],
        hasMore: false,
        nextCursor: null,
      };
      client.v3List.mockResolvedValueOnce(page);

      const tool = server.getTool("niftypm_list_chats")!;
      const raw = await tool.execute({ limit: 100, cursor: "c1" });

      expect(client.v3List).toHaveBeenCalledWith("/chats", {
        limit: 100,
        cursor: "c1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("should allow empty params and zero offset without forwarding offset", async () => {
      const tool = server.getTool("niftypm_list_chats")!;
      await tool.execute({ offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/chats", {});
    });

    it("should reject non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_chats")!;
      await expect(tool.execute({ offset: 10 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject limit outside 1..200 without calling API", async () => {
      const tool = server.getTool("niftypm_list_chats")!;
      await expect(tool.execute({ limit: 250 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject unsupported legacy project_id without calling API", async () => {
      const tool = server.getTool("niftypm_list_chats")!;
      await expect(tool.execute({ project_id: "proj-1" })).rejects.toThrow(/project_id/);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should accept and preserve cursor and limit up to 200 in Zod schema", () => {
      const tool = server.getTool("niftypm_list_chats")!;
      const parsed = tool.parameters.parse({ limit: 200, cursor: "next-1" });
      expect(parsed).toEqual({ limit: 200, cursor: "next-1" });
    });
  });

  describe("niftypm_get_chat", () => {
    it("should call v3Get /chats/:id", async () => {
      const record = { id: "chat-123", name: "General", type: "group" };
      client.v3Get.mockResolvedValueOnce(record);

      const tool = server.getTool("niftypm_get_chat")!;
      const raw = await tool.execute({ chat_id: "chat-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/chats/chat-123");
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(record);
    });
  });
});
