/**
 * NiftyPM Projects Tools
 * MCP tools for managing projects in NiftyPM.
 * 9 tools use NiftyPM API v3 (/api/v3/projects); niftypm_start_project and
 * niftypm_add_project_field stay on v1.0.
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
 * Legacy inputs with no v3 counterpart in OpenAPI 0.185.0:
 * - niftypm_list_projects: `page` (replaced by cursor pagination); `offset` (>0 rejected naming cursor)
 * - niftypm_create_project: `nice_id` (`niceId` is read-only/server-generated on v3),
 *   `demo` (not writable on v3), `access_type: 2` (v1 personal; v3 only allows public/limited/workspace),
 *   and `description` when combined with `template_id` (POST /projects/from-template forbids extra fields)
 * - niftypm_update_project: `status` (no status field on projectUpdate; use `archived`),
 *   `members` (rejected on PATCH because v3 replaces the whole set)
 * - niftypm_invite_to_project: `role` when adding existing members via POST /projects/{id}/members
 *   (only supported when inviting new members by email via POST /members `roleId`)
 */

function mapListProjectsQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  if (params.page !== undefined) {
    throw new Error(
      "niftypm_list_projects: parameter 'page' is not supported by NiftyPM API v3. Use 'cursor' (from the previous page's nextCursor) instead.",
    );
  }
  const effectiveLimit = params.limit ?? params.per_page;
  assertValidV3Limit(effectiveLimit);

  const query: Record<string, any> = {};
  if (params.subteam_id !== undefined) query["portfolioId[eq]"] = params.subteam_id;
  if (params.archived !== undefined) query["archived[eq]"] = params.archived;
  if (effectiveLimit !== undefined) query.limit = effectiveLimit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapAccessType(accessType: number | string | undefined): string | undefined {
  if (accessType === undefined) return undefined;
  if (accessType === 0 || accessType === "public") return "public";
  if (accessType === 1 || accessType === "limited") return "limited";
  if (accessType === "workspace") return "workspace";
  throw new Error(
    `niftypm_create_project: 'access_type' value '${accessType}' is not supported by NiftyPM API v3 (use 0/'public', 1/'limited', or 'workspace').`,
  );
}

function mapCreateProjectRequest(params: Record<string, any>): {
  path: string;
  body: Record<string, any>;
} {
  assertSupportedInputs(params, ["nice_id", "demo"], "niftypm_create_project");
  const accessType = mapAccessType(params.access_type);

  if (params.template_id !== undefined) {
    assertSupportedInputs(params, ["description"], "niftypm_create_project (from template)");
    if (accessType === "workspace") {
      throw new Error(
        "niftypm_create_project: 'access_type' value 'workspace' is not supported when creating from a template (use 0/'public' or 1/'limited').",
      );
    }
    const body: Record<string, any> = {
      templateId: params.template_id,
      name: params.name,
    };
    if (params.subteam_id !== undefined) body.portfolioId = params.subteam_id;
    if (accessType !== undefined) body.accessType = accessType;
    return { path: "/projects/from-template", body };
  }

  const body: Record<string, any> = { name: params.name };
  if (params.description !== undefined) body.description = params.description;
  if (params.subteam_id !== undefined) body.portfolioId = params.subteam_id;
  if (accessType !== undefined) body.accessType = accessType;
  return { path: "/projects", body };
}

function mapUpdateProjectBody(params: Record<string, any>): Record<string, any> {
  assertSupportedInputs(params, ["status"], "niftypm_update_project");
  if (params.members !== undefined) {
    throw new Error(
      "niftypm_update_project: 'members' cannot be sent on v3 PATCH because it replaces the whole set. Use niftypm_invite_to_project or niftypm_leave_project instead.",
    );
  }
  const body: Record<string, any> = {};
  if (params.name !== undefined) body.name = params.name;
  if (params.description !== undefined) body.description = params.description;
  if (params.archived !== undefined) body.archived = params.archived;
  if (params.expected_updated_at !== undefined) body.expectedUpdatedAt = params.expected_updated_at;
  return body;
}

async function mergeAndPatchProjectCustomField(
  client: NiftyPMClient,
  projectId: string,
  fieldId: string,
  value: unknown,
  expectedUpdatedAt?: string,
): Promise<unknown> {
  const project = await client.v3Get<{
    updatedAt?: string;
    customFields?: Array<{ customFieldId?: string; id?: string; value?: unknown }>;
  }>(`/projects/${projectId}`, { expand: "customFields" });

  const existing = Array.isArray(project?.customFields) ? project.customFields : [];
  const nextValue = value === null || value === undefined ? "" : String(value);
  const merged: Array<{ customFieldId: string; value: string }> = [];
  let replaced = false;

  for (const entry of existing) {
    const entryId = entry.customFieldId ?? entry.id;
    if (!entryId) continue;
    if (entryId === fieldId) {
      merged.push({ customFieldId: fieldId, value: nextValue });
      replaced = true;
    } else {
      merged.push({
        customFieldId: entryId,
        value: entry.value === null || entry.value === undefined ? "" : String(entry.value),
      });
    }
  }
  if (!replaced) {
    merged.push({ customFieldId: fieldId, value: nextValue });
  }

  const body: Record<string, unknown> = { customFields: merged };
  const resolvedExpectedUpdatedAt = expectedUpdatedAt ?? project?.updatedAt;
  if (resolvedExpectedUpdatedAt !== undefined) body.expectedUpdatedAt = resolvedExpectedUpdatedAt;
  return client.v3Patch(`/projects/${projectId}`, body);
}

export function registerProjectsTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List projects
  if (!disabledTools.includes("niftypm_list_projects")) {
    server.addTool({
      name: "niftypm_list_projects",
      description: "List all projects accessible to the user",
      parameters: z.object({
        subteam_id: idSchema.optional().describe("Filter by subteam/portfolio ID"),
        archived: z.boolean().optional().describe("Filter by archived status"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
        page: z.number().optional().describe("Deprecated on v3 (rejected); use cursor instead"),
        per_page: z.number().optional().describe("Legacy alias for limit (1-200)"),
      }),
      execute: async (params: any) => {
        const query = mapListProjectsQuery(params);
        const projects = await client.v3List("/projects", query);
        return JSON.stringify(projects, null, 2);
      },
    });
  }

  // Create project
  if (!disabledTools.includes("niftypm_create_project")) {
    server.addTool({
      name: "niftypm_create_project",
      description: "Create a new project",
      parameters: z.object({
        name: z.string().describe("Project name"),
        description: z.string().optional().describe("Project description"),
        template_id: z.string().optional().describe("Template ID to copy from (routes to /projects/from-template)"),
        subteam_id: z.string().optional().describe("Subteam/Portfolio ID to create the project under"),
        nice_id: z.string().min(2).max(3).optional().describe("Deprecated on v3 (server-generated; rejected if provided)"),
        access_type: z
          .union([z.number(), z.enum(["public", "limited", "workspace"])])
          .optional()
          .describe("Access type: 0/'public', 1/'limited', or 'workspace' (legacy 2/'personal' is unsupported on v3)"),
        demo: z.enum(["true", "false"]).optional().describe("Deprecated on v3 (rejected if provided)"),
      }),
      execute: async (params: any) => {
        const { path, body } = mapCreateProjectRequest(params);
        const project = await client.v3Post(path, body);
        return JSON.stringify(project, null, 2);
      },
    });
  }

  // Get project
  if (!disabledTools.includes("niftypm_get_project")) {
    server.addTool({
      name: "niftypm_get_project",
      description: "Get a specific project by ID",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
      }),
      execute: async ({ project_id }: any) => {
        const project = await client.v3Get(`/projects/${project_id}`);
        return JSON.stringify(project, null, 2);
      },
    });
  }

  // Update project
  if (!disabledTools.includes("niftypm_update_project")) {
    server.addTool({
      name: "niftypm_update_project",
      description: "Update an existing project",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
        name: z.string().optional().describe("Project name"),
        description: z.string().optional().describe("Project description"),
        archived: z.boolean().optional().describe("Archive or unarchive the project"),
        status: z.string().optional().describe("Deprecated on v3 (rejected; use archived boolean)"),
        members: z
          .array(idSchema)
          .optional()
          .describe("Not allowed on v3 PATCH; use niftypm_invite_to_project instead"),
        expected_updated_at: z
          .string()
          .optional()
          .describe("Optional updatedAt timestamp for optimistic concurrency check"),
      }),
      execute: async ({ project_id, ...params }: any) => {
        const body = mapUpdateProjectBody(params);
        const project = await client.v3Patch(`/projects/${project_id}`, body);
        return JSON.stringify(project, null, 2);
      },
    });
  }

  // Delete project
  if (!disabledTools.includes("niftypm_delete_project")) {
    server.addTool({
      name: "niftypm_delete_project",
      description: "Delete a project",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
      }),
      execute: async ({ project_id }: any) => {
        const result = await client.v3Delete(`/projects/${project_id}`);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Invite to project (existing member(s) -> POST /projects/:id/members; new email(s) -> POST /members)
  if (!disabledTools.includes("niftypm_invite_to_project")) {
    server.addTool({
      name: "niftypm_invite_to_project",
      description: "Add existing team member(s) to a project or invite new member(s) by email",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
        user_id: idSchema.optional().describe("Existing team member ID to add to the project"),
        member_ids: z.array(idSchema).min(1).optional().describe("Array of existing team member IDs to add"),
        email: z.string().email().optional().describe("Email address to invite a new member into the project"),
        emails: z.array(z.string().email()).min(1).optional().describe("Array of email addresses to invite"),
        name: z.string().optional().describe("Display name when inviting a single new member by email"),
        role: z
          .string()
          .optional()
          .describe("Role ID or role name when inviting new members by email (rejected for existing members)"),
      }),
      execute: async ({ project_id, user_id, member_ids, email, emails, name, role }: any) => {
        const memberTargets: string[] = [
          ...(user_id !== undefined ? [user_id] : []),
          ...(Array.isArray(member_ids) ? member_ids : []),
        ];
        const emailTargets: string[] = [
          ...(email !== undefined ? [email] : []),
          ...(Array.isArray(emails) ? emails : []),
        ];

        if (memberTargets.length === 0 && emailTargets.length === 0) {
          throw new Error(
            "niftypm_invite_to_project: provide at least one of 'user_id', 'member_ids', 'email', or 'emails'.",
          );
        }

        if (emailTargets.length === 0 && role !== undefined) {
          throw new Error(
            "niftypm_invite_to_project: parameter 'role' is not supported by NiftyPM API v3 when adding existing members to a project (only supported when inviting new members by email).",
          );
        }

        if (emailTargets.length === 0 && name !== undefined) {
          assertSupportedInputs({ name }, ["name"], "niftypm_invite_to_project (existing member)");
        }

        const isArrayMode = Array.isArray(member_ids) || Array.isArray(emails);
        const totalTargets = memberTargets.length + emailTargets.length;

        if (!isArrayMode && totalTargets === 1) {
          if (memberTargets.length === 1) {
            const result = await client.v3Post(`/projects/${project_id}/members`, {
              memberId: memberTargets[0],
            });
            return JSON.stringify(result, null, 2);
          }

          const body: Record<string, unknown> = {
            email: emailTargets[0],
            projectId: project_id,
          };
          if (name !== undefined) body.name = name;
          if (role !== undefined) body.roleId = role;
          const result = await client.v3Post("/members", body);
          return JSON.stringify(result, null, 2);
        }

        if (emailTargets.length === 0) {
          const report = await runMultiCall(memberTargets, (memberId) =>
            client.v3Post(`/projects/${project_id}/members`, { memberId }),
          );
          return JSON.stringify(report, null, 2);
        }

        if (memberTargets.length === 0) {
          const report = await runMultiCall(emailTargets, (addr) => {
            const body: Record<string, unknown> = { email: addr, projectId: project_id };
            if (role !== undefined) body.roleId = role;
            return client.v3Post("/members", body);
          });
          return JSON.stringify(report, null, 2);
        }

        const mixedTargets = [
          ...memberTargets.map((id) => ({ kind: "member" as const, value: id })),
          ...emailTargets.map((addr) => ({ kind: "email" as const, value: addr })),
        ];
        const report = await runMultiCall(mixedTargets, (target) => {
          if (target.kind === "member") {
            return client.v3Post(`/projects/${project_id}/members`, { memberId: target.value });
          }
          const body: Record<string, unknown> = { email: target.value, projectId: project_id };
          if (role !== undefined) body.roleId = role;
          return client.v3Post("/members", body);
        });
        return JSON.stringify(report, null, 2);
      },
    });
  }

  // Leave project (GET /members/me -> POST /projects/:id/members/remove)
  if (!disabledTools.includes("niftypm_leave_project")) {
    server.addTool({
      name: "niftypm_leave_project",
      description: "Leave a project",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
      }),
      execute: async ({ project_id }: any) => {
        const me = await client.v3Get<{ id?: string }>("/members/me");
        if (!me?.id) {
          throw new Error("niftypm_leave_project: could not determine current member ID from /members/me.");
        }
        const result = await client.v3Post(`/projects/${project_id}/members/remove`, {
          memberId: me.id,
        });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Start project (no v3 counterpart; stays on v1.0)
  if (!disabledTools.includes("niftypm_start_project")) {
    server.addTool({
      name: "niftypm_start_project",
      description: `Start a project (change status to active). ${LEGACY_V1_NOTICE}`,
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
      }),
      execute: async ({ project_id }: any) => {
        const result = await client.post(`/api/v1.0/projects/${project_id}/start`, {});
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Add project field (no v3 counterpart; stays on v1.0)
  if (!disabledTools.includes("niftypm_add_project_field")) {
    server.addTool({
      name: "niftypm_add_project_field",
      description: `Add a custom field to a project. ${LEGACY_V1_NOTICE}`,
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
        field_id: idSchema.describe("Field ID to add"),
        value: z.any().optional().describe("Field value"),
      }),
      execute: async ({ project_id, ...params }: any) => {
        const result = await client.post(`/api/v1.0/projects/${project_id}/fields`, params);
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Get project fields
  if (!disabledTools.includes("niftypm_get_project_fields")) {
    server.addTool({
      name: "niftypm_get_project_fields",
      description: "Get all custom fields for a project",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
      }),
      execute: async ({ project_id }: any) => {
        const result = await client.v3Get(`/projects/${project_id}`, { expand: "customFields" });
        return JSON.stringify(result, null, 2);
      },
    });
  }

  // Update project field (read-merge-patch on v3)
  if (!disabledTools.includes("niftypm_update_project_field")) {
    server.addTool({
      name: "niftypm_update_project_field",
      description: "Update a custom field value for a project",
      parameters: z.object({
        project_id: idSchema.describe("Project ID"),
        field_id: idSchema.describe("Field ID"),
        value: z.any().describe("New field value"),
        expected_updated_at: z
          .string()
          .optional()
          .describe("Optional updatedAt timestamp for optimistic concurrency check"),
      }),
      execute: async ({ project_id, field_id, value, expected_updated_at }: any) => {
        const result = await mergeAndPatchProjectCustomField(
          client,
          project_id,
          field_id,
          value,
          expected_updated_at,
        );
        return JSON.stringify(result, null, 2);
      },
    });
  }
}
