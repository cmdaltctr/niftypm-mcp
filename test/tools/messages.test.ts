/**
 * Tool registration tests for Messages (NiftyPM API v3 + legacy v1.0)
 * Verifies tool names, v3 mapping for 5 migrated tools, cursor pagination,
 * and v1.0 retention for mark_message_seen and mark_message_heard.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerMessagesTools } from "../../src/tools/messages.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerMessagesTools", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerMessagesTools(server as any, client as any, []);
  });

  it("should register 7 message tools", () => {
    expect(server.addTool).toHaveBeenCalledTimes(7);
  });

  it("should register tools with correct names", () => {
    const names = server.getToolNames();
    expect(names).toEqual([
      "niftypm_list_messages",
      "niftypm_get_message",
      "niftypm_create_message",
      "niftypm_update_message",
      "niftypm_delete_message",
      "niftypm_mark_message_seen",
      "niftypm_mark_message_heard",
    ]);
  });

  describe("niftypm_list_messages", () => {
    it("should call v3List /messages with mapped bracket filters, limit, and cursor", async () => {
      const page = {
        data: [{ id: "msg-1", text: "Hi", chatId: "chat-1" }],
        hasMore: true,
        nextCursor: "cur-2",
      };
      client.v3List.mockResolvedValueOnce(page);
      const tool = server.getTool("niftypm_list_messages")!;

      const raw = await tool.execute({
        chat_id: "chat-1",
        task_id: "task-2",
        file_id: "file-3",
        doc_id: "doc-4",
        limit: 200,
        cursor: "cur-1",
      });

      expect(client.v3List).toHaveBeenCalledWith("/messages", {
        "chatId[eq]": "chat-1",
        "taskId[eq]": "task-2",
        "fileId[eq]": "file-3",
        "documentId[eq]": "doc-4",
        limit: 200,
        cursor: "cur-1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("should map document_id to documentId[eq]", async () => {
      const tool = server.getTool("niftypm_list_messages")!;

      await tool.execute({ document_id: "doc-9" });

      expect(client.v3List).toHaveBeenCalledWith("/messages", {
        "documentId[eq]": "doc-9",
      });
    });

    it("should reject non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_messages")!;

      await expect(tool.execute({ chat_id: "chat-1", offset: 10 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should allow offset 0 and omit it from query", async () => {
      const tool = server.getTool("niftypm_list_messages")!;

      await tool.execute({ chat_id: "chat-1", offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/messages", {
        "chatId[eq]": "chat-1",
      });
    });

    it("should reject limit above 200", async () => {
      const tool = server.getTool("niftypm_list_messages")!;

      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_message", () => {
    it("should call v3Get /messages/:id", async () => {
      const tool = server.getTool("niftypm_get_message")!;
      await tool.execute({ message_id: "msg-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/messages/msg-123");
      expect(client.get).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_create_message", () => {
    it("should call v3Post /messages with camelCase body", async () => {
      const tool = server.getTool("niftypm_create_message")!;
      await tool.execute({ text: "Hello world", chat_id: "chat-1", type: "text" });

      expect(client.v3Post).toHaveBeenCalledWith("/messages", {
        text: "Hello world",
        chatId: "chat-1",
        type: "text",
      });
      expect(client.post).not.toHaveBeenCalled();
    });

    it("should omit type when not supplied", async () => {
      const tool = server.getTool("niftypm_create_message")!;
      await tool.execute({ text: "Hello", chat_id: "chat-1" });

      expect(client.v3Post).toHaveBeenCalledWith("/messages", {
        text: "Hello",
        chatId: "chat-1",
      });
    });
  });

  describe("niftypm_update_message", () => {
    it("should call v3Patch /messages/:id with text only (no type field)", async () => {
      const tool = server.getTool("niftypm_update_message")!;
      await tool.execute({ message_id: "msg-1", text: "Updated text" });

      expect(client.v3Patch).toHaveBeenCalledWith("/messages/msg-1", {
        text: "Updated text",
      });
      expect(client.put).not.toHaveBeenCalled();
    });

    it("should forward expected_updated_at as expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_message")!;
      await tool.execute({
        message_id: "msg-1",
        text: "Updated text",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/messages/msg-1", {
        text: "Updated text",
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
    });
  });

  describe("niftypm_delete_message", () => {
    it("should call v3Delete /messages/:id", async () => {
      const tool = server.getTool("niftypm_delete_message")!;
      await tool.execute({ message_id: "msg-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/messages/msg-1");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_mark_message_seen (legacy v1.0)", () => {
    it("should keep calling POST /api/v1.0/messages/:id/see", async () => {
      const tool = server.getTool("niftypm_mark_message_seen")!;
      await tool.execute({ message_id: "msg-1" });

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/messages/msg-1/see");
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_mark_message_heard (legacy v1.0)", () => {
    it("should keep calling POST /api/v1.0/messages/:id/hear", async () => {
      const tool = server.getTool("niftypm_mark_message_heard")!;
      await tool.execute({ message_id: "msg-1" });

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/messages/msg-1/hear");
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });
});
