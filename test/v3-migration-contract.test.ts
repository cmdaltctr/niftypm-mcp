/**
 * Contract tests for Tasks 12.1 and 12.2:
 * - Exactly 23 legacy tools end with the v1.0 sunset notice.
 * - Every /api/v1.0 and /api/v2.0 API call in src/ belongs strictly to the 23-tool legacy list
 *   (and no tool in src/tools/ calls the private internal* client methods).
 */

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { createMockServer, createMockClient } from "./helpers.js";
import { LEGACY_V1_NOTICE } from "../src/v3-helpers.js";
import {
  registerFilesTools,
  registerLabelsTools,
  registerDocumentsTools,
  registerMilestonesTools,
  registerMessagesTools,
  registerTaskGroupsTools,
  registerTasksTools,
  registerSubTeamsTools,
  registerProjectsTools,
  registerFoldersTools,
  registerMembersTools,
  registerWebhooksTools,
  registerTimeTools,
  registerFieldsTools,
  registerAppsTools,
  registerChatTools,
  registerInviteTools,
  registerTemplatesTools,
  registerUsersTools,
  registerAuthTools,
  registerChecklistsTools,
} from "../src/tools/index.js";

const EXPECTED_LEGACY_TOOLS = [
  "niftypm_list_apps",
  "niftypm_get_app",
  "niftypm_list_templates",
  "niftypm_list_invite_links",
  "niftypm_get_folder",
  "niftypm_create_folder",
  "niftypm_get_folder_by_id",
  "niftypm_get_folder_children",
  "niftypm_update_folder",
  "niftypm_delete_folder",
  "niftypm_clone_task",
  "niftypm_move_milestone",
  "niftypm_move_document",
  "niftypm_create_personal_document",
  "niftypm_get_personal_documents",
  "niftypm_add_document_members",
  "niftypm_remove_document_members",
  "niftypm_change_document",
  "niftypm_copy_file",
  "niftypm_mark_message_seen",
  "niftypm_mark_message_heard",
  "niftypm_start_project",
  "niftypm_add_project_field",
].sort();

const EXPECTED_LEGACY_CALL_SITES = [
  "src/tools/apps.ts:client.get(\"/api/v1.0/apps\"",
  "src/tools/apps.ts:client.get(`/api/v1.0/apps/${app_id}`",
  "src/tools/documents.ts:client.delete(`/api/v1.0/docs/${document_id}/members`",
  "src/tools/documents.ts:client.get(\"/api/v1.0/docs/personal\"",
  "src/tools/documents.ts:client.post(\"/api/v1.0/docs/personal\"",
  "src/tools/documents.ts:client.post(`/api/v1.0/docs/${document_id}/change`",
  "src/tools/documents.ts:client.put(`/api/v1.0/docs/${document_id}/members`",
  "src/tools/documents.ts:client.put(`/api/v1.0/docs/${document_id}/move_to_project`",
  "src/tools/files.ts:client.post(`/api/v1.0/files/${file_id}/copy`",
  "src/tools/folders.ts:client.delete(`/api/v2.0/folders/${folder_id}`",
  "src/tools/folders.ts:client.get(\"/api/v2.0/folders\"",
  "src/tools/folders.ts:client.get(\"/api/v2.0/folders\"",
  "src/tools/folders.ts:client.get(`/api/v2.0/folders/${folder_id}`",
  "src/tools/folders.ts:client.post(\"/api/v2.0/folders\"",
  "src/tools/folders.ts:client.put(`/api/v2.0/folders/${folder_id}`",
  "src/tools/invite.ts:client.get(\"/api/v1.0/invites\"",
  "src/tools/messages.ts:client.post(`/api/v1.0/messages/${message_id}/hear`",
  "src/tools/messages.ts:client.post(`/api/v1.0/messages/${message_id}/see`",
  "src/tools/milestones.ts:client.put(`/api/v1.0/milestones/${milestone_id}/move_to_project`",
  "src/tools/projects.ts:client.post(`/api/v1.0/projects/${project_id}/fields`",
  "src/tools/projects.ts:client.post(`/api/v1.0/projects/${project_id}/start`",
  "src/tools/tasks.ts:client.post(`/api/v1.0/tasks/${task_id}/clone`",
  "src/tools/templates.ts:client.get(\"/api/v1.0/templates\"",
].sort();

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listSourceFiles(full));
    else if (entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

describe("v3 migration contract (Tasks 12.1 and 12.2)", () => {
  it("registers all 125 tools and tags exactly the 23 legacy tools with the v1.0 sunset notice", () => {
    const server = createMockServer();
    const client = createMockClient();

    registerFilesTools(server as any, client as any, []);
    registerLabelsTools(server as any, client as any, []);
    registerDocumentsTools(server as any, client as any, []);
    registerMilestonesTools(server as any, client as any, []);
    registerMessagesTools(server as any, client as any, []);
    registerTaskGroupsTools(server as any, client as any, []);
    registerTasksTools(server as any, client as any, []);
    registerSubTeamsTools(server as any, client as any, []);
    registerProjectsTools(server as any, client as any, []);
    registerFoldersTools(server as any, client as any, []);
    registerMembersTools(server as any, client as any, []);
    registerWebhooksTools(server as any, client as any, []);
    registerTimeTools(server as any, client as any, []);
    registerFieldsTools(server as any, client as any, []);
    registerAppsTools(server as any, client as any, []);
    registerChatTools(server as any, client as any, []);
    registerInviteTools(server as any, client as any, []);
    registerTemplatesTools(server as any, client as any, []);
    registerUsersTools(server as any, client as any, []);
    registerAuthTools(server as any, client as any, []);
    registerChecklistsTools(server as any, client as any, []);

    expect(server.tools).toHaveLength(125);

    const tagged = server.tools
      .filter((t) => t.description.endsWith(LEGACY_V1_NOTICE))
      .map((t) => t.name)
      .sort();

    expect(tagged).toHaveLength(23);
    expect(tagged).toEqual(EXPECTED_LEGACY_TOOLS);
  });

  it("allows /api/v1.0 and /api/v2.0 calls in src/ strictly for the 23 legacy tools", () => {
    const repoRoot = resolve(import.meta.dirname, "..");
    const srcFiles = listSourceFiles(join(repoRoot, "src"));
    const callSites: string[] = [];

    for (const file of srcFiles) {
      const rel = file.slice(repoRoot.length + 1);
      const content = readFileSync(file, "utf-8");
      const lines = content.split("\n");
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("*") || trimmed.startsWith("//")) continue;
        const match = trimmed.match(/client\.(get|post|put|delete|formUpload)\(\s*["'`]\/api\/v[12]\.0\/[^"'`]+["'`]/);
        if (match) {
          callSites.push(`${rel}:${match[0]}`);
        }
      }
      // No tool file may call internal* (api.niftypm.com) anymore
      if (rel.startsWith("src/tools/")) {
        expect(content).not.toMatch(/client\.internal(Get|Post|Put|Delete)\(/);
      }
    }

    callSites.sort();
    expect(callSites).toHaveLength(23);
    expect(callSites).toEqual(EXPECTED_LEGACY_CALL_SITES);
  });
});
