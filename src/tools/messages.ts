/**
 * NiftyPM Messages Tools
 * MCP tools for managing messages in NiftyPM.
 * 5 CRUD tools use NiftyPM API v3 (/api/v3/messages);
 * niftypm_mark_message_seen and niftypm_mark_message_heard stay on v1.0.
 */

import { z } from "zod";
import type { FastMCP } from "fastmcp";
import type { NiftyPMClient } from "../client.js";
import { assertNoOffset, assertValidV3Limit, LEGACY_V1_NOTICE } from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

/**
 * Map list_messages snake_case inputs to GET /api/v3/messages bracket filters.
 * All existing v1 filters map 1:1 (doc_id / document_id -> documentId[eq]);
 * non-zero offset is rejected in favour of cursor pagination.
 */
function mapListMessagesQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.chat_id !== undefined) query["chatId[eq]"] = params.chat_id;
  if (params.task_id !== undefined) query["taskId[eq]"] = params.task_id;
  if (params.file_id !== undefined) query["fileId[eq]"] = params.file_id;
  const documentId = params.document_id ?? params.doc_id;
  if (documentId !== undefined) query["documentId[eq]"] = documentId;
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapCreateMessageBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {
    text: params.text,
    chatId: params.chat_id,
  };
  if (params.type !== undefined) body.type = params.type;
  return body;
}

function mapUpdateMessageBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = { text: params.text };
  if (params.expected_updated_at !== undefined) {
    body.expectedUpdatedAt = params.expected_updated_at;
  }
  return body;
}

export function registerMessagesTools(server: FastMCP, client: NiftyPMClient, disabledTools: string[] = []) {
  // List messages
  const ListMessagesSchema = z.object({
    chat_id: idSchema.optional().describe("Filter by chat ID"),
    task_id: idSchema.optional().describe("Filter by task ID"),
    file_id: idSchema.optional().describe("Filter by file ID"),
    doc_id: idSchema.optional().describe("Filter by document ID"),
    document_id: idSchema.optional().describe("Filter by document ID (alias for doc_id)"),
    limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
    cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
    offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
  });

  if (!disabledTools.includes("niftypm_list_messages")) {
    server.addTool({
      name: "niftypm_list_messages",
      description: "List messages in a chat or discussion",
      parameters: ListMessagesSchema,
      execute: async (params: z.infer<typeof ListMessagesSchema>) => {
        const query = mapListMessagesQuery(params);
        const messages = await client.v3List("/messages", query);
        return JSON.stringify(messages, null, 2);
      },
    });
  }

  // Get message by ID
  const GetMessageSchema = z.object({
    message_id: idSchema.describe("Message ID"),
  });

  if (!disabledTools.includes("niftypm_get_message")) {
    server.addTool({
      name: "niftypm_get_message",
      description: "Get a specific message by ID",
      parameters: GetMessageSchema,
      execute: async ({ message_id }: z.infer<typeof GetMessageSchema>) => {
        const message = await client.v3Get(`/messages/${message_id}`);
        return JSON.stringify(message, null, 2);
      },
    });
  }

  // Create message
  const CreateMessageSchema = z.object({
    text: z.string().describe("Message text content"),
    chat_id: idSchema.describe("Chat ID"),
    type: z.enum(["text", "gif", "document", "audio"]).optional().default("text").describe("Message type"),
  });

  if (!disabledTools.includes("niftypm_create_message")) {
    server.addTool({
      name: "niftypm_create_message",
      description: "Create a new message in a chat",
      parameters: CreateMessageSchema,
      execute: async (params: z.infer<typeof CreateMessageSchema>) => {
        const message = await client.v3Post("/messages", mapCreateMessageBody(params));
        return JSON.stringify(message, null, 2);
      },
    });
  }

  // Update message
  const UpdateMessageSchema = z.object({
    message_id: idSchema.describe("Message ID"),
    text: z.string().describe("Message text content"),
    expected_updated_at: z
      .string()
      .optional()
      .describe("Optional updatedAt timestamp for optimistic concurrency check"),
  });

  if (!disabledTools.includes("niftypm_update_message")) {
    server.addTool({
      name: "niftypm_update_message",
      description: "Update an existing message",
      parameters: UpdateMessageSchema,
      execute: async ({ message_id, ...params }: z.infer<typeof UpdateMessageSchema>) => {
        const message = await client.v3Patch(
          `/messages/${message_id}`,
          mapUpdateMessageBody(params),
        );
        return JSON.stringify(message, null, 2);
      },
    });
  }

  // Delete message
  const DeleteMessageSchema = z.object({
    message_id: idSchema.describe("Message ID"),
  });

  if (!disabledTools.includes("niftypm_delete_message")) {
    server.addTool({
      name: "niftypm_delete_message",
      description: "Delete a message",
      parameters: DeleteMessageSchema,
      execute: async ({ message_id }: z.infer<typeof DeleteMessageSchema>) => {
        const result = await client.v3Delete(`/messages/${message_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Mark message as seen (no v3 counterpart; stays on v1.0)
  const MarkMessageSeenSchema = z.object({
    message_id: idSchema.describe("Message ID"),
  });

  if (!disabledTools.includes("niftypm_mark_message_seen")) {
    server.addTool({
      name: "niftypm_mark_message_seen",
      description: `Mark a message as seen. ${LEGACY_V1_NOTICE}`,
      parameters: MarkMessageSeenSchema,
      execute: async ({ message_id }: z.infer<typeof MarkMessageSeenSchema>) => {
        const result = await client.post(`/api/v1.0/messages/${message_id}/see`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Mark message as heard (no v3 counterpart; stays on v1.0)
  const MarkMessageHeardSchema = z.object({
    message_id: idSchema.describe("Message ID"),
  });

  if (!disabledTools.includes("niftypm_mark_message_heard")) {
    server.addTool({
      name: "niftypm_mark_message_heard",
      description: `Mark a message as heard. ${LEGACY_V1_NOTICE}`,
      parameters: MarkMessageHeardSchema,
      execute: async ({ message_id }: z.infer<typeof MarkMessageHeardSchema>) => {
        const result = await client.post(`/api/v1.0/messages/${message_id}/hear`);
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
