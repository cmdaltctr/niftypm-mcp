/**
 * NiftyPM Webhooks Tools
 * MCP tools for managing webhooks through NiftyPM API v3 (/api/v3/webhooks).
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import {
  assertNoOffset,
  assertSupportedInputs,
  assertValidV3Limit,
} from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

/** Sensitive keys stripped from webhook API responses. */
const SENSITIVE_KEYS = ["secret", "api_key", "client_secret"];

/**
 * Inputs on niftypm_create_webhook with no v3 counterpart in OpenAPI 0.185.0:
 * - app_id: v3 webhooks are team-scoped; there is no appId field on POST /api/v3/webhooks
 * - secret: v3 generates the signing secret server-side and returns it once on create
 */
const UNSUPPORTED_CREATE_WEBHOOK_INPUTS = ["app_id", "secret"] as const;

function redactWebhookObject(obj: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = { ...obj };
  for (const key of SENSITIVE_KEYS) delete safe[key];
  return safe;
}

/** Redact sensitive fields from a webhook object, array, or v3 paginated envelope. */
function redactWebhookSecrets<T>(data: T): T {
  if (Array.isArray(data)) {
    return data.map((w) =>
      w && typeof w === "object" ? redactWebhookObject(w as Record<string, unknown>) : w,
    ) as T;
  }
  if (data && typeof data === "object") {
    const safe = redactWebhookObject(data as Record<string, unknown>);
    if (Array.isArray(safe.data)) {
      safe.data = safe.data.map((w) =>
        w && typeof w === "object" ? redactWebhookObject(w as Record<string, unknown>) : w,
      );
    }
    return safe as T;
  }
  return data;
}

/** Block private / loopback / link-local / metadata hostnames (SSRF). */
function isPublicHostname(hostname: string): boolean {
  // IPv6 loopback / private ranges
  if (/^\[?(::1|fc|fd|fe80)\b/.test(hostname)) return false;
  // IPv4 private / reserved ranges
  if (
    /^(localhost|127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|169\.254\.|0\.0\.0\.0|metadata\.google\.internal)/.test(
      hostname,
    )
  )
    return false;
  return true;
}

const WebhookUrlSchema = z
  .string()
  .url()
  .refine(
    (url) => {
      try {
        return isPublicHostname(new URL(url).hostname);
      } catch {
        return false;
      }
    },
    { message: "Webhook URL must target a public, non-internal host" },
  );

function defaultWebhookName(url: string): string {
  try {
    const { hostname } = new URL(url);
    if (hostname) return `Webhook (${hostname})`;
  } catch {
    // Fall back to generic label if URL is not parseable
  }
  return "Webhook";
}

function mapListWebhooksQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapCreateWebhookBody(params: Record<string, any>): Record<string, any> {
  assertSupportedInputs(params, UNSUPPORTED_CREATE_WEBHOOK_INPUTS, "niftypm_create_webhook");

  const events: string[] | undefined =
    params.events !== undefined
      ? params.events
      : params.event !== undefined
        ? [params.event]
        : undefined;
  if (!events || events.length === 0) {
    throw new Error(
      "niftypm_create_webhook: provide 'events' (non-empty array) or 'event' to subscribe to.",
    );
  }

  const body: Record<string, any> = {
    name: params.name ?? defaultWebhookName(params.url),
    url: params.url,
    events,
  };
  if (params.active !== undefined) body.active = params.active;
  if (params.api_version !== undefined) body.apiVersion = params.api_version;
  return body;
}

function mapUpdateWebhookBody(params: Record<string, any>): Record<string, any> {
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.url !== undefined) body.url = params.url;
  if (params.events !== undefined) {
    body.events = params.events;
  } else if (params.event !== undefined) {
    body.events = [params.event];
  }
  if (params.active !== undefined) body.active = params.active;
  if (params.api_version !== undefined) body.apiVersion = params.api_version;
  if (params.expected_updated_at !== undefined) {
    body.expectedUpdatedAt = params.expected_updated_at;
  }
  return body;
}

export function registerWebhooksTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List webhooks
  if (!disabledTools.includes("niftypm_list_webhooks")) {
    server.addTool({
      name: "niftypm_list_webhooks",
      description: "List webhooks in the workspace",
      parameters: z.object({
        app_id: idSchema
          .optional()
          .describe("Deprecated on v3 (kept for caller compatibility; ignored)"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
      }),
      execute: async (params: any) => {
        const query = mapListWebhooksQuery(params ?? {});
        const webhooks = await client.v3List("/webhooks", query);
        return JSON.stringify(redactWebhookSecrets(webhooks), null, 2);
      },
    });
  }

  // Create webhook
  if (!disabledTools.includes("niftypm_create_webhook")) {
    server.addTool({
      name: "niftypm_create_webhook",
      description: "Create a new webhook",
      parameters: z.object({
        name: z
          .string()
          .min(1)
          .optional()
          .describe("Human-readable label for this webhook (defaults to hostname label if omitted)"),
        url: WebhookUrlSchema.describe("Webhook callback URL"),
        event: z.string().optional().describe("Single event type to subscribe to (mapped to events)"),
        events: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe("Event types or patterns to subscribe to (e.g. ['task.created', 'project.*'])"),
        active: z.boolean().optional().describe("Whether deliveries are attempted (defaults to true)"),
        api_version: z
          .enum(["latest", "2026-03-20"])
          .optional()
          .describe("Webhook payload API version"),
        app_id: idSchema.optional().describe("Deprecated on v3 (unsupported; webhooks are team-scoped)"),
        secret: z
          .string()
          .optional()
          .describe("Deprecated on v3 (unsupported; signing secret is generated by the server)"),
      }),
      execute: async (params: any) => {
        const webhook = await client.v3Post("/webhooks", mapCreateWebhookBody(params));
        return JSON.stringify(redactWebhookSecrets(webhook), null, 2);
      },
    });
  }

  // Update webhook
  if (!disabledTools.includes("niftypm_update_webhook")) {
    server.addTool({
      name: "niftypm_update_webhook",
      description: "Update an existing webhook",
      parameters: z.object({
        webhook_id: idSchema.describe("Webhook ID"),
        name: z.string().min(1).optional().describe("Webhook name"),
        url: WebhookUrlSchema.optional().describe("Webhook callback URL"),
        event: z.string().optional().describe("Single event type (mapped to events)"),
        events: z
          .array(z.string().min(1))
          .min(1)
          .optional()
          .describe("Event types or patterns to subscribe to"),
        active: z.boolean().optional().describe("Whether the webhook is active"),
        api_version: z
          .enum(["latest", "2026-03-20"])
          .optional()
          .describe("Webhook payload API version"),
        expected_updated_at: z
          .string()
          .optional()
          .describe("Optional updatedAt timestamp for optimistic concurrency check"),
      }),
      execute: async ({ webhook_id, ...params }: any) => {
        const webhook = await client.v3Patch(
          `/webhooks/${webhook_id}`,
          mapUpdateWebhookBody(params),
        );
        return JSON.stringify(redactWebhookSecrets(webhook), null, 2);
      },
    });
  }

  // Delete webhook
  if (!disabledTools.includes("niftypm_delete_webhook")) {
    server.addTool({
      name: "niftypm_delete_webhook",
      description: "Delete a webhook",
      parameters: z.object({
        webhook_id: idSchema.describe("Webhook ID"),
      }),
      execute: async ({ webhook_id }: any) => {
        const result = await client.v3Delete(`/webhooks/${webhook_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
