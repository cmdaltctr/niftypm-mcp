/**
 * Contract tests for Documents tools on NiftyPM API v3.
 * 8 tools use NiftyPM API v3 (2 already on v3 + 6 migrated); 6 stay on v1.0.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerDocumentsTools } from "../../src/tools/documents.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerDocumentsTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerDocumentsTools(server as any, client as any, []);
  });

  it("registers all 14 document tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(14);
    const names = server.getToolNames();
    expect(names).toContain("niftypm_list_documents");
    expect(names).toContain("niftypm_get_document");
    expect(names).toContain("niftypm_get_document_content");
    expect(names).toContain("niftypm_create_document");
    expect(names).toContain("niftypm_update_document");
    expect(names).toContain("niftypm_delete_document");
    expect(names).toContain("niftypm_move_document");
    expect(names).toContain("niftypm_create_personal_document");
    expect(names).toContain("niftypm_get_personal_documents");
    expect(names).toContain("niftypm_add_document_members");
    expect(names).toContain("niftypm_remove_document_members");
    expect(names).toContain("niftypm_change_document");
    expect(names).toContain("niftypm_add_document_labels");
    expect(names).toContain("niftypm_remove_document_labels");
  });

  // ── v3 list & read ─────────────────────────────────────────────────

  describe("niftypm_list_documents", () => {
    it("calls v3List /documents with camelCase filters, archived[eq], limit and cursor", async () => {
      const page = { data: [{ id: "doc1", name: "Spec" }], hasMore: true, nextCursor: "c2" };
      client.v3List.mockResolvedValueOnce(page);
      const tool = server.getTool("niftypm_list_documents")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          project_id: "proj-1",
          archived: false,
          limit: 200,
          cursor: "c1",
        }),
      );

      expect(client.v3List).toHaveBeenCalledWith("/documents", {
        projectId: "proj-1",
        "archived[eq]": false,
        limit: 200,
        cursor: "c1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("allows offset: 0 and omits it from v3 query", async () => {
      const tool = server.getTool("niftypm_list_documents")!;
      await tool.execute(tool.parameters.parse({ project_id: "proj-1", offset: 0 }));

      expect(client.v3List).toHaveBeenCalledWith("/documents", { projectId: "proj-1" });
    });

    it("rejects non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_documents")!;
      await expect(
        tool.execute(tool.parameters.parse({ project_id: "proj-1", offset: 50 })),
      ).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("rejects limit outside 1..200 without calling API", async () => {
      const tool = server.getTool("niftypm_list_documents")!;
      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_document", () => {
    it("calls v3Get /documents/:id without expand when omitted", async () => {
      const tool = server.getTool("niftypm_get_document")!;
      await tool.execute(tool.parameters.parse({ document_id: "doc123" }));

      expect(client.v3Get).toHaveBeenCalledWith("/documents/doc123", undefined);
    });

    it("forwards comma-joined expand on v3Get /documents/:id", async () => {
      const tool = server.getTool("niftypm_get_document")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc123", expand: ["project", "labels"] }),
      );

      expect(client.v3Get).toHaveBeenCalledWith("/documents/doc123", { expand: "project,labels" });
    });
  });

  describe("niftypm_get_document_content", () => {
    it("calls v3Get /documents/:id/content", async () => {
      const tool = server.getTool("niftypm_get_document_content")!;
      await tool.execute(tool.parameters.parse({ document_id: "doc123" }));

      expect(client.v3Get).toHaveBeenCalledWith("/documents/doc123/content");
    });
  });

  // ── v3 create, update, delete, labels ──────────────────────────────

  describe("niftypm_create_document", () => {
    it("calls v3Post /documents with Markdown content and camelCase fields", async () => {
      const tool = server.getTool("niftypm_create_document")!;
      await tool.execute(
        tool.parameters.parse({
          name: "Architecture Notes",
          project_id: "proj-1",
          content: "# Overview\n\nDetails here.",
          description: "Short summary",
          parent_document_id: "parent-1",
          folder_id: "folder-1",
          access_type: "limited",
          locked: true,
          archived: false,
        }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/documents", {
        name: "Architecture Notes",
        projectId: "proj-1",
        content: "# Overview\n\nDetails here.",
        description: "Short summary",
        parentDocumentId: "parent-1",
        folderId: "folder-1",
        accessType: "limited",
        locked: true,
        archived: false,
      });
      expect(client.post).not.toHaveBeenCalled();
    });

    it("omits optional content when not supplied", async () => {
      const tool = server.getTool("niftypm_create_document")!;
      await tool.execute(tool.parameters.parse({ name: "Empty Doc", project_id: "proj-1" }));

      expect(client.v3Post).toHaveBeenCalledWith("/documents", {
        name: "Empty Doc",
        projectId: "proj-1",
      });
    });

    it("rejects legacy object content at schema validation", () => {
      const tool = server.getTool("niftypm_create_document")!;
      const result = tool.parameters.safeParse({
        name: "My Doc",
        project_id: "proj-1",
        content: { text: "Legacy object" },
      });
      expect(result.success).toBe(false);
    });
  });

  describe("niftypm_update_document", () => {
    it("maps legacy title to name on PATCH /documents/:id", async () => {
      const tool = server.getTool("niftypm_update_document")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc-1", title: "Updated Title" }),
      );

      expect(client.v3Patch).toHaveBeenCalledWith("/documents/doc-1", { name: "Updated Title" });
      expect(client.v3Post).not.toHaveBeenCalled();
      expect(client.put).not.toHaveBeenCalled();
    });

    it("sends PATCH /documents/:id with metadata fields and expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_document")!;
      await tool.execute(
        tool.parameters.parse({
          document_id: "doc-1",
          name: "Renamed Doc",
          description: "Concise summary",
          locked: true,
          archived: false,
          expected_updated_at: "2026-05-31T12:00:00.000Z",
        }),
      );

      expect(client.v3Patch).toHaveBeenCalledWith("/documents/doc-1", {
        name: "Renamed Doc",
        description: "Concise summary",
        locked: true,
        archived: false,
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("propagates 409 stale_write error from PATCH /documents/:id", async () => {
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (409) [stale_write]: Conflict. Read the record again and repeat the change.",
          409,
          "stale_write",
        ),
      );
      const tool = server.getTool("niftypm_update_document")!;

      await expect(
        tool.execute(
          tool.parameters.parse({
            document_id: "doc-1",
            name: "Renamed",
            expected_updated_at: "2026-05-31T12:00:00.000Z",
          }),
        ),
      ).rejects.toThrow(/stale_write.*Read the record again/i);
    });

    it("calls POST /documents/:id/append when only Markdown content is supplied", async () => {
      client.v3Post.mockResolvedValueOnce({ blocksAppended: 2 });
      const tool = server.getTool("niftypm_update_document")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          document_id: "doc-1",
          content: "## Appendix\n\nExtra notes.",
        }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/documents/doc-1/append", {
        content: "## Appendix\n\nExtra notes.",
      });
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual({ blocksAppended: 2 });
    });

    it("calls POST /documents/:id/edit-text when find and replace are supplied", async () => {
      client.v3Post.mockResolvedValueOnce({ replacements: 1 });
      const tool = server.getTool("niftypm_update_document")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          document_id: "doc-1",
          find: "old text",
          replace: "new text",
          occurrence: 2,
          anchor_before: "prefix ",
          anchor_after: " suffix",
          replace_all: false,
        }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/documents/doc-1/edit-text", {
        find: "old text",
        replace: "new text",
        occurrence: 2,
        anchorBefore: "prefix ",
        anchorAfter: " suffix",
        replaceAll: false,
      });
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual({ replacements: 1 });
    });

    it("runs PATCH metadata then POST append and reports both steps when both are supplied", async () => {
      client.v3Patch.mockResolvedValueOnce({ id: "doc-1", name: "New Title" });
      client.v3Post.mockResolvedValueOnce({ blocksAppended: 1 });
      const tool = server.getTool("niftypm_update_document")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          document_id: "doc-1",
          title: "New Title",
          content: "Appended paragraph.",
        }),
      );

      expect(client.v3Patch).toHaveBeenCalledWith("/documents/doc-1", { name: "New Title" });
      expect(client.v3Post).toHaveBeenCalledWith("/documents/doc-1/append", {
        content: "Appended paragraph.",
      });
      expect(JSON.parse(raw)).toEqual({
        succeeded: [
          { item: "metadata", result: { id: "doc-1", name: "New Title" } },
          { item: "append", result: { blocksAppended: 1 } },
        ],
        failed: [],
        rateLimited: false,
      });
    });

    it("rethrows 409 stale_write from metadata PATCH before running any body op", async () => {
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (409) [stale_write]: Conflict. Read the record again and repeat the change.",
          409,
          "stale_write",
        ),
      );
      const tool = server.getTool("niftypm_update_document")!;

      await expect(
        tool.execute(
          tool.parameters.parse({
            document_id: "doc-1",
            name: "New Title",
            expected_updated_at: "2026-05-31T12:00:00.000Z",
            content: "Appended paragraph.",
          }),
        ),
      ).rejects.toThrow(/stale_write.*Read the record again/i);

      expect(client.v3Patch).toHaveBeenCalledTimes(1);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("rethrows 429 rate_limited from metadata PATCH before running any body op", async () => {
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (429) [rate_limited]: Too Many Requests. Rate limited; retry after 600 seconds.",
          429,
          "rate_limited",
          600,
        ),
      );
      const tool = server.getTool("niftypm_update_document")!;

      await expect(
        tool.execute(
          tool.parameters.parse({
            document_id: "doc-1",
            name: "New Title",
            content: "Appended paragraph.",
          }),
        ),
      ).rejects.toThrow(/rate_limited.*600/i);

      expect(client.v3Patch).toHaveBeenCalledTimes(1);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("stops multi-call body ops at the first 429 rate-limit error after metadata succeeds", async () => {
      client.v3Patch.mockResolvedValueOnce({ id: "doc-1", name: "New Title" });
      client.v3Post.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (429) [rate_limited]: Too Many Requests. Rate limited; retry after 600 seconds.",
          429,
          "rate_limited",
          600,
        ),
      );
      const tool = server.getTool("niftypm_update_document")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          document_id: "doc-1",
          name: "New Title",
          find: "old",
          replace: "new",
          content: "Appended paragraph.",
        }),
      );

      expect(client.v3Patch).toHaveBeenCalledTimes(1);
      expect(client.v3Post).toHaveBeenCalledTimes(1);
      const report = JSON.parse(raw);
      expect(report.rateLimited).toBe(true);
      expect(report.succeeded).toEqual([
        { item: "metadata", result: { id: "doc-1", name: "New Title" } },
      ]);
      expect(report.failed).toHaveLength(2);
      expect(report.failed[0].item).toBe("edit-text");
      expect(report.failed[1].item).toBe("append");
      expect(report.failed[0].error).toContain("600");
    });

    it("rejects expected_updated_at on body-only append before calling API", async () => {
      const tool = server.getTool("niftypm_update_document")!;
      await expect(
        tool.execute(
          tool.parameters.parse({
            document_id: "doc-1",
            content: "Appended paragraph.",
            expected_updated_at: "2026-05-31T12:00:00.000Z",
          }),
        ),
      ).rejects.toThrow(/expected_updated_at/i);
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("rejects expected_updated_at on body-only edit-text before calling API", async () => {
      const tool = server.getTool("niftypm_update_document")!;
      await expect(
        tool.execute(
          tool.parameters.parse({
            document_id: "doc-1",
            find: "old",
            replace: "new",
            expected_updated_at: "2026-05-31T12:00:00.000Z",
          }),
        ),
      ).rejects.toThrow(/expected_updated_at/i);
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("rejects find without replace before calling API", async () => {
      const tool = server.getTool("niftypm_update_document")!;
      await expect(
        tool.execute(tool.parameters.parse({ document_id: "doc-1", find: "hello" })),
      ).rejects.toThrow(/find.*replace/i);
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("rejects update with no fields before calling API", async () => {
      const tool = server.getTool("niftypm_update_document")!;
      await expect(
        tool.execute(tool.parameters.parse({ document_id: "doc-1" })),
      ).rejects.toThrow(/metadata|content|find/i);
      expect(client.v3Patch).not.toHaveBeenCalled();
      expect(client.v3Post).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_delete_document", () => {
    it("calls v3Delete /documents/:id", async () => {
      const tool = server.getTool("niftypm_delete_document")!;
      await tool.execute(tool.parameters.parse({ document_id: "doc-1" }));

      expect(client.v3Delete).toHaveBeenCalledWith("/documents/doc-1");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_add_document_labels", () => {
    it("calls v3Post /documents/:id/labels with { ids }", async () => {
      const tool = server.getTool("niftypm_add_document_labels")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc-1", label_ids: ["lb-1", "lb-2"] }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/documents/doc-1/labels", {
        ids: ["lb-1", "lb-2"],
      });
      expect(client.put).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_remove_document_labels", () => {
    it("calls v3Post /documents/:id/labels/remove with { ids }", async () => {
      const tool = server.getTool("niftypm_remove_document_labels")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc-1", label_ids: ["lb-1"] }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/documents/doc-1/labels/remove", {
        ids: ["lb-1"],
      });
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  // ── 6 tools that stay on legacy v1.0 ───────────────────────────────

  describe("legacy v1.0 document tools (no v3 counterpart)", () => {
    it("niftypm_move_document stays on PUT /api/v1.0/docs/:id/move_to_project", async () => {
      const tool = server.getTool("niftypm_move_document")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc-1", destination_project_id: "proj-2" }),
      );

      expect(client.put).toHaveBeenCalledWith("/api/v1.0/docs/doc-1/move_to_project", {
        destination_project_id: "proj-2",
      });
    });

    it("niftypm_create_personal_document stays on POST /api/v1.0/docs/personal", async () => {
      const tool = server.getTool("niftypm_create_personal_document")!;
      await tool.execute(
        tool.parameters.parse({ title: "My Note", content: { blocks: [] } }),
      );

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/docs/personal", {
        title: "My Note",
        content: { blocks: [] },
      });
    });

    it("niftypm_get_personal_documents stays on GET /api/v1.0/docs/personal", async () => {
      const tool = server.getTool("niftypm_get_personal_documents")!;
      await tool.execute(tool.parameters.parse({ page: 1, per_page: 20 }));

      expect(client.get).toHaveBeenCalledWith("/api/v1.0/docs/personal", {
        page: 1,
        per_page: 20,
      });
    });

    it("niftypm_add_document_members stays on PUT /api/v1.0/docs/:id/members", async () => {
      const tool = server.getTool("niftypm_add_document_members")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc-1", member_ids: ["mem-1"] }),
      );

      expect(client.put).toHaveBeenCalledWith("/api/v1.0/docs/doc-1/members", {
        member_ids: ["mem-1"],
      });
    });

    it("niftypm_remove_document_members stays on DELETE /api/v1.0/docs/:id/members", async () => {
      const tool = server.getTool("niftypm_remove_document_members")!;
      await tool.execute(
        tool.parameters.parse({ document_id: "doc-1", member_ids: ["mem-1"] }),
      );

      expect(client.delete).toHaveBeenCalledWith("/api/v1.0/docs/doc-1/members", {
        body: { member_ids: ["mem-1"] },
      });
    });

    it("niftypm_change_document stays on POST /api/v1.0/docs/:id/change", async () => {
      const tool = server.getTool("niftypm_change_document")!;
      await tool.execute(
        tool.parameters.parse({
          document_id: "doc-1",
          content: "v2 text",
          message: "Initial revision",
        }),
      );

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/docs/doc-1/change", {
        content: "v2 text",
        message: "Initial revision",
      });
    });
  });
});
