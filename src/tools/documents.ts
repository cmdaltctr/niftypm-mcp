/**
 * NiftyPM Documents Tools
 * MCP tools for managing documents in NiftyPM.
 * 8 tools use NiftyPM API v3 (/api/v3/documents); 6 stay on legacy v1.0.
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import { assertNoOffset, assertValidV3Limit, LEGACY_V1_NOTICE, runMultiCall } from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);
const v3DocIdSchema = z.string().regex(/^[0-9A-Za-z_!]+$/);

function mapListDocumentsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query.projectId = params.project_id;
  if (params.archived !== undefined) query["archived[eq]"] = params.archived;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapCreateDocumentBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {
    name: params.name,
    projectId: params.project_id,
  };
  if (params.content !== undefined) body.content = params.content;
  if (params.description !== undefined) body.description = params.description;
  if (params.parent_document_id !== undefined) body.parentDocumentId = params.parent_document_id;
  if (params.folder_id !== undefined) body.folderId = params.folder_id;
  if (params.access_type !== undefined) body.accessType = params.access_type;
  if (params.locked !== undefined) body.locked = params.locked;
  if (params.archived !== undefined) body.archived = params.archived;
  return body;
}

interface UpdateDocumentPlan {
  metadata?: Record<string, unknown>;
  bodyOps: Array<{ step: string; run: () => Promise<unknown> }>;
}

function buildUpdateDocumentPlan(
  client: NiftyPMClient,
  documentId: string,
  params: Record<string, any>,
): UpdateDocumentPlan {
  const hasFind = params.find !== undefined;
  const hasReplace = params.replace !== undefined;
  const hasEditOptions =
    params.occurrence !== undefined ||
    params.anchor_before !== undefined ||
    params.anchor_after !== undefined ||
    params.replace_all !== undefined;

  if (hasFind !== hasReplace) {
    throw new Error(
      "niftypm_update_document: 'find' and 'replace' must both be provided for an edit-text operation.",
    );
  }
  if (!hasFind && hasEditOptions) {
    throw new Error(
      "niftypm_update_document: 'occurrence', 'anchor_before', 'anchor_after', and 'replace_all' require both 'find' and 'replace'.",
    );
  }

  const meta: Record<string, unknown> = {};
  const resolvedName = params.name ?? params.title;
  if (resolvedName !== undefined) meta.name = resolvedName;
  if (params.description !== undefined) meta.description = params.description;
  if (params.locked !== undefined) meta.locked = params.locked;
  if (params.archived !== undefined) meta.archived = params.archived;
  const hasMetadata = Object.keys(meta).length > 0;

  if (!hasMetadata && params.expected_updated_at !== undefined) {
    throw new Error(
      "niftypm_update_document: 'expected_updated_at' requires at least one metadata field (name/title, description, locked, archived); v3 /append and /edit-text do not support optimistic concurrency checks.",
    );
  }
  if (hasMetadata && params.expected_updated_at !== undefined) {
    meta.expectedUpdatedAt = params.expected_updated_at;
  }

  const bodyOps: Array<{ step: string; run: () => Promise<unknown> }> = [];

  if (hasFind && hasReplace) {
    const editBody: Record<string, unknown> = {
      find: params.find,
      replace: params.replace,
    };
    if (params.occurrence !== undefined) editBody.occurrence = params.occurrence;
    if (params.anchor_before !== undefined) editBody.anchorBefore = params.anchor_before;
    if (params.anchor_after !== undefined) editBody.anchorAfter = params.anchor_after;
    if (params.replace_all !== undefined) editBody.replaceAll = params.replace_all;

    bodyOps.push({
      step: "edit-text",
      run: () => client.v3Post(`/documents/${documentId}/edit-text`, editBody),
    });
  }

  if (params.content !== undefined) {
    bodyOps.push({
      step: "append",
      run: () => client.v3Post(`/documents/${documentId}/append`, { content: params.content }),
    });
  }

  if (!hasMetadata && bodyOps.length === 0) {
    throw new Error(
      "niftypm_update_document: provide at least one metadata field (name/title, description, locked, archived), content to append, or find and replace to edit.",
    );
  }

  return {
    metadata: hasMetadata ? meta : undefined,
    bodyOps,
  };
}

export function registerDocumentsTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List documents
  if (!disabledTools.includes("niftypm_list_documents")) {
  server.addTool({
    name: "niftypm_list_documents",
    description: "List documents in a project",
    parameters: z.object({
      project_id: idSchema.optional().describe("Filter by project ID"),
      archived: z.boolean().optional().describe("Filter by archived status"),
      limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
      cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
      offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
    }),
    execute: async (params: any) => {
      const query = mapListDocumentsQuery(params);
      const documents = await client.v3List("/documents", query);
      return JSON.stringify(documents, null, 2);
    },
  });
  }

  // Get document by ID
  if (!disabledTools.includes("niftypm_get_document")) {
  server.addTool({
    name: "niftypm_get_document",
    description: "Get document metadata through the v3 API. Use niftypm_get_document_content for its Markdown body.",
    parameters: z.object({
      document_id: v3DocIdSchema.describe("Document ID"),
      expand: z.array(z.enum([
        "project", "author", "parentDocument", "deletedBy", "createdByActor", "updatedByActor", "labels",
      ])).optional().describe("Relations to include in document metadata"),
    }),
    execute: async ({ document_id, expand }: any) => {
      const document = await client.v3Get(`/documents/${document_id}`,
        expand?.length ? { expand: expand.join(",") } : undefined);
      return JSON.stringify(document, null, 2);
    },
  });
  }

  // Read the native document body separately from metadata.
  if (!disabledTools.includes("niftypm_get_document_content")) {
  server.addTool({
    name: "niftypm_get_document_content",
    description: "Read a native document as Markdown, including truncation and formatting-loss flags",
    parameters: z.object({
      document_id: v3DocIdSchema.describe("Document ID"),
    }),
    execute: async ({ document_id }: any) => {
      const content = await client.v3Get(`/documents/${document_id}/content`);
      return JSON.stringify(content, null, 2);
    },
  });
  }

  // Create document
  if (!disabledTools.includes("niftypm_create_document")) {
  server.addTool({
    name: "niftypm_create_document",
    description: "Create a new document",
    parameters: z.object({
      name: z.string().min(1).describe("Document name"),
      content: z.string().optional().describe("Initial document content as Markdown"),
      project_id: idSchema.describe("Project ID"),
      description: z.string().optional().describe("Short 1-3 sentence document summary"),
      parent_document_id: idSchema.optional().describe("Parent document ID"),
      folder_id: idSchema.optional().describe("Folder ID"),
      access_type: z.enum(["public", "limited"]).optional().describe("Document visibility ('public' or 'limited')"),
      locked: z.boolean().optional().describe("Whether the document is locked against edits"),
      archived: z.boolean().optional().describe("Whether the document is archived"),
    }),
    execute: async (params: any) => {
      const body = mapCreateDocumentBody(params);
      const document = await client.v3Post("/documents", body);
      return JSON.stringify(document, null, 2);
    },
  });
  }

  // Update document (metadata PATCH and/or body append or edit-text)
  if (!disabledTools.includes("niftypm_update_document")) {
  server.addTool({
    name: "niftypm_update_document",
    description: "Update document metadata (PATCH) and/or body via Markdown append or exact find/replace edit",
    parameters: z.object({
      document_id: idSchema.describe("Document ID"),
      title: z.string().optional().describe("Document display name (alias for name)"),
      name: z.string().optional().describe("Document display name"),
      description: z.string().nullable().optional().describe("Short document summary (null to clear)"),
      locked: z.boolean().optional().describe("Whether the document is locked against edits"),
      archived: z.boolean().optional().describe("Whether the document is archived"),
      expected_updated_at: z.string().optional().describe("Optional updatedAt timestamp for optimistic concurrency check"),
      content: z.string().optional().describe("Markdown content to append to the end of the document"),
      find: z.string().min(1).optional().describe("Exact text to locate in the document body (requires replace)"),
      replace: z.string().optional().describe("Plain-text replacement for the matched find text"),
      occurrence: z.number().int().positive().optional().describe("1-based occurrence index when find matches multiple times"),
      anchor_before: z.string().optional().describe("Exact text immediately preceding the match"),
      anchor_after: z.string().optional().describe("Exact text immediately following the match"),
      replace_all: z.boolean().optional().describe("Replace every occurrence of find"),
    }),
    execute: async ({ document_id, ...params }: any) => {
      const { metadata, bodyOps } = buildUpdateDocumentPlan(client, document_id, params);

      if (metadata && bodyOps.length === 0) {
        const result = await client.v3Patch(`/documents/${document_id}`, metadata);
        return JSON.stringify(result, null, 2);
      }

      if (!metadata && bodyOps.length === 1) {
        const result = await bodyOps[0].run();
        return JSON.stringify(result, null, 2);
      }

      const succeeded: Array<{ item: string; result: unknown }> = [];
      if (metadata) {
        // Execute metadata PATCH before body ops so 409 stale_write or 429 aborts without mutating body content.
        const metaResult = await client.v3Patch(`/documents/${document_id}`, metadata);
        succeeded.push({ item: "metadata", result: metaResult });
      }

      const report = await runMultiCall(bodyOps, (op) => op.run());
      return JSON.stringify(
        {
          succeeded: [
            ...succeeded,
            ...report.succeeded.map(({ item, result }) => ({ item: item.step, result })),
          ],
          failed: report.failed.map(({ item, error }) => ({ item: item.step, error })),
          rateLimited: report.rateLimited,
        },
        null,
        2,
      );
    },
  });
  }

  // Delete document
  if (!disabledTools.includes("niftypm_delete_document")) {
  server.addTool({
    name: "niftypm_delete_document",
    description: "Delete a document",
    parameters: z.object({
      document_id: idSchema.describe("Document ID"),
    }),
    execute: async ({ document_id }: any) => {
      const result = await client.v3Delete(`/documents/${document_id}`);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Move document
  if (!disabledTools.includes("niftypm_move_document")) {
  server.addTool({
    name: "niftypm_move_document",
    description: `Move a document to another project. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      document_id: z.string().regex(/^[a-zA-Z0-9_!-]+$/).describe("Document ID"),
      destination_project_id: z.string().regex(/^[a-zA-Z0-9_!-]+$/).describe("Destination project ID"),
    }),
    execute: async ({ document_id, ...params }: any) => {
      const result = await client.put(`/api/v1.0/docs/${document_id}/move_to_project`, params);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // ── Personal documents ──────────────────────────────────────────────

  // Create personal document
  if (!disabledTools.includes("niftypm_create_personal_document")) {
  server.addTool({
    name: "niftypm_create_personal_document",
    description: `Create a new personal document (not tied to a project). ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      title: z.string().describe("Document title"),
      content: z.record(z.string(), z.unknown()).optional().describe("Document content as a JSON object"),
    }),
    execute: async (params: any) => {
      const document = await client.post("/api/v1.0/docs/personal", params);
      return JSON.stringify(document, null, 2);
    },
  });
  }

  // Get personal documents
  if (!disabledTools.includes("niftypm_get_personal_documents")) {
  server.addTool({
    name: "niftypm_get_personal_documents",
    description: `List personal documents for the current user. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      page: z.number().optional().describe("Page number"),
      per_page: z.number().optional().describe("Items per page"),
    }),
    execute: async (params: any) => {
      const documents = await client.get("/api/v1.0/docs/personal", params);
      return JSON.stringify(documents, null, 2);
    },
  });
  }

  // ── Document members ────────────────────────────────────────────────

  // Add document members
  if (!disabledTools.includes("niftypm_add_document_members")) {
  server.addTool({
    name: "niftypm_add_document_members",
    description: `Add members to a document. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      document_id: z.string().regex(/^[a-zA-Z0-9_!-]+$/).describe("Document ID"),
      member_ids: z.array(z.string().regex(/^[a-zA-Z0-9_!-]+$/)).describe("Array of Member IDs to add"),
    }),
    execute: async ({ document_id, ...params }: any) => {
      const result = await client.put(`/api/v1.0/docs/${document_id}/members`, params);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Remove document members
  if (!disabledTools.includes("niftypm_remove_document_members")) {
  server.addTool({
    name: "niftypm_remove_document_members",
    description: `Remove members from a document. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      document_id: z.string().regex(/^[a-zA-Z0-9_!-]+$/).describe("Document ID"),
      member_ids: z.array(z.string().regex(/^[a-zA-Z0-9_!-]+$/)).describe("Array of Member IDs to remove"),
    }),
    execute: async ({ document_id, ...params }: any) => {
      const result = await client.delete(`/api/v1.0/docs/${document_id}/members`, { body: params });
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // ── Document versioning ─────────────────────────────────────────────

  // Change document (create new version)
  if (!disabledTools.includes("niftypm_change_document")) {
  server.addTool({
    name: "niftypm_change_document",
    description: `Create a new version of a document. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({
      document_id: z.string().regex(/^[a-zA-Z0-9_!-]+$/).describe("Document ID"),
      content: z.string().describe("New document content"),
      message: z.string().optional().describe("Version change message"),
    }),
    execute: async ({ document_id, ...params }: any) => {
      const result = await client.post(`/api/v1.0/docs/${document_id}/change`, params);
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // ── Document labels ─────────────────────────────────────────────────

  // Add document labels
  if (!disabledTools.includes("niftypm_add_document_labels")) {
  server.addTool({
    name: "niftypm_add_document_labels",
    description: "Add labels to a document",
    parameters: z.object({
      document_id: idSchema.describe("Document ID"),
      label_ids: z.array(z.string()).describe("Array of Label IDs to add"),
    }),
    execute: async ({ document_id, label_ids }: any) => {
      const result = await client.v3Post(`/documents/${document_id}/labels`, { ids: label_ids });
      return JSON.stringify(result, null, 2);
    },
  });
  }

  // Remove document labels
  if (!disabledTools.includes("niftypm_remove_document_labels")) {
  server.addTool({
    name: "niftypm_remove_document_labels",
    description: "Remove labels from a document",
    parameters: z.object({
      document_id: idSchema.describe("Document ID"),
      label_ids: z.array(z.string()).describe("Array of Label IDs to remove"),
    }),
    execute: async ({ document_id, label_ids }: any) => {
      const result = await client.v3Post(`/documents/${document_id}/labels/remove`, { ids: label_ids });
      return JSON.stringify(result, null, 2);
    },
  });
  }
}
