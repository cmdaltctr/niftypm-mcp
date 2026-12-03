# API Coverage

This guide records MCP tool coverage across the 21 domain files in `src/tools/` against the NiftyPM API v3 OpenAPI `0.185.0` snapshot in [`docs/api/v3-openapi-source.json`](../api/v3-openapi-source.json) (171 paths, 259 operations).

## Summary

The server registers **125 MCP tools** across 21 domains:

- **99 migrated v3 tools:** 79 single-call 1:1 tools and 20 multi-call or reshaped tools calling `https://openapi.niftypm.com/api/v3`.
- **2 existing v3 document reads:** `niftypm_get_document` and `niftypm_get_document_content` (introduced in [ADR-001](../adr/001-v3-document-access-and-safe-mirror-sync.md)), bringing total v3 coverage to **101 tools**.
- **1 unversioned OAuth helper:** `niftypm_refresh_token` (`POST /oauth/token`).
- **23 legacy-only tools:** 17 tools on legacy `/api/v1.0` (which stops serving on 1 September 2027) and 6 folder tools on legacy `/api/v2.0/folders`, kept because v3 has no direct counterpart.

All 8 checklist tools moved from the private `api.niftypm.com` endpoint to public v3 `/checklists` and `/checklist-items`, removing the browser team-token requirement at cut-over.

## Domain coverage table

| Domain | Source file | Total | v3 | Legacy | API mapping and legacy notes |
| --- | --- | ---: | ---: | ---: | --- |
| Apps | `src/tools/apps.ts` | 2 | 0 | 2 | Legacy `/api/v1.0` only (`list_apps`, `get_app`). |
| Auth | `src/tools/auth.ts` | 1 | 0 | 1 | Unversioned `POST /oauth/token` (`refresh_token`). |
| Chat | `src/tools/chat.ts` | 2 | 2 | 0 | v3 `/chats`. |
| Checklists | `src/tools/checklists.ts` | 8 | 8 | 0 | Public v3 `/checklists` and `/checklist-items` (moved from private `api.niftypm.com`). |
| Documents | `src/tools/documents.ts` | 14 | 8 | 6 | 2 existing v3 reads + 6 migrated v3 tools on `/documents`; 6 legacy `/api/v1.0` tools (`move_document`, `create_personal_document`, `get_personal_documents`, `add_document_members`, `remove_document_members`, `change_document`). |
| Fields | `src/tools/fields.ts` | 2 | 2 | 0 | v3 `/custom-fields`. |
| Files | `src/tools/files.ts` | 8 | 7 | 1 | v3 `/files` (including base64 `/files/create-from-content`); 1 legacy `/api/v1.0` tool (`copy_file`). |
| Folders | `src/tools/folders.ts` | 6 | 0 | 6 | Legacy `/api/v2.0/folders` (v3 `/project-folders` groups projects, not in-project file trees). |
| Invite | `src/tools/invite.ts` | 1 | 0 | 1 | Legacy `/api/v1.0` only (`list_invite_links`). |
| Labels | `src/tools/labels.ts` | 5 | 5 | 0 | v3 `/labels`. |
| Members | `src/tools/members.ts` | 2 | 2 | 0 | v3 `/members` (cursor-paginated). |
| Messages | `src/tools/messages.ts` | 7 | 5 | 2 | v3 `/messages`; 2 legacy `/api/v1.0` tools (`mark_message_seen`, `mark_message_heard`). |
| Milestones | `src/tools/milestones.ts` | 9 | 8 | 1 | v3 `/lists` and `/tasks`; 1 legacy `/api/v1.0` tool (`move_milestone`, `projectId` is immutable on v3). |
| Projects | `src/tools/projects.ts` | 11 | 9 | 2 | v3 `/projects` (JSON create, read-merge-patch `customFields`); 2 legacy `/api/v1.0` tools (`start_project`, `add_project_field`). |
| Subteams | `src/tools/subteams.ts` | 8 | 8 | 0 | v3 `/portfolios`. |
| Task groups | `src/tools/taskgroups.ts` | 8 | 8 | 0 | v3 `/statuses` and `/tasks`. |
| Tasks | `src/tools/tasks.ts` | 23 | 22 | 1 | v3 `/tasks` (including action routes, fractional `order` moves, read-merge-patch `customFields`); 1 legacy `/api/v1.0` tool (`clone_task`). |
| Templates | `src/tools/templates.ts` | 1 | 0 | 1 | Legacy `/api/v1.0` only (`list_templates`). |
| Time | `src/tools/time.ts` | 2 | 2 | 0 | v3 `/time-entries` (`get_time_duration` sums all pages server-side). |
| Users | `src/tools/users.ts` | 1 | 1 | 0 | v3 `GET /members/me`. |
| Webhooks | `src/tools/webhooks.ts` | 4 | 4 | 0 | v3 `/webhooks`. |
| **Total** | **21 files** | **125** | **101** | **24** | **101 v3 + 1 OAuth + 17 legacy v1.0 + 6 legacy v2.0** |

## Legacy-only tools (retiring 1 September 2027)

Every tool on legacy `/api/v1.0` or `/api/v2.0` appends `"Uses the legacy v1.0 API, which stops on 1 September 2027."` to its tool description so callers can spot retirement risk:

- **v1.0 (17 tools):** `niftypm_list_apps`, `niftypm_get_app`, `niftypm_list_templates`, `niftypm_list_invite_links`, `niftypm_clone_task`, `niftypm_move_milestone`, `niftypm_move_document`, `niftypm_create_personal_document`, `niftypm_get_personal_documents`, `niftypm_add_document_members`, `niftypm_remove_document_members`, `niftypm_change_document`, `niftypm_copy_file`, `niftypm_mark_message_seen`, `niftypm_mark_message_heard`, `niftypm_start_project`, `niftypm_add_project_field`.
- **v2.0 (6 tools):** `niftypm_get_folder`, `niftypm_create_folder`, `niftypm_get_folder_by_id`, `niftypm_get_folder_children`, `niftypm_update_folder`, `niftypm_delete_folder`.

A follow-up change before 1 August 2027 will decide whether to replace or remove these 23 tools.

## Out of scope for 3.0.0

NiftyPM API v3 introduces resource domains not yet exposed as MCP tools, including goals, check-ins, reminders, roles, favourites, and soft-delete restore endpoints. See [ADR-002](../adr/002-migrate-to-niftypm-api-v3.md) for the full scope and endpoint mapping.

## How to update this table

1. Add or update the relevant tool in `src/tools/<domain>.ts`.
2. Export the registration function from `src/tools/index.ts`.
3. Register the domain in both `src/index.ts` and `src/worker.ts` if it is a new domain.
4. Add or update contract tests in `test/tools/<domain>.test.ts`.
5. Update this guide and [Tool Guide](tools.md) with the new tool count and API version.

## Verification commands

```bash
bun run vitest run
bun run build
```

Use [`docs/api/v3-openapi-source.json`](../api/v3-openapi-source.json) as the contract source of truth when extending the server.
