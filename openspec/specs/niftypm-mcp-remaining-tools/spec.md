# NiftyPM MCP Remaining Tools Specification

## Purpose

Complete NiftyPM MCP tool coverage for authenticated OpenAPI operations not
implemented by the prior expansion change, including file uploads, file
metadata and label operations, message heard state, milestone task association,
subteam membership operations, and bulk task deletion.

## Requirements

### Requirement: File Upload Support

The MCP server SHALL provide a `niftypm_upload_files` tool that uploads one or more files to a NiftyPM project, task, document, message, or folder via `POST /api/v3/files/create-from-content` using base64 JSON payloads (one v3 request per file, reporting per-item results and stopping at the first `429`).

#### Scenario: Upload files to a task

- **WHEN** the user calls `niftypm_upload_files` with base64 file content and a target `task_id` (or `project_id`, `doc_id`, `message_id`, `folder_id`)
- **THEN** the MCP server SHALL send one `POST /api/v3/files/create-from-content` request per file with `name`, `contentBase64`, and the mapped target IDs
- **AND** the response SHALL report each uploaded file and any failures

#### Scenario: Missing required target

- **WHEN** the user calls `niftypm_upload_files` without any of the required target identifiers
- **THEN** the MCP server SHALL reject the request with a validation error before calling the API

### Requirement: File Update Support

The MCP server SHALL provide a `niftypm_update_file` tool that updates file metadata via `PATCH /api/v3/files/{file_id}`, supporting `name`, `folder_id` (mapped to `folderId`), and optional `expected_updated_at` (mapped to `expectedUpdatedAt`). Legacy `folder_stack` and `annotations_task_id` inputs SHALL be rejected with an error naming the parameter.

#### Scenario: Move a file to a folder

- **WHEN** the user calls `niftypm_update_file` with a valid `file_id` and a `folder_id`
- **THEN** the MCP server SHALL send `PATCH /api/v3/files/{file_id}` with `{ folderId }`
- **AND** the response SHALL include the updated file record

### Requirement: File Label Management

The MCP server SHALL provide `niftypm_add_file_labels` and `niftypm_remove_file_labels` tools that add or remove labels on a file via `POST /api/v3/files/{file_id}/labels` and `POST /api/v3/files/{file_id}/labels/remove` respectively, sending `{ ids }` in the request body.

#### Scenario: Add labels to a file

- **WHEN** the user calls `niftypm_add_file_labels` with a valid `file_id` and a non-empty `labels` array
- **THEN** the MCP server SHALL send `POST /api/v3/files/{file_id}/labels` with `{ ids: labels }`

#### Scenario: Remove labels from a file

- **WHEN** the user calls `niftypm_remove_file_labels` with a valid `file_id` and a `labels` array
- **THEN** the MCP server SHALL send `POST /api/v3/files/{file_id}/labels/remove` with `{ ids: labels }`

### Requirement: Mark Message Heard

The MCP server SHALL provide a `niftypm_mark_message_heard` tool that marks a
message as heard via `POST /api/v1.0/messages/{message_id}/hear`.

#### Scenario: Mark a message as heard

- **WHEN** the user calls `niftypm_mark_message_heard` with a valid `message_id`
- **THEN** the MCP server SHALL mark the message as heard
- **AND** the response SHALL confirm the operation

### Requirement: Move Milestone to Project

The MCP server SHALL provide a `niftypm_move_milestone` tool that moves a
milestone to another project via
`PUT /api/v1.0/milestones/{milestone_id}/move_to_project`, sending the target
`project_id` in the request body.

#### Scenario: Move a milestone

- **WHEN** the user calls `niftypm_move_milestone` with a valid `milestone_id`
  and target `project_id`
- **THEN** the MCP server SHALL move the milestone to the specified project
- **AND** the response SHALL confirm the move

### Requirement: Milestone Task Association

The MCP server SHALL provide `niftypm_tie_milestone_tasks` and `niftypm_untie_milestone_tasks` tools that associate or dissociate tasks with a milestone/list via per-task `PATCH /api/v3/tasks/{task_id}` calls setting `listId` to `milestone_id` or `null`, reporting per-item results and stopping at the first `429`.

#### Scenario: Tie tasks to a milestone

- **WHEN** the user calls `niftypm_tie_milestone_tasks` with a valid `milestone_id` and a non-empty `task_ids` array
- **THEN** the MCP server SHALL send `PATCH /api/v3/tasks/{task_id}` with `{ listId: milestone_id }` for each task and report each outcome

#### Scenario: Untie tasks from a milestone

- **WHEN** the user calls `niftypm_untie_milestone_tasks` with a valid `milestone_id` and a `task_ids` array
- **THEN** the MCP server SHALL send `PATCH /api/v3/tasks/{task_id}` with `{ listId: null }` for each task and report each outcome

### Requirement: Subteam Member Management

The MCP server SHALL provide `niftypm_add_subteam_members` and `niftypm_remove_subteam_members` tools that add or remove members on a portfolio via `POST /api/v3/portfolios/{subteam_id}/members` and `POST /api/v3/portfolios/{subteam_id}/members/remove` respectively, sending `{ ids: members_ids }` in the request body.

#### Scenario: Add members to a subteam

- **WHEN** the user calls `niftypm_add_subteam_members` with a valid `subteam_id` and a non-empty `members_ids` array
- **THEN** the MCP server SHALL send `POST /api/v3/portfolios/{subteam_id}/members` with `{ ids: members_ids }`

#### Scenario: Remove members from a subteam

- **WHEN** the user calls `niftypm_remove_subteam_members` with a valid `subteam_id` and a `members_ids` array
- **THEN** the MCP server SHALL send `POST /api/v3/portfolios/{subteam_id}/members/remove` with `{ ids: members_ids }`

### Requirement: Leave Subteam

The MCP server SHALL provide a `niftypm_leave_subteam` tool that resolves the authenticated member via `GET /api/v3/members/me` and removes them from the portfolio via `POST /api/v3/portfolios/{subteam_id}/members/remove` with `{ ids: [me.id] }`.

#### Scenario: Leave a subteam

- **WHEN** the user calls `niftypm_leave_subteam` with a valid `subteam_id`
- **THEN** the MCP server SHALL read `GET /api/v3/members/me` and send `POST /api/v3/portfolios/{subteam_id}/members/remove` with `{ ids: [me.id] }`

### Requirement: Bulk Task Deletion

The MCP server SHALL provide a `niftypm_delete_tasks` tool that deletes each specified task via `DELETE /api/v3/tasks/{task_id}`, reporting succeeded and failed items and stopping at the first `429`.

#### Scenario: Delete multiple tasks

- **WHEN** the user calls `niftypm_delete_tasks` with a non-empty `task_ids` array
- **THEN** the MCP server SHALL send `DELETE /api/v3/tasks/{task_id}` for each task and report each outcome

#### Scenario: Empty task list rejected

- **WHEN** the user calls `niftypm_delete_tasks` with an empty `task_ids` array
- **THEN** the MCP server SHALL reject the request with a validation error before calling the API

### Requirement: Complete OpenAPI Tool Parity

The MCP server SHALL route every migrated tool to its NiftyPM API v3 operation under `/api/v3/...`, keep the 6 folder tools on `/api/v2.0/folders`, and keep only the 17 remaining legacy-only tools without a v3 counterpart on `/api/v1.0/...` (each carrying the sunset notice). `docs/guides/tools.md` SHALL document all 125 tools in their domain tables.

#### Scenario: Documentation reflects implemented tools

- **WHEN** a reviewer compares `docs/guides/tools.md` against the registered tool names
- **THEN** every registered `niftypm_*` tool SHALL appear in the guide

#### Scenario: Tool exposes all spec-defined query parameters

- **WHEN** a reviewer compares a tool's Zod parameter schema against the OpenAPI operation's parameters list
- **THEN** every supported query parameter SHALL be mapped to its v3 query key and unsupported legacy-only parameters SHALL be rejected with an error naming them

#### Scenario: Tool uses the spec-defined HTTP method

- **WHEN** a reviewer inspects a tool's `execute` body
- **THEN** migrated tools SHALL use the v3 HTTP verb (`v3Get` / `v3Post` / `v3Patch` / `v3Delete` / `v3List` / `v3ListAll`) matching OpenAPI v3

#### Scenario: Tool targets the spec-documented API version

- **WHEN** a reviewer inspects a tool's URL template
- **THEN** migrated tools SHALL target `/api/v3/...`, folder tools SHALL target `/api/v2.0/folders`, and only the 17 remaining legacy-only tools SHALL target `/api/v1.0/...`

#### Scenario: List tasks supports subtask inclusion

- **WHEN** a user calls `niftypm_list_tasks` on v3
- **THEN** subtasks SHALL be returned alongside parent tasks automatically without an `include_subtasks` flag
- **AND** passing the legacy `include_subtasks` parameter SHALL return an error naming `include_subtasks`

#### Scenario: Folder tools target the v2 API

- **WHEN** a reviewer inspects any folder tool's URL template (`niftypm_create_folder`, `niftypm_get_folder`, `niftypm_get_folder_by_id`, `niftypm_get_folder_children`, `niftypm_update_folder`, `niftypm_delete_folder`)
- **THEN** the path prefix SHALL be `/api/v2.0/folders`
- **AND** SHALL NOT be `/api/v1.0/folders`

#### Scenario: Document and task attachment tools use PUT

- **WHEN** a reviewer inspects the `execute` body of `niftypm_move_document` and `niftypm_attach_task_document`
- **THEN** `niftypm_move_document` (legacy v1.0) SHALL continue calling `client.put("/api/v1.0/docs/{id}/move_to_project", ...)`
- **AND** `niftypm_attach_task_document` (migrated to v3) SHALL call `client.v3Post("/tasks/{id}/attach-document", { documentId })`

