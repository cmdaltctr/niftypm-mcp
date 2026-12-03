/**
 * Tool registration tests for Webhooks (NiftyPM API v3)
 * Verifies tool names, v3 endpoint/body mapping, cursor pagination,
 * unsupported legacy input rejection, SSRF protection, and secret redaction.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerWebhooksTools } from "../../src/tools/webhooks.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerWebhooksTools", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerWebhooksTools(
      server as Parameters<typeof registerWebhooksTools>[0],
      client as unknown as Parameters<typeof registerWebhooksTools>[1],
    );
  });

  it("should register 4 webhook tools", () => {
    expect(server.addTool).toHaveBeenCalledTimes(4);
  });

  it("should register tools with correct names", () => {
    const names = server.getToolNames();
    expect(names).toEqual([
      "niftypm_list_webhooks",
      "niftypm_create_webhook",
      "niftypm_update_webhook",
      "niftypm_delete_webhook",
    ]);
  });

  describe("niftypm_list_webhooks", () => {
    it("should call v3List /webhooks and ignore optional app_id", async () => {
      const tool = server.getTool("niftypm_list_webhooks")!;
      expect(tool.parameters.safeParse({}).success).toBe(true);

      await tool.execute({ app_id: "app-1", limit: 50, cursor: "cur-1" });

      expect(client.v3List).toHaveBeenCalledWith("/webhooks", {
        limit: 50,
        cursor: "cur-1",
      });
      expect(client.get).not.toHaveBeenCalled();
    });

    it("should reject non-zero offset naming cursor", async () => {
      const tool = server.getTool("niftypm_list_webhooks")!;

      await expect(tool.execute({ offset: 5 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject limit above 200", async () => {
      const tool = server.getTool("niftypm_list_webhooks")!;

      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should redact secret fields from v3 paginated response data items", async () => {
      client.v3List.mockResolvedValueOnce({
        data: [
          {
            id: "wh-1",
            name: "Hook",
            secret: "super-secret",
            api_key: "key-1",
            url: "https://example.com/hook",
          },
        ],
        hasMore: false,
        nextCursor: null,
      });

      const tool = server.getTool("niftypm_list_webhooks")!;
      const result = await tool.execute({});
      const parsed = JSON.parse(result);

      expect(parsed.data[0].secret).toBeUndefined();
      expect(parsed.data[0].api_key).toBeUndefined();
      expect(parsed.data[0].url).toBe("https://example.com/hook");
      expect(parsed.hasMore).toBe(false);
    });
  });

  describe("niftypm_create_webhook", () => {
    it("should call v3Post /webhooks mapping legacy event to events array and defaulting name", async () => {
      const tool = server.getTool("niftypm_create_webhook")!;
      await tool.execute({
        url: "https://example.com/webhook",
        event: "task.created",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/webhooks", {
        name: "Webhook (example.com)",
        url: "https://example.com/webhook",
        events: ["task.created"],
      });
      expect(client.post).not.toHaveBeenCalled();
    });

    it("should forward explicit name, events, active, and api_version", async () => {
      const tool = server.getTool("niftypm_create_webhook")!;
      await tool.execute({
        name: "Task Sync Hook",
        url: "https://example.com/webhook",
        events: ["task.created", "task.updated"],
        active: true,
        api_version: "2026-03-20",
      });

      expect(client.v3Post).toHaveBeenCalledWith("/webhooks", {
        name: "Task Sync Hook",
        url: "https://example.com/webhook",
        events: ["task.created", "task.updated"],
        active: true,
        apiVersion: "2026-03-20",
      });
    });

    it("should reject unsupported legacy app_id and secret inputs", async () => {
      const tool = server.getTool("niftypm_create_webhook")!;

      await expect(
        tool.execute({
          url: "https://example.com/webhook",
          event: "task.created",
          app_id: "app-1",
        }),
      ).rejects.toThrow(/app_id/);

      await expect(
        tool.execute({
          url: "https://example.com/webhook",
          event: "task.created",
          secret: "my-secret",
        }),
      ).rejects.toThrow(/secret/);

      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("should reject when neither event nor events is supplied", async () => {
      const tool = server.getTool("niftypm_create_webhook")!;

      await expect(
        tool.execute({
          name: "Missing Events",
          url: "https://example.com/webhook",
        }),
      ).rejects.toThrow(/events/i);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("should block internal/private webhook URLs via SSRF validation", () => {
      const tool = server.getTool("niftypm_create_webhook")!;

      expect(
        tool.parameters.safeParse({
          url: "http://127.0.0.1/hook",
          event: "task.created",
        }).success,
      ).toBe(false);
    });

    it("should redact secret from v3 create response", async () => {
      client.v3Post.mockResolvedValueOnce({
        id: "wh-2",
        name: "Hook",
        secret: "should-be-redacted",
        url: "https://example.com/hook",
      });

      const tool = server.getTool("niftypm_create_webhook")!;
      const result = await tool.execute({
        url: "https://example.com/hook",
        event: "task.created",
      });
      const parsed = JSON.parse(result);

      expect(parsed.secret).toBeUndefined();
      expect(parsed.id).toBe("wh-2");
    });
  });

  describe("niftypm_update_webhook", () => {
    it("should call v3Patch /webhooks/:id with mapped body and expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_webhook")!;
      await tool.execute({
        webhook_id: "wh-1",
        name: "Renamed Hook",
        url: "https://example.com/new",
        event: "task.updated",
        active: false,
        api_version: "latest",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/webhooks/wh-1", {
        name: "Renamed Hook",
        url: "https://example.com/new",
        events: ["task.updated"],
        active: false,
        apiVersion: "latest",
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
      expect(client.put).not.toHaveBeenCalled();
    });

    it("should prefer events array when provided on update", async () => {
      const tool = server.getTool("niftypm_update_webhook")!;
      await tool.execute({
        webhook_id: "wh-1",
        events: ["task.*", "project.*"],
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/webhooks/wh-1", {
        events: ["task.*", "project.*"],
      });
    });

    it("should redact secret from update response", async () => {
      client.v3Patch.mockResolvedValueOnce({
        id: "wh-1",
        secret: "redacted",
        active: false,
      });

      const tool = server.getTool("niftypm_update_webhook")!;
      const parsed = JSON.parse(await tool.execute({ webhook_id: "wh-1", active: false }));

      expect(parsed.secret).toBeUndefined();
      expect(parsed.active).toBe(false);
    });
  });

  describe("niftypm_delete_webhook", () => {
    it("should call v3Delete /webhooks/:id", async () => {
      const tool = server.getTool("niftypm_delete_webhook")!;
      await tool.execute({ webhook_id: "wh-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/webhooks/wh-1");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });
});
