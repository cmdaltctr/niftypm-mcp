/**
 * Contract tests for Custom Fields tools on NiftyPM API v3 (2 tools).
 * Verifies tool names, v3 endpoint/query mapping (/custom-fields, projectId[eq]),
 * and cursor pagination.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerFieldsTools } from "../../src/tools/fields.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerFieldsTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerFieldsTools(
      server as Parameters<typeof registerFieldsTools>[0],
      client as unknown as Parameters<typeof registerFieldsTools>[1],
    );
  });

  it("should register 2 field tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(2);
    expect(server.getToolNames()).toEqual([
      "niftypm_list_custom_fields",
      "niftypm_get_custom_field",
    ]);
  });

  describe("niftypm_list_custom_fields", () => {
    it("should call v3List /custom-fields with projectId[eq], limit, and cursor", async () => {
      const page = {
        data: [{ id: "cf1", name: "Priority", type: "dropdown" }],
        hasMore: true,
        nextCursor: "c2",
      };
      client.v3List.mockResolvedValueOnce(page);

      const tool = server.getTool("niftypm_list_custom_fields")!;
      const raw = await tool.execute({
        project_id: "proj-1",
        limit: 200,
        cursor: "c1",
      });

      expect(client.v3List).toHaveBeenCalledWith("/custom-fields", {
        "projectId[eq]": "proj-1",
        limit: 200,
        cursor: "c1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("should allow empty params and zero offset without forwarding offset", async () => {
      const tool = server.getTool("niftypm_list_custom_fields")!;
      await tool.execute({ offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/custom-fields", {});
    });

    it("should reject non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_custom_fields")!;
      await expect(tool.execute({ offset: 20 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject limit outside 1..200 without calling API", async () => {
      const tool = server.getTool("niftypm_list_custom_fields")!;
      await expect(tool.execute({ limit: 0 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should accept and preserve cursor and limit up to 200 in Zod schema", () => {
      const tool = server.getTool("niftypm_list_custom_fields")!;
      const parsed = tool.parameters.parse({ project_id: "proj-1", limit: 200, cursor: "next-1" });
      expect(parsed).toEqual({ project_id: "proj-1", limit: 200, cursor: "next-1" });
    });
  });

  describe("niftypm_get_custom_field", () => {
    it("should call v3Get /custom-fields/:id", async () => {
      const record = { id: "field-123", name: "Priority", type: "dropdown" };
      client.v3Get.mockResolvedValueOnce(record);

      const tool = server.getTool("niftypm_get_custom_field")!;
      const raw = await tool.execute({ field_id: "field-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/custom-fields/field-123");
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(record);
    });
  });
});
