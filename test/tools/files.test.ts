/**
 * Contract tests for Files tools on NiftyPM API v3.
 * 7 tools use NiftyPM API v3 (/api/v3/files); niftypm_copy_file stays on v1.0.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerFilesTools } from "../../src/tools/files.js";
import { NiftyPMV3Error } from "../../src/client.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerFilesTools (v3)", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerFilesTools(server as any, client as any, []);
  });

  it("registers all 8 file tools with original names", () => {
    expect(server.addTool).toHaveBeenCalledTimes(8);
    const names = server.getToolNames();
    expect(names).toContain("niftypm_upload_files");
    expect(names).toContain("niftypm_list_files");
    expect(names).toContain("niftypm_get_file");
    expect(names).toContain("niftypm_delete_file");
    expect(names).toContain("niftypm_update_file");
    expect(names).toContain("niftypm_copy_file");
    expect(names).toContain("niftypm_add_file_labels");
    expect(names).toContain("niftypm_remove_file_labels");
  });

  describe("niftypm_upload_files", () => {
    it("sends one v3Post /files/create-from-content per file and reports per-file outcomes", async () => {
      client.v3Post
        .mockResolvedValueOnce({ id: "file-1", name: "hello.txt" })
        .mockResolvedValueOnce({ id: "file-2", name: "notes.md" });
      const tool = server.getTool("niftypm_upload_files")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          files: [
            {
              filename: "hello.txt",
              content_base64: btoa("hello"),
              mime_type: "text/plain",
            },
            {
              filename: "notes.md",
              content_base64: btoa("# Notes"),
            },
          ],
          project_id: "proj-1",
          task_id: "task-1",
          doc_id: "doc-1",
          message_id: "msg-1",
          folder_id: "folder-1",
        }),
      );

      expect(client.formUpload).not.toHaveBeenCalled();
      expect(client.v3Post).toHaveBeenCalledTimes(2);
      expect(client.v3Post).toHaveBeenNthCalledWith(1, "/files/create-from-content", {
        name: "hello.txt",
        contentBase64: btoa("hello"),
        contentType: "text/plain",
        projectId: "proj-1",
        taskId: "task-1",
        documentId: "doc-1",
        messageId: "msg-1",
        folderId: "folder-1",
      });
      expect(client.v3Post).toHaveBeenNthCalledWith(2, "/files/create-from-content", {
        name: "notes.md",
        contentBase64: btoa("# Notes"),
        projectId: "proj-1",
        taskId: "task-1",
        documentId: "doc-1",
        messageId: "msg-1",
        folderId: "folder-1",
      });

      const report = JSON.parse(raw);
      expect(report).toEqual({
        succeeded: [
          { item: "hello.txt", result: { id: "file-1", name: "hello.txt" } },
          { item: "notes.md", result: { id: "file-2", name: "notes.md" } },
        ],
        failed: [],
        rateLimited: false,
      });
    });

    it("stops on the first 429 rate-limit response and reports remaining files as failed", async () => {
      client.v3Post
        .mockResolvedValueOnce({ id: "file-1", name: "a.txt" })
        .mockRejectedValueOnce(
          new NiftyPMV3Error(
            "NiftyPM API error (429) [rate_limited]: Too Many Requests. Rate limited; retry after 600 seconds.",
            429,
            "rate_limited",
            600,
          ),
        );
      const tool = server.getTool("niftypm_upload_files")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          files: [
            { filename: "a.txt", content_base64: btoa("a") },
            { filename: "b.txt", content_base64: btoa("b") },
            { filename: "c.txt", content_base64: btoa("c") },
          ],
          project_id: "proj-1",
        }),
      );

      expect(client.v3Post).toHaveBeenCalledTimes(2);
      const report = JSON.parse(raw);
      expect(report.rateLimited).toBe(true);
      expect(report.succeeded).toEqual([{ item: "a.txt", result: { id: "file-1", name: "a.txt" } }]);
      expect(report.failed).toHaveLength(2);
      expect(report.failed[0].item).toBe("b.txt");
      expect(report.failed[1].item).toBe("c.txt");
      expect(report.failed[0].error).toContain("600");
    });

    it("rejects unsupported folder_stack naming the parameter before calling API", async () => {
      const tool = server.getTool("niftypm_upload_files")!;
      await expect(
        tool.execute(
          tool.parameters.parse({
            files: [{ filename: "a.txt", content_base64: btoa("a") }],
            project_id: "proj-1",
            folder_stack: ["root", "sub"],
          }),
        ),
      ).rejects.toThrow(/folder_stack/);
      expect(client.v3Post).not.toHaveBeenCalled();
    });

    it("accepts folder_id as the sole target identifier", async () => {
      client.v3Post.mockResolvedValueOnce({ id: "file-9", name: "spec.txt" });
      const tool = server.getTool("niftypm_upload_files")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          files: [{ filename: "spec.txt", content_base64: btoa("spec") }],
          folder_id: "folder-99",
        }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/files/create-from-content", {
        name: "spec.txt",
        contentBase64: btoa("spec"),
        folderId: "folder-99",
      });
      expect(JSON.parse(raw)).toEqual({
        succeeded: [{ item: "spec.txt", result: { id: "file-9", name: "spec.txt" } }],
        failed: [],
        rateLimited: false,
      });
    });

    it("rejects upload params without a target identifier", () => {
      const tool = server.getTool("niftypm_upload_files")!;
      expect(() =>
        tool.parameters.parse({
          files: [
            {
              filename: "hello.txt",
              content_base64: btoa("hello"),
              mime_type: "text/plain",
            },
          ],
        }),
      ).toThrow();
    });
  });

  describe("niftypm_list_files", () => {
    it("calls v3List /files with eq filters, limit and cursor", async () => {
      const page = { data: [{ id: "file-1", name: "report.pdf" }], hasMore: false, nextCursor: null };
      client.v3List.mockResolvedValueOnce(page);
      const tool = server.getTool("niftypm_list_files")!;

      const raw = await tool.execute(
        tool.parameters.parse({
          project_id: "proj-1",
          task_id: "task-1",
          folder_id: "folder-1",
          limit: 200,
          cursor: "c1",
        }),
      );

      expect(client.v3List).toHaveBeenCalledWith("/files", {
        "projectId[eq]": "proj-1",
        "taskId[eq]": "task-1",
        "folderId[eq]": "folder-1",
        limit: 200,
        cursor: "c1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("rejects non-zero offset naming cursor without calling API", async () => {
      const tool = server.getTool("niftypm_list_files")!;
      await expect(
        tool.execute(tool.parameters.parse({ project_id: "proj-1", offset: 25 })),
      ).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("rejects limit outside 1..200 without calling API", async () => {
      const tool = server.getTool("niftypm_list_files")!;
      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_file", () => {
    it("calls v3Get /files/:id", async () => {
      const tool = server.getTool("niftypm_get_file")!;
      await tool.execute(tool.parameters.parse({ file_id: "file-123" }));

      expect(client.v3Get).toHaveBeenCalledWith("/files/file-123");
      expect(client.get).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_delete_file", () => {
    it("calls v3Delete /files/:id", async () => {
      const tool = server.getTool("niftypm_delete_file")!;
      await tool.execute(tool.parameters.parse({ file_id: "file-123" }));

      expect(client.v3Delete).toHaveBeenCalledWith("/files/file-123");
      expect(client.delete).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_update_file", () => {
    it("calls v3Patch /files/:id with only supplied fields and expectedUpdatedAt", async () => {
      const tool = server.getTool("niftypm_update_file")!;
      await tool.execute(
        tool.parameters.parse({
          file_id: "file-123",
          name: "renamed.pdf",
          folder_id: "folder-456",
          expected_updated_at: "2026-05-31T12:00:00.000Z",
        }),
      );

      expect(client.v3Patch).toHaveBeenCalledWith("/files/file-123", {
        name: "renamed.pdf",
        folderId: "folder-456",
        expectedUpdatedAt: "2026-05-31T12:00:00.000Z",
      });
      expect(client.put).not.toHaveBeenCalled();
    });

    it("propagates 409 stale_write error from v3Patch", async () => {
      client.v3Patch.mockRejectedValueOnce(
        new NiftyPMV3Error(
          "NiftyPM API error (409) [stale_write]: Conflict. Read the record again and repeat the change.",
          409,
          "stale_write",
        ),
      );
      const tool = server.getTool("niftypm_update_file")!;

      await expect(
        tool.execute(
          tool.parameters.parse({
            file_id: "file-123",
            name: "renamed.pdf",
            expected_updated_at: "2026-05-31T12:00:00.000Z",
          }),
        ),
      ).rejects.toThrow(/stale_write.*Read the record again/i);
    });

    it.each(["folder_stack", "annotations_task_id"] as const)(
      "rejects unsupported legacy parameter %s before calling API",
      async (key) => {
        const tool = server.getTool("niftypm_update_file")!;
        const input =
          key === "folder_stack"
            ? { file_id: "file-123", folder_stack: ["root"] }
            : { file_id: "file-123", annotations_task_id: "task-1" };

        await expect(tool.execute(tool.parameters.parse(input))).rejects.toThrow(
          new RegExp(key),
        );
        expect(client.v3Patch).not.toHaveBeenCalled();
      },
    );
  });

  describe("niftypm_copy_file (legacy v1.0)", () => {
    it("stays on POST /api/v1.0/files/:id/copy", async () => {
      const tool = server.getTool("niftypm_copy_file")!;
      await tool.execute(
        tool.parameters.parse({
          file_id: "file-123",
          destination_project_id: "proj-456",
        }),
      );

      expect(client.post).toHaveBeenCalledWith("/api/v1.0/files/file-123/copy", {
        destination_project_id: "proj-456",
      });
    });
  });

  describe("niftypm_add_file_labels", () => {
    it("calls v3Post /files/:id/labels with { ids }", async () => {
      const tool = server.getTool("niftypm_add_file_labels")!;
      await tool.execute(
        tool.parameters.parse({ file_id: "file-123", labels: ["label-1", "label-2"] }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/files/file-123/labels", {
        ids: ["label-1", "label-2"],
      });
      expect(client.put).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_remove_file_labels", () => {
    it("calls v3Post /files/:id/labels/remove with { ids }", async () => {
      const tool = server.getTool("niftypm_remove_file_labels")!;
      await tool.execute(
        tool.parameters.parse({ file_id: "file-123", labels: ["label-1"] }),
      );

      expect(client.v3Post).toHaveBeenCalledWith("/files/file-123/labels/remove", {
        ids: ["label-1"],
      });
      expect(client.delete).not.toHaveBeenCalled();
    });
  });
});
