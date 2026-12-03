/**
 * Tests for Checklist Tools on NiftyPM API v3.
 * Verifies tool registration, v3 endpoint/body mapping, multi-call item creation
 * (including 429 stop), two-call get_checklist, and zero calls to api.niftypm.com.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { registerChecklistsTools } from "../../src/tools/checklists.js";
import { NiftyPMClient, NiftyPMV3Error } from "../../src/client.js";
import type { NiftyPMConfig } from "../../src/config.js";
import { createMockServer, createMockClient } from "../helpers.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("registerChecklistsTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerChecklistsTools(server as any, client as any, []);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("registers all 8 checklist tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(8);
    expect(server.getToolNames()).toEqual([
      "niftypm_create_checklist",
      "niftypm_get_checklist",
      "niftypm_update_checklist",
      "niftypm_delete_checklist",
      "niftypm_create_checklist_items",
      "niftypm_update_checklist_item",
      "niftypm_toggle_checklist_item",
      "niftypm_delete_checklist_item",
    ]);
  });

  describe("niftypm_create_checklist", () => {
    it("sends POST /checklists with { taskId, name }", async () => {
      client.v3Post.mockResolvedValueOnce({
        id: "clk-1",
        name: "Release checks",
        order: 100,
        taskId: "t-1",
      });
      const tool = server.getTool("niftypm_create_checklist")!;
      const raw = await tool.execute({ task_id: "t-1", name: "Release checks" });

      expect(client.v3Post).toHaveBeenCalledWith("/checklists", {
        taskId: "t-1",
        name: "Release checks",
      });
      expect(JSON.parse(raw)).toMatchObject({ id: "clk-1", taskId: "t-1" });
    });
  });

  describe("niftypm_get_checklist", () => {
    it("reads GET /checklists/:id and lists all items by checklistId[eq]", async () => {
      client.v3Get.mockResolvedValueOnce({ id: "clk-1", name: "Checks", taskId: "t-1" });
      client.v3ListAll.mockResolvedValueOnce([
        { id: "i-1", name: "Step 1", completed: false, checklistId: "clk-1" },
        { id: "i-2", name: "Step 2", completed: true, checklistId: "clk-1" },
      ]);
      const tool = server.getTool("niftypm_get_checklist")!;
      const raw = await tool.execute({ checklist_id: "clk-1" });

      expect(client.v3Get).toHaveBeenCalledWith("/checklists/clk-1");
      expect(client.v3ListAll).toHaveBeenCalledWith("/checklist-items", {
        "checklistId[eq]": "clk-1",
      });
      expect(JSON.parse(raw)).toEqual({
        id: "clk-1",
        name: "Checks",
        taskId: "t-1",
        items: [
          { id: "i-1", name: "Step 1", completed: false, checklistId: "clk-1" },
          { id: "i-2", name: "Step 2", completed: true, checklistId: "clk-1" },
        ],
      });
    });
  });

  describe("niftypm_update_checklist", () => {
    it("sends PATCH /checklists/:id with { name } and optional expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_checklist")!;
      await tool.execute({
        checklist_id: "clk-1",
        name: "Renamed",
        expected_updated_at: "2026-05-31T12:00:00.000Z",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/checklists/clk-1", {
        name: "Renamed",
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
    });
  });

  describe("niftypm_delete_checklist", () => {
    it("sends DELETE /checklists/:id", async () => {
      const tool = server.getTool("niftypm_delete_checklist")!;
      await tool.execute({ checklist_id: "clk-1" });

      expect(client.v3Delete).toHaveBeenCalledWith("/checklists/clk-1");
    });
  });

  describe("niftypm_create_checklist_items", () => {
    it("sends one POST /checklist-items per item and reports per-item outcomes", async () => {
      client.v3Post
        .mockResolvedValueOnce({ id: "i-1", name: "One", checklistId: "clk-1", completed: false })
        .mockResolvedValueOnce({ id: "i-2", name: "Two", checklistId: "clk-1", completed: false });

      const tool = server.getTool("niftypm_create_checklist_items")!;
      const raw = await tool.execute({
        checklist_id: "clk-1",
        names: ["One", "Two"],
      });

      expect(client.v3Post).toHaveBeenCalledTimes(2);
      expect(client.v3Post).toHaveBeenNthCalledWith(1, "/checklist-items", {
        checklistId: "clk-1",
        name: "One",
      });
      expect(client.v3Post).toHaveBeenNthCalledWith(2, "/checklist-items", {
        checklistId: "clk-1",
        name: "Two",
      });

      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(2);
      expect(parsed.failed).toHaveLength(0);
    });

    it("stops at the first 429 and lists created vs remaining items", async () => {
      client.v3Post
        .mockResolvedValueOnce({ id: "i-1", name: "One", checklistId: "clk-1" })
        .mockRejectedValueOnce(
          new NiftyPMV3Error("NiftyPM API error (429): retry after 600 seconds", 429, "rate_limited", "600"),
        );

      const tool = server.getTool("niftypm_create_checklist_items")!;
      const raw = await tool.execute({
        checklist_id: "clk-1",
        names: ["One", "Two", "Three"],
      });

      expect(client.v3Post).toHaveBeenCalledTimes(2);
      const parsed = JSON.parse(raw);
      expect(parsed.succeeded).toHaveLength(1);
      expect(parsed.failed).toHaveLength(2);
      expect(parsed.failed[0].error).toContain("600");
      expect(parsed.failed[1].item).toBe("Three");
      expect(parsed.rateLimited).toBe(true);
    });

    it("rejects empty names array", () => {
      const tool = server.getTool("niftypm_create_checklist_items")!;
      expect(() =>
        tool.parameters.parse({ checklist_id: "clk-1", names: [] }),
      ).toThrow();
    });
  });

  describe("niftypm_update_checklist_item", () => {
    it("sends PATCH /checklist-items/:item_id with { name }", async () => {
      const tool = server.getTool("niftypm_update_checklist_item")!;
      await tool.execute({
        checklist_id: "clk-1",
        item_id: "itm-2",
        name: "Updated item",
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/checklist-items/itm-2", {
        name: "Updated item",
      });
    });
  });

  describe("niftypm_toggle_checklist_item", () => {
    it("sends PATCH /checklist-items/:item_id with { completed }", async () => {
      const tool = server.getTool("niftypm_toggle_checklist_item")!;
      await tool.execute({
        checklist_id: "clk-1",
        item_id: "itm-2",
        completed: true,
      });

      expect(client.v3Patch).toHaveBeenCalledWith("/checklist-items/itm-2", {
        completed: true,
      });
    });
  });

  describe("niftypm_delete_checklist_item", () => {
    it("sends DELETE /checklist-items/:item_id", async () => {
      const tool = server.getTool("niftypm_delete_checklist_item")!;
      await tool.execute({
        checklist_id: "clk-1",
        item_id: "itm-2",
      });

      expect(client.v3Delete).toHaveBeenCalledWith("/checklist-items/itm-2");
    });
  });

  // ── Task 3.3: No checklist tool hits api.niftypm.com ────────────────

  describe("no requests to private api.niftypm.com host", () => {
    it("routes every checklist tool through https://openapi.niftypm.com/api/v3", async () => {
      const realServer = createMockServer();
      const realClient = new NiftyPMClient({
        apiToken: "nft_user_test",
        clientId: "",
        clientSecret: "",
        accessToken: "",
        refreshToken: "",
        teamToken: "should-never-be-used",
        baseUrl: "https://openapi.niftypm.com",
        internalBaseUrl: "https://api.niftypm.com",
        enabledTools: {} as NiftyPMConfig["enabledTools"],
        disabledTools: [],
      });
      registerChecklistsTools(realServer as any, realClient, []);

      const seenUrls: string[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
        const url = String(input);
        seenUrls.push(url);
        if (url.includes("/checklist-items?")) {
          return jsonResponse({ data: [], hasMore: false, nextCursor: null });
        }
        return jsonResponse({ id: "ok" });
      });

      await realServer.getTool("niftypm_create_checklist")!.execute({ task_id: "t1", name: "C" });
      await realServer.getTool("niftypm_get_checklist")!.execute({ checklist_id: "c1" });
      await realServer.getTool("niftypm_update_checklist")!.execute({ checklist_id: "c1", name: "C2" });
      await realServer.getTool("niftypm_delete_checklist")!.execute({ checklist_id: "c1" });
      await realServer.getTool("niftypm_create_checklist_items")!.execute({ checklist_id: "c1", names: ["A"] });
      await realServer.getTool("niftypm_update_checklist_item")!.execute({ checklist_id: "c1", item_id: "i1", name: "B" });
      await realServer.getTool("niftypm_toggle_checklist_item")!.execute({ checklist_id: "c1", item_id: "i1", completed: true });
      await realServer.getTool("niftypm_delete_checklist_item")!.execute({ checklist_id: "c1", item_id: "i1" });

      expect(seenUrls.length).toBeGreaterThanOrEqual(9);
      for (const url of seenUrls) {
        expect(new URL(url).hostname).not.toBe("api.niftypm.com");
        expect(new URL(url).hostname).toBe("openapi.niftypm.com");
        expect(url.startsWith("https://openapi.niftypm.com/api/v3/")).toBe(true);
      }
    });
  });
});
