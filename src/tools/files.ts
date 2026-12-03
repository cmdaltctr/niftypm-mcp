/**
 * NiftyPM Files Tools
 * MCP tools for managing files in NiftyPM.
 * 7 tools use NiftyPM API v3 (/api/v3/files); niftypm_copy_file stays on legacy v1.0.
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import {
  assertNoOffset,
  assertSupportedInputs,
  assertValidV3Limit,
  LEGACY_V1_NOTICE,
  runMultiCall,
} from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

/**
 * Legacy file inputs with no v3 counterpart in OpenAPI 0.185.0:
 * - niftypm_upload_files: `folder_stack` (v3 derives folder path from `folderId`)
 * - niftypm_update_file: `folder_stack`, `annotations_task_id`
 */
const UNSUPPORTED_UPLOAD_FILE_INPUTS = ["folder_stack"] as const;
const UNSUPPORTED_UPDATE_FILE_INPUTS = ["folder_stack", "annotations_task_id"] as const;

function buildCreateFileFromContentBody(
  file: { filename: string; content_base64: string; mime_type?: string },
  params: Record<string, any>,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    name: file.filename,
    contentBase64: file.content_base64,
  };
  if (file.mime_type !== undefined) body.contentType = file.mime_type;
  if (params.project_id !== undefined) body.projectId = params.project_id;
  if (params.task_id !== undefined) body.taskId = params.task_id;
  const documentId = params.document_id ?? params.doc_id;
  if (documentId !== undefined) body.documentId = documentId;
  if (params.message_id !== undefined) body.messageId = params.message_id;
  if (params.folder_id !== undefined) body.folderId = params.folder_id;
  return body;
}

function mapListFilesQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query["projectId[eq]"] = params.project_id;
  if (params.task_id !== undefined) query["taskId[eq]"] = params.task_id;
  if (params.folder_id !== undefined) query["folderId[eq]"] = params.folder_id;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapUpdateFileBody(params: Record<string, any>): Record<string, unknown> {
  assertSupportedInputs(params, UNSUPPORTED_UPDATE_FILE_INPUTS, "niftypm_update_file");

  const body: Record<string, unknown> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.folder_id !== undefined) body.folderId = params.folder_id;
  if (params.expected_updated_at !== undefined) body.expectedUpdatedAt = params.expected_updated_at;
  return body;
}

export function registerFilesTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // Upload files (one v3 POST /files/create-from-content per file)
  if (!disabledTools.includes("niftypm_upload_files")) {
  server.addTool({
    name: "niftypm_upload_files",
    description: "Upload one or more files (one v3 request per file, reporting each outcome)",
    parameters: z.object({
      files: z.array(z.object({
        filename: z.string().min(1).describe("File name with extension to upload"),
        content_base64: z.string().min(1).describe("Base64-encoded file content"),
        mime_type: z.string().optional().describe("File MIME type (omit to infer from extension)"),
      })).min(1).describe("Files to upload"),
      project_id: idSchema.optional().describe("Project ID"),
      task_id: idSchema.optional().describe("Task ID"),
      doc_id: idSchema.optional().describe("Document ID"),
      document_id: idSchema.optional().describe("Document ID (alias for doc_id)"),
      message_id: idSchema.optional().describe("Message ID"),
      folder_id: idSchema.optional().describe("Folder ID"),
      folder_stack: z.array(z.string()).optional().describe("Deprecated on v3 (rejected; use folder_id)"),
    }).refine(
      (params) =>
        params.project_id ||
        params.task_id ||
        params.doc_id ||
        params.document_id ||
        params.message_id ||
        params.folder_id,
      "At least one target identifier is required: project_id, task_id, doc_id, document_id, message_id, or folder_id",
    ),
    execute: async ({ files, ...params }: any) => {
      assertSupportedInputs(params, UNSUPPORTED_UPLOAD_FILE_INPUTS, "niftypm_upload_files");
      const rawReport = await runMultiCall(
        files.map((file: any, index: number) => ({ index, file })),
        ({ file }: { index: number; file: any }) =>
          client.v3Post("/files/create-from-content", buildCreateFileFromContentBody(file, params)),
      );
      const report = {
        succeeded: rawReport.succeeded.map(({ item, result }) => ({
          item: item.file.filename,
          result,
        })),
        failed: rawReport.failed.map(({ item, error }) => ({
          item: item.file.filename,
          error,
        })),
        rateLimited: rawReport.rateLimited,
      };
      return JSON.stringify(report, null, 2);
    },
  });
  }

  // List files
  if (!disabledTools.includes("niftypm_list_files")) {
  server.addTool({
    name: "niftypm_list_files",
    description: "List files in a project, task, or folder",
    parameters: z.object({
      project_id: idSchema.optional().describe("Filter by project ID"),
      task_id: idSchema.optional().describe("Filter by task ID"),
      folder_id: idSchema.optional().describe("Filter by folder ID"),
      limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
      cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
      offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
    }),
    execute: async (params: any) => {
      const query = mapListFilesQuery(params);
      const files = await client.v3List("/files", query);
      return JSON.stringify(files, null, 2);
    },
  });
  }

  // Get file by ID
  if (!disabledTools.includes("niftypm_get_file")) {
  server.addTool({
    name: "niftypm_get_file",
    description: "Get a specific file by ID",
    parameters: z.object({
      file_id: idSchema.describe("File ID"),
    }),
    execute: async ({ file_id }: any) => {
      const file = await client.v3Get(`/files/${file_id}`);
      return JSON.stringify(file, null, 2);
    },
  });
  }

  // Delete file
  if (!disabledTools.includes("niftypm_delete_file")) {
  server.addTool({
    name: "niftypm_delete_file",
    description: "Delete a file",
    parameters: z.object({
      file_id: idSchema.describe("File ID"),
    }),
    execute: async ({ file_id }: any) => {
      const result = await client.v3Delete(`/files/${file_id}`);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Update file
  if (!disabledTools.includes("niftypm_update_file")) {
  server.addTool({
    name: "niftypm_update_file",
    description: "Update file metadata",
    parameters: z.object({
      file_id: idSchema.describe("File ID"),
      name: z.string().min(1).optional().describe("File name with extension"),
      folder_id: idSchema.nullable().optional().describe("Folder ID (null to move to root)"),
      expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
      folder_stack: z.array(z.string()).optional().describe("Deprecated on v3 (rejected; use folder_id)"),
      annotations_task_id: idSchema.optional().describe("Deprecated on v3 (rejected; no v3 counterpart)"),
    }),
    execute: async ({ file_id, ...params }: any) => {
      const body = mapUpdateFileBody(params);
      const result = await client.v3Patch(`/files/${file_id}`, body);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Copy file (no v3 counterpart; stays on v1.0)
  if (!disabledTools.includes("niftypm_copy_file")) {
  server.addTool({
    name: "niftypm_copy_file",
    description: `Copy a file to another location. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      file_id: idSchema.describe("File ID"),
      destination_project_id: idSchema.describe("Destination project ID"),
    }),
    execute: async ({ file_id, ...params }: any) => {
      const result = await client.post(`/api/v1.0/files/${file_id}/copy`, params);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Add file labels
  if (!disabledTools.includes("niftypm_add_file_labels")) {
  server.addTool({
    name: "niftypm_add_file_labels",
    description: "Add labels to a file",
    parameters: z.object({
      file_id: idSchema.describe("File ID"),
      labels: z.array(z.string()).min(1).describe("Array of label IDs to add"),
    }),
    execute: async ({ file_id, labels }: any) => {
      const result = await client.v3Post(`/files/${file_id}/labels`, { ids: labels });
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Remove file labels
  if (!disabledTools.includes("niftypm_remove_file_labels")) {
  server.addTool({
    name: "niftypm_remove_file_labels",
    description: "Remove labels from a file",
    parameters: z.object({
      file_id: idSchema.describe("File ID"),
      labels: z.array(z.string()).min(1).describe("Array of label IDs to remove"),
    }),
    execute: async ({ file_id, labels }: any) => {
      const result = await client.v3Post(`/files/${file_id}/labels/remove`, { ids: labels });
      return JSON.stringify(result, null, 2);
    },
  });
  }
}
