/**
 * Contract tests for Labels tools on NiftyPM API v3 (5 tools).
 * Verifies tool names, v3 endpoint/query/body mapping, cursor pagination,
 * partial updates with expectedUpdatedAt, and rejection of unsupported legacy inputs.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerLabelsTools } from "../../src/tools/labels.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerLabelsTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerLabelsTools(server as any, client as any, []);
  });

  it("should register 5 label tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(5);
    const names = server.getToolNames();
    expect(names).toEqual([
      "niftypm_list_labels",
      "niftypm_get_label",
      "niftypm_create_label",
      "niftypm_update_label",
      "niftypm_delete_label",
    ]);
  });

  describe("niftypm_list_labels", () => {
    it("should call v3List /labels with cursor, limit (1..200), and type[eq]", async () => {
      const page = {
        data: [{ id: "lb1", name: "Bug", color: "#ff0000", type: "others" }],
        hasMore: true,
        nextCursor: "c2",
      };
      client.v3List.mockResolvedValueOnce(page);

      const tool = server.getTool("niftypm_list_labels")!;
      const raw = await tool.execute({ limit: 200, cursor: "c1", type: "others" });

      expect(client.v3List).toHaveBeenCalledWith("/labels", {
        limit: 200,
        cursor: "c1",
        "type[eq]": "others",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("should allow empty params and zero offset without forwarding offset", async () => {
      const tool = server.getTool("niftypm_list_labels")!;
      await tool.execute({ offset: 0 });

      expect(client.v3List).toHaveBeenCalledWith("/labels", {});
    });

    it("should reject non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_labels")!;
      await expect(tool.execute({ offset: 25 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject limit outside 1..200 without calling API", async () => {
      const tool = server.getTool("niftypm_list_labels")!;
      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject unsupported legacy project_id without calling API", async () => {
      const tool = server.getTool("niftypm_list_labels")!;
      await expect(tool.execute({ project_id: "proj-1" })).rejects.toThrow(/project_id/);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject legacy numeric type (0 or 1) without calling API", async () => {
      const tool = server.getTool("niftypm_list_labels")!;
      await expect(tool.execute({ type: 0 })).rejects.toThrow(/type/);
      await expect(tool.execute({ type: 1 })).rejects.toThrow(/type/);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should accept and preserve cursor, limit up to 200, and type in Zod schema", () => {
      const tool = server.getTool("niftypm_list_labels")!;
      const parsed = tool.parameters.parse({ limit: 200, cursor: "next-1", type: "member" });
      expect(parsed).toEqual({ limit: 200, cursor: "next-1", type: "member" });
    });
  });

  describe("niftypm_get_label", () => {
    it("should call v3Get /labels/:id", async () => {
      const record = { id: "label-123", name: "Urgent", color: "#ff0000" };
      client.v3Get.mockResolvedValueOnce(record);

      const tool = server.getTool("niftypm_get_label")!;
      const raw = await tool.execute({ label_id: "label-123" });

      expect(client.v3Get).toHaveBeenCalledWith("/labels/label-123");
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(record);
    });
  });

  describe("niftypm_create_label", () => {
    it("should call v3Post /labels with name and optional color", async () => {
      const created = { id: "lb-new", name: "Bug", color: "#ff0000" };
      client.v3Post.mockResolvedValueOnce(created);

      const tool = server.getTool("niftypm_create_label")!;
      const raw = await tool.execute({ name: "Bug", color: "#ff0000" });

      expect(client.v3Post).toHaveBeenCalledWith("/labels", {
        name: "Bug",
        color: "#ff0000",
      });
      expect(client.post).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(created);
    });

    it("should omit undefined optional fields when creating a label", async () => {
      const tool = server.getTool("niftypm_create_label")!;
      await tool.execute({ name: "Minimal" });

      expect(client.v3Post).toHaveBeenCalledWith("/labels", { name: "Minimal" });
    });

    it("should reject unsupported legacy project_id without calling API", async () => {
      const tool = server.getTool("niftypm_create_label")!;
      await expect(
        tool.execute({ name: "Bug", color: "#ff0000", project_id: "proj-1" }),
      ).rejects.toThrow(/project_id/);
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_update_label", () => {
    it("should call v3Patch /labels/:id with only supplied fields", async () => {
      const updated = { id: "lb1", name: "Urgent", color: "#ff0000" };
      client.v3Patch.mockResolvedValueOnce(updated);

      const tool = server.getTool("niftypm_update_label")!;
      const raw = await tool.execute({ label_id: "lb1", name: "Urgent" });

      expect(client.v3Patch).toHaveBeenCalledWith("/labels/lb1", {
        name: "Urgent",
      });
      expect(client.put).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(updated);
    });

    it("should map expected_updated_at to expectedUpdatedAt on PATCH", async () => {
      const tool = server.getTool("niftypm_update_label")!;
      await tool.execute({
        label_id: "lb1",
        color: "#00a99b",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/labels/lb1", {
        color: "#00a99b",
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
    });

    it("should accept and preserve expected_updated_at in Zod schema", () => {
      const tool = server.getTool("niftypm_update_label")!;
      const parsed = tool.parameters.parse({
        label_id: "lb1",
        name: "Renamed",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });
      expect(parsed).toEqual({
        label_id: "lb1",
        name: "Renamed",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });
    });
  });

  describe("niftypm_delete_label", () => {
    it("should call v3Delete /labels/:id", async () => {
      const tool = server.getTool("niftypm_delete_label")!;
      await tool.execute({ label_id: "label-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/labels/label-1");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });
});
