# Tool Guide

This guide documents the NiftyPM MCP tool domains, common usage patterns, and examples. The README stays intentionally short; this file is the practical reference for day-to-day tool use.

## General conventions

- All 125 tools are prefixed with `niftypm_` and keep their snake_case input parameter names.
- Tool arguments are validated with Zod schemas before API requests are sent.
- **NiftyPM API v3 default:** 101 tools (99 migrated tools plus 2 existing v3 document reads) call `https://openapi.niftypm.com/api/v3` and return v3 camelCase records. `niftypm_refresh_token` calls unversioned `POST /oauth/token`, and 23 legacy-only tools without a v3 counterpart stay on legacy `/api/v1.0` (17 tools, stopping 1 September 2027) or `/api/v2.0/folders` (6 tools).
- **Cursor pagination:** Migrated list tools return `{ data, hasMore, nextCursor }` and accept `limit` (1 to 200, default 50) and `cursor` (from `nextCursor`). Passing a non-zero `offset` returns an error directing callers to use `cursor`.
- **Optimistic concurrency:** Migrated update tools accept optional `expected_updated_at` (mapped to `expectedUpdatedAt`). If the record changed after that timestamp, v3 returns `409 stale_write`.
- **Idempotency and error handling:** Every v3 `POST` sends a UUID `Idempotency-Key` header and retries once on network failure or `500`/`502`/`503`/`504`. v3 errors parse RFC 7807 problem details (`status`, `code`, `title`, and `detail` truncated to 300 characters). On `429`, tools report the `Retry-After` or `retryAfter` wait without retrying; multi-call tools stop at the first `429` and return per-item `succeeded` and `failed` results.
- Project work usually flows through: project -> task group/status -> task -> subtasks, checklists, comments, labels, fields, documents.

## Quick examples

### List projects with cursor pagination

```json
{
  "tool": "niftypm_list_projects",
  "arguments": {
    "limit": 50,
    "cursor": "next_cursor_from_previous_page"
  }
}
```

### Update a task with a stale-write guard

```json
{
  "tool": "niftypm_update_task",
  "arguments": {
    "task_id": "task_id_here",
    "name": "Finalise fellowship report",
    "expected_updated_at": "2026-12-03T18:00:00.000Z"
  }
}
```

### Create a task in a task group

```json
{
  "tool": "niftypm_create_task",
  "arguments": {
    "name": "Prepare fellowship report",
    "task_group_id": "task_group_id_here",
    "description": "Draft the report outline and collect evidence."
  }
}
```

### Create related subtasks under a parent task

Use `task_id` to create a subtask. The child task still belongs to a task group, but NiftyPM links it to the parent.

```json
{
  "tool": "niftypm_create_task",
  "arguments": {
    "name": "Collect reviewer feedback",
    "task_group_id": "task_group_id_here",
    "task_id": "parent_task_id_here",
    "description": "Related work tracked as a subtask."
  }
}
```

### Refresh the access token manually

```json
{
  "tool": "niftypm_refresh_token",
  "arguments": {
    "refresh_token": "your_refresh_token"
  }
}
```

The main client also auto-refreshes access tokens in memory when an API call returns `401`.

### Upload a file with Base64 content

`niftypm_upload_files` accepts file content as Base64 so uploads work in both local Node and Cloudflare Worker runtimes.

```json
{
  "tool": "niftypm_upload_files",
  "arguments": {
    "project_id": "project_id_here",
    "task_id": "task_id_here",
    "files": [
      {
        "filename": "notes.txt",
        "mime_type": "text/plain",
        "content_base64": "SGVsbG8gZnJvbSBOaWZ0eVBN"
      }
    ]
  }
}
```

## Domains

### Apps

Legacy `/api/v1.0` only (no v3 counterpart; stops on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_apps` | List all installed applications. |
| `niftypm_get_app` | Get a specific app by ID. |

### Authentication

Calls the unversioned `POST /oauth/token` endpoint.

| Tool | Purpose |
| --- | --- |
| `niftypm_refresh_token` | Refresh the authentication token. |

### Chat

Uses NiftyPM API v3 (`/api/v3/chats`).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_chats` | List all chat conversations. |
| `niftypm_get_chat` | Get a specific chat conversation by ID. |

### Checklists

Uses public NiftyPM API v3 (`/api/v3/checklists` and `/api/v3/checklist-items`) with your standard API token or OAuth fallback. No separate browser team token is required after v3 cut-over. `niftypm_get_checklist` performs two reads (checklist plus items filtered by `checklistId[eq]`), and `niftypm_create_checklist_items` sends one `POST` per item with per-item reporting.

| Tool | Purpose |
| --- | --- |
| `niftypm_create_checklist` | Create a checklist on a task. |
| `niftypm_get_checklist` | Get a checklist by ID, including its items. |
| `niftypm_update_checklist` | Rename a checklist. |
| `niftypm_delete_checklist` | Delete a checklist and all its items. |
| `niftypm_create_checklist_items` | Add one or more items to a checklist (one v3 `POST` per item). |
| `niftypm_update_checklist_item` | Rename a checklist item. |
| `niftypm_toggle_checklist_item` | Toggle the completion status of a checklist item. |
| `niftypm_delete_checklist_item` | Delete a single checklist item. |

### Documents

Eight document tools use NiftyPM API v3 (`/api/v3/documents`):

- `niftypm_get_document`: `GET /api/v3/documents/{id}` returns camelCase v3 metadata and accepts an optional `expand` array (`project`, `author`, `parentDocument`, `deletedBy`, `createdByActor`, `updatedByActor`, `labels`).
- `niftypm_get_document_content`: `GET /api/v3/documents/{id}/content` returns the Markdown body with `format`, `content`, `truncated`, `byteSize`, and `lossy`. Check `truncated` for incomplete content and `lossy` for formatting loss.
- Both read tools require `document_id` matching `^[0-9A-Za-z_!]+$` (hyphens are rejected).
- `niftypm_create_document`: `POST /api/v3/documents` accepts Markdown text in `content`.
- `niftypm_update_document`: updates metadata (`name`/`title`, `description`, `locked`, `archived`, optional `expected_updated_at`) via `PATCH /api/v3/documents/{id}` and updates body text via `POST /api/v3/documents/{id}/edit-text` (`find` and `replace`) or `POST /api/v3/documents/{id}/append` (`content`).
- `niftypm_list_documents`, `niftypm_delete_document`, `niftypm_add_document_labels`, and `niftypm_remove_document_labels` also call `/api/v3/documents`.

Six document tools have no v3 counterpart and remain on legacy `/api/v1.0` (stopping on 1 September 2027): `niftypm_move_document`, `niftypm_create_personal_document`, `niftypm_get_personal_documents`, `niftypm_add_document_members`, `niftypm_remove_document_members`, and `niftypm_change_document`. Legacy `niftypm_create_personal_document` retains its optional JSON object `content` schema, and `niftypm_change_document` retains its string contract.

| Tool | API | Purpose |
| --- | --- | --- |
| `niftypm_list_documents` | v3 | List documents in a project (cursor-paginated). |
| `niftypm_get_document` | v3 | Get v3 document metadata by ID, with optional relation expansion. |
| `niftypm_get_document_content` | v3 | Read the Markdown body with truncation and formatting-loss flags. |
| `niftypm_create_document` | v3 | Create a document in a project with Markdown `content`. |
| `niftypm_update_document` | v3 | Update metadata (`PATCH`), edit text (`find`/`replace`), or append Markdown `content`. |
| `niftypm_delete_document` | v3 | Delete a document. |
| `niftypm_add_document_labels` | v3 | Add labels to a document. |
| `niftypm_remove_document_labels` | v3 | Remove labels from a document. |
| `niftypm_move_document` | v1.0 | Move a document to another project (legacy; `projectId` is immutable on v3). |
| `niftypm_create_personal_document` | v1.0 | Create a personal document (legacy). |
| `niftypm_get_personal_documents` | v1.0 | List personal documents (legacy). |
| `niftypm_add_document_members` | v1.0 | Add members to a document (legacy). |
| `niftypm_remove_document_members` | v1.0 | Remove members from a document (legacy). |
| `niftypm_change_document` | v1.0 | Create a new version of a document (legacy). |

#### Read metadata with related records

Replace `document_id_here` with the document ID.

```json
{
  "tool": "niftypm_get_document",
  "arguments": {
    "document_id": "document_id_here",
    "expand": ["project", "author", "labels"]
  }
}
```

#### Read the document body

```json
{
  "tool": "niftypm_get_document_content",
  "arguments": {
    "document_id": "document_id_here"
  }
}
```

For legacy `403` responses, follow [TDR-001](../tdr/001-legacy-document-read-403.md).

### Fields

Uses NiftyPM API v3 (`/api/v3/custom-fields`).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_custom_fields` | List custom field definitions. |
| `niftypm_get_custom_field` | Get a custom field definition by ID. |

### Files

Seven tools use NiftyPM API v3 (`/api/v3/files`; `niftypm_upload_files` sends one Base64 `POST /api/v3/files/create-from-content` per file). `niftypm_copy_file` stays on legacy `/api/v1.0` (stops on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_upload_files` | Upload one or more files with Base64-encoded content (one v3 request per file). |
| `niftypm_list_files` | List files in a project or task. |
| `niftypm_get_file` | Get a file by ID. |
| `niftypm_delete_file` | Delete a file. |
| `niftypm_update_file` | Update file metadata such as folder or annotation task. |
| `niftypm_copy_file` | Copy a file to another project (legacy v1.0). |
| `niftypm_add_file_labels` | Add labels to a file. |
| `niftypm_remove_file_labels` | Remove labels from a file. |

### Folders

All 6 folder tools remain on legacy `/api/v2.0/folders` because v3 `/project-folders` groups projects rather than in-project file trees.

| Tool | Purpose |
| --- | --- |
| `niftypm_get_folder` | Get the root folder structure. |
| `niftypm_create_folder` | Create a folder. |
| `niftypm_get_folder_by_id` | Get a folder by ID. |
| `niftypm_get_folder_children` | List a folder's children. |
| `niftypm_update_folder` | Update a folder. |
| `niftypm_delete_folder` | Delete a folder. |

### Invite links

Legacy `/api/v1.0` only (no v3 counterpart; stops on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_invite_links` | List active invite links. |

### Labels

Uses NiftyPM API v3 (`/api/v3/labels`).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_labels` | List labels or tags. |
| `niftypm_get_label` | Get a label by ID. |
| `niftypm_create_label` | Create a label or tag. |
| `niftypm_update_label` | Update a label. |
| `niftypm_delete_label` | Delete a label. |

### Members

Uses NiftyPM API v3 (`/api/v3/members`, cursor-paginated).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_members` | List team members (cursor-paginated). |
| `niftypm_get_member` | Get a team member by ID. |

### Messages

Five tools use NiftyPM API v3 (`/api/v3/messages`). `niftypm_mark_message_seen` and `niftypm_mark_message_heard` remain on legacy `/api/v1.0` (stop on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_messages` | List messages in a chat or discussion. |
| `niftypm_get_message` | Get a message by ID. |
| `niftypm_create_message` | Create a message. |
| `niftypm_update_message` | Update a message. |
| `niftypm_delete_message` | Delete a message. |
| `niftypm_mark_message_seen` | Mark a message as seen (legacy v1.0). |
| `niftypm_mark_message_heard` | Mark a message as heard (legacy v1.0). |

### Milestones

Eight tools use NiftyPM API v3 (`/api/v3/lists` and `/api/v3/tasks`). `is_list` maps to inverted `isMilestone[eq]`, and `niftypm_tie_milestone_tasks` / `niftypm_untie_milestone_tasks` patch each task individually with per-item results. `niftypm_move_milestone` remains on legacy `/api/v1.0` (stops on 1 September 2027) because `projectId` is immutable on v3.

| Tool | Purpose |
| --- | --- |
| `niftypm_list_milestones` | List milestones in a project. |
| `niftypm_get_milestone` | Get a milestone by ID. |
| `niftypm_create_milestone` | Create a milestone. Set `start_date` and `end_date`; the roadmap shows a milestone only when both are set. `due_date` is a deprecated alias for `end_date`. |
| `niftypm_update_milestone` | Update a milestone. Accepts `start_date`, `end_date`, `expected_updated_at`, and the deprecated `due_date` alias. |
| `niftypm_delete_milestone` | Delete a milestone. |
| `niftypm_archive_milestone` | Archive a milestone. |
| `niftypm_move_milestone` | Move a milestone to another project (legacy v1.0). |
| `niftypm_tie_milestone_tasks` | Add tasks to a milestone (per-item v3 `PATCH`). |
| `niftypm_untie_milestone_tasks` | Remove tasks from a milestone (per-item v3 `PATCH`). |

### Projects

Nine tools use NiftyPM API v3 (`/api/v3/projects`). `niftypm_create_project` sends a JSON payload (`subteam_id` maps to `portfolioId`), and `niftypm_update_project_field` uses a read-merge-patch on `customFields` so omitted custom fields are preserved. `niftypm_start_project` and `niftypm_add_project_field` remain on legacy `/api/v1.0` (stop on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_projects` | List accessible projects. |
| `niftypm_create_project` | Create a project. |
| `niftypm_get_project` | Get a project by ID. |
| `niftypm_update_project` | Update a project. |
| `niftypm_delete_project` | Delete a project. |
| `niftypm_invite_to_project` | Invite a user to a project. |
| `niftypm_leave_project` | Leave a project (`GET /members/me` then remove). |
| `niftypm_start_project` | Start or activate a project (legacy v1.0). |
| `niftypm_add_project_field` | Add a custom field definition to a project (legacy v1.0). |
| `niftypm_get_project_fields` | Get custom fields for a project (`?expand=customFields`). |
| `niftypm_update_project_field` | Update a project custom field value (read-merge-patch). |

### Subteams / portfolios

Uses NiftyPM API v3 (`/api/v3/portfolios`). Tool names keep `subteam` for backwards compatibility.

| Tool | Purpose |
| --- | --- |
| `niftypm_list_subteams` | List subteams or portfolios. |
| `niftypm_get_subteam` | Get a subteam by ID. |
| `niftypm_create_subteam` | Create a subteam. |
| `niftypm_update_subteam` | Update a subteam. |
| `niftypm_delete_subteam` | Delete a subteam. |
| `niftypm_add_subteam_members` | Add members to a subteam or portfolio. |
| `niftypm_remove_subteam_members` | Remove members from a subteam or portfolio. |
| `niftypm_leave_subteam` | Leave a subteam or portfolio (`GET /members/me` then remove). |

### Task groups

Uses NiftyPM API v3 (`/api/v3/statuses`). `niftypm_move_taskgroup_tasks` lists tasks in the source status and patches each task to the target status with per-item results.

| Tool | Purpose |
| --- | --- |
| `niftypm_list_taskgroups` | List task groups (statuses). |
| `niftypm_get_taskgroup` | Get a task group by ID. |
| `niftypm_create_taskgroup` | Create a task group. |
| `niftypm_update_taskgroup` | Update a task group. |
| `niftypm_delete_taskgroup` | Delete a task group. |
| `niftypm_move_taskgroup_tasks` | Move all tasks between groups (per-item v3 `PATCH`). |
| `niftypm_assign_taskgroup_members` | Set assignees for all tasks in a group. |
| `niftypm_unassign_taskgroup_members` | Remove assignees from all tasks in a group. |

### Tasks

Twenty-two tools use NiftyPM API v3 (`/api/v3/tasks`). Key v3 behaviours:

- `niftypm_list_tasks` returns subtasks alongside parent tasks and rejects unsupported legacy filters (`include_subtasks`, `meeting_id`, `completed_by`, `include_archived`, `order`, `from`, `to`).
- `niftypm_update_task` rejects `assignees` on `PATCH` to avoid replacing the whole set; use `niftypm_assign_task` and `niftypm_unassign_task` instead.
- `niftypm_add_task_field` and `niftypm_update_task_field` perform a read-merge-patch via `?expand=customFields` so omitted custom fields are not cleared.
- `niftypm_move_task` reads neighbour tasks to compute fractional `order`. `niftypm_delete_tasks` and `niftypm_move_tasks` run per-item requests and stop at the first `429`.
- `niftypm_clone_task` remains on legacy `/api/v1.0` (stops on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_tasks` | List tasks with v3 filters and cursor pagination. |
| `niftypm_get_task` | Get a task by ID. |
| `niftypm_create_task` | Create a task or subtask. |
| `niftypm_update_task` | Update a task (accepts optional `expected_updated_at`). |
| `niftypm_delete_task` | Soft-delete a task. |
| `niftypm_delete_tasks` | Delete multiple tasks (per-item v3 `DELETE`). |
| `niftypm_complete_task` | Mark a task complete (`PATCH { completed }`). |
| `niftypm_archive_task` | Archive a task (`PATCH { archived }`). |
| `niftypm_get_personal_tasks` | List personal tasks (`scope=personal`). |
| `niftypm_create_personal_task` | Create a personal task. |
| `niftypm_link_task` | Link a task to another task (`/connected-tasks`). |
| `niftypm_update_task_milestone` | Update a task milestone (`PATCH { listId }`). |
| `niftypm_move_task` | Move a task to another group or order position. |
| `niftypm_move_tasks` | Move multiple tasks (per-item v3 `PATCH`). |
| `niftypm_assign_task` | Add assignees to a task. |
| `niftypm_unassign_task` | Remove assignees from a task. |
| `niftypm_add_task_labels` | Add labels to a task. |
| `niftypm_remove_task_labels` | Remove labels from a task. |
| `niftypm_add_task_field` | Add a task custom field value (read-merge-patch). |
| `niftypm_get_task_fields` | Get task custom fields (`?expand=customFields`). |
| `niftypm_update_task_field` | Update a task custom field value (read-merge-patch). |
| `niftypm_attach_task_document` | Attach a document to a task. |
| `niftypm_clone_task` | Clone or copy a task (legacy v1.0). |

### Templates

Legacy `/api/v1.0` only (no v3 counterpart; stops on 1 September 2027).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_templates` | List project templates. |

### Time tracking

Uses NiftyPM API v3 (`/api/v3/time-entries`). `niftypm_get_time_duration` paginates all matching entries and sums duration server-side.

| Tool | Purpose |
| --- | --- |
| `niftypm_get_time_report` | Get a time tracking report (cursor-paginated). |
| `niftypm_get_time_duration` | Get total tracked time duration. |

### Users

Uses NiftyPM API v3 (`GET /api/v3/members/me`, returning the authenticated team member record).

| Tool | Purpose |
| --- | --- |
| `niftypm_get_current_user` | Get the authenticated member profile. |

### Webhooks

Uses NiftyPM API v3 (`/api/v3/webhooks`; `app_id` is no longer required on `niftypm_list_webhooks`).

| Tool | Purpose |
| --- | --- |
| `niftypm_list_webhooks` | List webhooks. |
| `niftypm_create_webhook` | Create a webhook (`name`, `url`, `events`). |
| `niftypm_update_webhook` | Update a webhook. |
| `niftypm_delete_webhook` | Delete a webhook. |

## Notes

- For related tasks, prefer subtasks by passing the parent task ID as `task_id` to `niftypm_create_task`.
- For project work, create or locate a task group before creating tasks.
- For local OpenCode use, file-based secrets are recommended to avoid token truncation.
