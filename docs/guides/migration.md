# Migration Guide

This guide covers upgrading to **version 3.0.0** (NiftyPM API v3 default) from `2.x` releases. See [ADR-002](../adr/002-migrate-to-niftypm-api-v3.md) for the architectural record and full endpoint mapping.

## Summary

NiftyPM stops serving `/api/v1.0` on **1 September 2027**. Release `3.0.0` moves the server to NiftyPM API v3 by default:

- **101 tools on `/api/v3`:** 99 newly migrated tools (79 single-call and 20 multi-call or reshaped) plus the 2 existing v3 document reads (`niftypm_get_document`, `niftypm_get_document_content`).
- **1 unversioned OAuth helper:** `niftypm_refresh_token` (`POST /oauth/token`).
- **23 legacy-only tools:** 17 tools remain on legacy `/api/v1.0` (stopping 1 September 2027) and 6 folder tools remain on legacy `/api/v2.0/folders` because v3 has no counterpart. Each legacy tool description notes the retirement date.
- **Local mirror sync:** `niftypm-mcp init`, `niftypm-mcp sync`, and opted-in auto-sync fetch from v3 while keeping the existing mirror JSON file format unchanged.

Every MCP tool name and snake_case input parameter name remains unchanged. Existing prompts and tool calls keep their input keys, while response shapes and pagination change.

## Breaking changes in 3.0.0

### 1. v3 camelCase responses and list envelopes

Migrated tools return upstream v3 records with camelCase keys (for example `projectId`, `statusId`, `listId`, `parentTaskId`, `storyPoints`, `dueAt`, `updatedAt`). Migrated list tools return:

```json
{
  "data": [],
  "hasMore": false,
  "nextCursor": null
}
```

Update any script, agent skill, or parser that reads legacy snake_case response keys or legacy `{ items }` / `{ tasks }` wrappers.

### 2. Cursor pagination replaces `offset`

NiftyPM API v3 does not support offset pagination. Migrated list tools accept:

- `limit`: integer from `1` to `200` (v3 default `50`).
- `cursor`: opaque cursor string from the previous page's `nextCursor`.

Passing a non-zero `offset` throws a validation error directing callers to use `cursor`.

### 3. Unsupported legacy inputs fail explicitly

Inputs that have no v3 equivalent are no longer accepted silently. For example:

- `niftypm_list_tasks` rejects `include_subtasks`, `meeting_id`, `completed_by`, `include_archived`, `order`, `from`, and `to` with an error naming each supplied key. Use `archived`, `sort`, and field-specific date filters (`completed_from`, `completed_to`, `archived_from`, `archived_to`) instead. Note that v3 task lists always return subtasks alongside parent tasks.
- `niftypm_update_task` rejects `assignees` on `PATCH` to prevent accidental whole-set replacement. Use `niftypm_assign_task` and `niftypm_unassign_task` instead.

### 4. Document writes use Markdown and v3 edit operations

- `niftypm_create_document` accepts Markdown text in `content` instead of a legacy JSON document object.
- `niftypm_update_document` updates metadata (`name`, `description`, `locked`, `archived`) via `PATCH /api/v3/documents/{id}` and updates body text via `POST /api/v3/documents/{id}/edit-text` (`find` and `replace`) or `POST /api/v3/documents/{id}/append` (`content`).
- Legacy v1.0 tools (`niftypm_create_personal_document`, `niftypm_change_document`) retain their legacy contracts.

### 5. Checklist credentials: remove legacy team token after cut-over

All 8 checklist tools now call public v3 `/api/v3/checklists` and `/api/v3/checklist-items` using your standard API token (`NIFTYPM_API_TOKEN`) or OAuth fallback. They no longer call the private `api.niftypm.com` host or require a 90-day browser team token.

Migration steps for the legacy team token:

1. Confirm your `NIFTYPM_API_TOKEN` has full access (or custom scopes including `checklists:write` and `checklist-items:write`).
2. Keep `.secrets/team_token` on disk until your live checklist write check succeeds (so you can roll back cleanly if a scope is missing).
3. Once verified on `3.0.0`, remove `NIFTYPM_TEAM_TOKEN` from `.env` and delete `.secrets/team_token`.

## New v3 features to adopt

- **Optimistic concurrency (`expected_updated_at`):** Pass the record's `updatedAt` timestamp as `expected_updated_at` on update tools. If another writer modified the record first, v3 returns `409 stale_write`.
- **Automatic idempotent creates:** Every v3 `POST` sends a UUID `Idempotency-Key` header and retries once with the same key on network error or `500`/`502`/`503`/`504`.
- **RFC 7807 error diagnostics:** v3 errors include `status`, `code`, `title`, and `detail` (truncated to 300 characters) without exposing headers or tokens.
- **Rate-limit (`429`) reporting without retry:** When rate-limited, the server reports the `Retry-After` or `retryAfter` wait duration immediately without retrying. Multi-call tools (`niftypm_delete_tasks`, `niftypm_move_tasks`, `niftypm_move_taskgroup_tasks`, `niftypm_tie_milestone_tasks`, `niftypm_untie_milestone_tasks`, `niftypm_create_checklist_items`, `niftypm_upload_files`) stop at the first `429` and return per-item `succeeded` and `failed` outcomes.

## Upgrade steps

1. **Stop running MCP server processes** before updating so older processes do not write stale local mirrors.
2. **Verify your credential:** Prefer a personal access token (`NIFTYPM_API_TOKEN` in `.env` or `.secrets/api_token`). OAuth credentials (`NIFTYPM_CLIENT_ID`, `NIFTYPM_CLIENT_SECRET`, `NIFTYPM_ACCESS_TOKEN`, `NIFTYPM_REFRESH_TOKEN`) remain supported as a fallback.
3. **Install, test, and build:**

```bash
bun install
bun run vitest run
bun run build
```

4. **Update agent skills:** Re-copy `SKILLS/s-niftypm/` to your AI client's skills directory so agents expect v3 camelCase responses and cursor pagination.
5. **Run read and write smoke checks:**

Read-only check:

```json
{
  "tool": "niftypm_get_current_user",
  "arguments": {}
}
```

List check with cursor limit:

```json
{
  "tool": "niftypm_list_tasks",
  "arguments": { "limit": 5 }
}
```

For a write-path smoke check, create a temporary personal task (or scratch checklist and item on a scratch task), update it, and delete it afterwards. Confirm `2xx` responses before removing `.secrets/team_token`.

## Cut-over schedule and rollback

- **Target cut-over:** 31 March 2027
- **Latest acceptable cut-over:** 1 June 2027
- **Legacy v1.0 sunset:** 1 September 2027
- **Legacy-only tools follow-up:** Before 1 August 2027, a follow-up change will decide the future of the 23 legacy-only tools.

**Rollback:** Before 1 September 2027, you can roll back to `2.x` by reverting the `3.0.0` release commit and restarting your MCP client. Retain `.secrets/team_token` until after the live checklist write check succeeds if you need legacy checklist writes during a rollback.
