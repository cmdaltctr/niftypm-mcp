# ADR-002: Migrate to NiftyPM API v3

- **Date:** 2026-12-03
- **Status:** Accepted
- **Deciders:** Project maintainer (decisions confirmed 2026-11-20)

## Context

NiftyPM has frozen its v1.0 REST API and will stop serving v1.0 requests on 1 September 2027. Of the 125 MCP tools in release 2.x, 122 called `/api/v1.0`, `/api/v2.0` (folders), or the private web-app API (`https://api.niftypm.com`). Only two document-read tools called v3 (ADR-001), and one OAuth helper (`niftypm_refresh_token`) called the unversioned `/oauth/token` endpoint. Without migration, most tools would fail when v1.0 stops.

NiftyPM API v3 runs on the same host (`https://openapi.niftypm.com/api/v3`) and accepts the same Bearer credential (personal access token `NIFTYPM_API_TOKEN` or OAuth access token). Compared with v1.0, v3 provides:

- Higher write throughput: 100 `PATCH` requests per minute per token (first bucket) compared with 50 `PUT` requests per minute on v1.0.
- `Idempotency-Key` support on `POST` requests with a 10-minute deduplication window.
- RFC 7807 problem-details errors with stable machine-readable `code` values and `retryAfter` hints.
- Public `/checklists` and `/checklist-items` endpoints, removing the dependency on the private `api.niftypm.com` host and its 90-day browser team token.

### Evidence and OpenAPI snapshots

- **Research baseline (20 November 2026):** OpenAPI 0.154.0 from https://developers.niftypm.com/docs/api/v3/0.154.0/nifty-v3-openapi.json (SHA-256 `08804f8ce2bcee9b3d657f176e8c864b0af7b8171828a1e3dce51870312afe7e`; 150 paths, 238 operations).
- **Implementation snapshot (downloaded 2026-12-03):** OpenAPI 0.185.0 (OpenAPI 3.1.0) from https://developers.niftypm.com/docs/api/v3/0.185.0/nifty-v3-openapi.json (SHA-256 `07a084719ab97e66f5619e726cb824d3fe2325dd2daafcae239c89b62597225f`; 171 paths, 259 operations), stored at `docs/api/v3-openapi-source.json`.
- **Official documentation evidence:**
  - Resource renames and v1 migration notes: https://developers.niftypm.com/docs/getting-started#migrating-from-v1
  - API versioning and v1.0 sunset (1 September 2027): https://developers.niftypm.com/docs/versioning
  - Rate limits: https://developers.niftypm.com/docs/rate-limits
  - Error codes (`rate_limited`, `stale_write`, `idempotency_key_reuse`, `idempotency_in_progress`): https://developers.niftypm.com/docs/errors
  - Checklists API: https://developers.niftypm.com/docs/api/v3/checklist
  - Checklist items API: https://developers.niftypm.com/docs/api/v3/checklistitem
- **Live read-only checklist probe (20 November 2026):** `GET /api/v3/checklists?limit=1` and `GET /api/v3/checklist-items?limit=1` both returned `200` with the existing API token and the standard v3 envelope (`data`, `hasMore`, `limit`, `nextCursor`, `total`). Item rows included `checklistId`, `completed`, `name`, and `order`. Write scopes (`checklists:write`, `checklist-items:write`) are verified during the operator-approved cut-over write check before removing the team-token code.

### Operator-confirmed scope (2026-11-20)

1. Migrated tools return v3 camelCase records and list envelopes, shipped as major release `3.0.0`.
2. The 23 tools without a v3 counterpart stay on v1.0 (17 tools) or v2.0 (6 folder tools) until a follow-up change before 1 September 2027.
3. The 6 folder tools remain on `/api/v2.0/folders`, accepting the risk that NiftyPM publishes no v2.0 sunset date.
4. `openspec/` change records are tracked in git on the migration branch.

## Decision

Migrate all 99 tools that have a v3 counterpart (79 single-call tools and 20 multi-call or reshaped tools) and all local mirror sync paths to NiftyPM API v3. Keep the 2 existing v3 document-read tools (ADR-001), the 1 unversioned OAuth refresh tool (`POST /oauth/token`), and the 23 legacy-only tools.

### Decision 1: One v3 request layer in the client

Add v3 methods directly inside `NiftyPMClient` alongside the legacy methods:

- `v3Get`, `v3Post`, `v3Patch`, `v3Delete`, and `v3List` build `/api/v3/...` paths on `config.baseUrl`.
- `v3List` reads a single page and returns `{ data, hasMore, nextCursor }`.
- `v3ListAll` follows `nextCursor` until `hasMore` is `false`. Only local mirror sync and multi-call tools use `v3ListAll`. It refuses empty pages that claim more rows and refuses repeated record IDs.
- Errors parse RFC 7807 problem-details JSON and format messages from `status`, `code`, `title`, and `detail` truncated to 300 characters. Headers and tokens are never included. Non-JSON error bodies fall back to HTTP status text.
- Successful v3 `PATCH` requests invoke the `onMutation` callback, matching `POST`, `PUT`, and `DELETE`.

### Decision 2: Keep v1.0 and v2.0 only where v3 has no counterpart

Retain legacy methods strictly for the 23 tools with no v3 endpoint:

- **v1.0 (17 tools):** `niftypm_list_apps`, `niftypm_get_app`, `niftypm_list_templates`, `niftypm_list_invite_links`, `niftypm_clone_task`, `niftypm_move_milestone`, `niftypm_move_document`, `niftypm_create_personal_document`, `niftypm_get_personal_documents`, `niftypm_add_document_members`, `niftypm_remove_document_members`, `niftypm_change_document`, `niftypm_copy_file`, `niftypm_mark_message_seen`, `niftypm_mark_message_heard`, `niftypm_start_project`, and `niftypm_add_project_field`.
- **v2.0 (6 tools):** `niftypm_get_folder`, `niftypm_create_folder`, `niftypm_get_folder_by_id`, `niftypm_get_folder_children`, `niftypm_update_folder`, and `niftypm_delete_folder` (v3 `/project-folders` groups projects rather than in-project file trees).

Append `"Uses the legacy v1.0 API, which stops on 1 September 2027."` to the description of each of these 23 tools so agents and users can see the retirement risk.

### Decision 3: Keep tool input names, map them inside each domain

Preserve every MCP tool name and every snake_case input parameter name so existing agents, prompts, and skills keep working without parameter rewrites. Each domain module converts snake_case tool arguments to v3 camelCase request bodies and query filters:

| Tool input | v3 field |
| --- | --- |
| `project_id` | `projectId` (body) or `projectId` / `projectId[eq]` (query) |
| `task_group_id` | `statusId` |
| `milestone_id` | `listId` |
| `task_id` (parent on create) | `parentTaskId` |
| `dependency` | `dependencyId` |
| `story_points` | `storyPoints` (number) |
| `due_date`, `start_date` | `dueAt`, `startAt` |
| `labels`, `assignees` (on create) | `labels`, `assignees` |
| `completed`, `archived` | `completed`, `archived` |
| `subteam_id` | portfolio `id` or `portfolioId` |
| `field_id` + value | `customFields` entry `{ customFieldId, value }` |

Any legacy input with no v3 counterpart (such as `include_subtasks`, `meeting_id`, `completed_by`, `include_archived`, `order`, `from`, or `to` on `niftypm_list_tasks`, or whole-set `assignees` on `niftypm_update_task`) raises a clear validation error naming the unsupported key before making a network request.

#### Custom fields read-merge-patch finding

Inspection of OpenAPI 0.185.0 (`components.schemas.taskUpdate.properties.customFields` and `components.schemas.projectUpdate.properties.customFields`) confirms the write contract:

> WRITE: include `customFields: [{ customFieldId, value }]` in the create/update body to set values (each one is checked against its field definition before the write commits; value is always a string; a person field takes comma-separated team member ids; max 50 entries per request; `""` clears).

The schema does not guarantee merge-only behaviour for omitted entries. Sending a single custom field on `PATCH` risks clearing other custom fields on the record. Therefore, `niftypm_add_task_field`, `niftypm_update_task_field`, and `niftypm_update_project_field` perform a read-merge-patch sequence: read existing values via `GET ...?expand=customFields`, merge `{ customFieldId, value: String(value) }`, and send the merged `customFields` array on `PATCH`.

### Decision 4: Return the v3 record shape

Migrated tools return upstream v3 records with camelCase keys unchanged, and migrated list tools return `{ data, hasMore, nextCursor }`. Unknown keys added by NiftyPM pass through without strict validation. This follows the ADR-001 precedent set for document reads and constitutes a breaking change released as major version `3.0.0`.

Update tools also accept an optional `expected_updated_at` input (mapped to `expectedUpdatedAt`). If the record changed after that timestamp, v3 returns `409 stale_write`, which surfaces directly through Decision 1.

### Decision 5: Cursor replaces offset on list tools

NiftyPM API v3 removes offset pagination. Migrated list tools keep `limit` (integer 1 to 200, v3 default 50) and accept an optional `cursor` token from the previous page's `nextCursor`. Supplying a non-zero `offset` throws an explicit error directing callers to use `cursor`.

### Decision 6: Idempotency keys on every v3 create

Every v3 `POST` request includes an `Idempotency-Key` header containing a random UUID (`crypto.randomUUID()`), generated once per tool-level request. If `fetch` fails with a network error or receives a transient `500`, `502`, `503`, or `504` response, the client retries once with the same `Idempotency-Key`. NiftyPM deduplicates the retry for 10 minutes and returns the original result. Conflict responses (`idempotency_in_progress`, `idempotency_key_reuse`) surface through Decision 1.

### Decision 7: Report `429` with the wait, do not retry

NiftyPM blocks tokens for 10 to 60 minutes after a rate limit is exceeded, so retrying within a single tool call wastes time and stalls MCP clients. On `429`, the client sends no retry and throws an error containing the wait duration from the `Retry-After` header or the RFC 7807 `retryAfter` field.

Per-token v3 rate limits used for planning:

| Method | v1.0 | v3 |
| --- | --- | --- |
| `GET` | 1,000 per 5 minutes | 3,000 per 5 minutes |
| `POST` | 50 per minute | 200 per minute (500 and 200 buckets) |
| `PUT` / `PATCH` | 50 per minute | 100 per minute (100 and 200 buckets) |
| `DELETE` | 10 per minute | 200 per 10 minutes, plus 200 per 10 minutes per IP |

Although prose on the rate-limits page mentions 200 `PATCH` per minute, the bucket table lists a first bucket of 100; operations plan for 100 per minute. Multi-call tools (`niftypm_delete_tasks`, `niftypm_move_tasks`, `niftypm_move_taskgroup_tasks`, `niftypm_tie_milestone_tasks`, `niftypm_untie_milestone_tasks`, `niftypm_create_checklist_items`, `niftypm_upload_files`) execute sequentially, stop at the first `429`, and return per-item `succeeded` and `failed` results with `rateLimited: true`.

### Decision 8: Checklists move to v3, the team token goes

All 8 checklist tools move from the private `https://api.niftypm.com` API to public v3 `/api/v3/checklists` and `/api/v3/checklist-items` using the standard Bearer token:

- `niftypm_create_checklist_items` sends one `POST /api/v3/checklist-items` per item (each with `checklistId`).
- `niftypm_get_checklist` performs two reads: `GET /api/v3/checklists/{id}` followed by `GET /api/v3/checklist-items?checklistId[eq]={id}`.
- After the operator-approved write check passes on a scratch task, remove `internalBaseUrl`, the `internal*` client methods, `NIFTYPM_TEAM_TOKEN`, and `.secrets/team_token` file loading from `src/config.ts` and `src/client.ts`.
- If the write check fails with `403`, issue a personal access token with the required write scopes rather than returning to the private API.

### Decision 9: Local mirror keeps its format

Local mirror fetches (`niftypm-mcp init`, `niftypm-mcp sync`, and opted-in automatic sync) migrate to v3 while keeping the existing mirror JSON file format unchanged:

- `fetchCollection` uses `v3ListAll` with `limit=200` and cursor paging. The legacy bare-array exception for `members` is removed because v3 members are paginated.
- Collection routes map to: `/tasks?projectId=`, `/statuses?projectId=`, `/lists?projectId=` (one call returning both milestones and task lists), `/labels`, `/members`, and `/projects/{id}`.
- A normalisation step converts v3 camelCase records to the existing mirror keys (`listId` to `milestone`, `statusId` to `task_group`, and tasks with `parentTaskId` nested under their parent task so top-level task semantics from ADR-001 are preserved).
- Numeric v3 `storyPoints` values update the mirror; an existing legacy string estimate is preserved only when the fresh v3 value is `null`.
- `src/local-sync.ts` intercepts `/api/v3/(tasks|statuses|lists|labels|projects)` paths, `PATCH` mutations, and v3 action endpoints (`/tasks/{id}/labels`, `/tasks/{id}/assignees`, and their `/remove` routes), resolving `projectId` in camelCase.
- All ADR-001 safety guarantees remain unchanged: `NIFTYPM_AUTO_SYNC=true` opt-in, per-file queue, canonical path boundary checks, backup-before-overwrite, atomic rename, and refusal of empty or malformed pages.

### Decision 10: Rollout order

Execute the migration in atomic, testable stages so the server remains functional after each commit:

1. Merge `fix/rate-limit-retry-after`.
2. Build and test the v3 client layer (Decisions 1, 6, and 7).
3. Migrate the 8 checklist tools to remove the 90-day team-token dependency.
4. Migrate read tools domain by domain.
5. Migrate write tools domain by domain.
6. Migrate local mirror sync and mutation interception.
7. Update legacy tool descriptions, documentation, ADR-002, agent skills, and OpenSpec baselines.
8. Run the live read-only smoke check, run the operator-approved write check, remove team-token code, and cut over to release `3.0.0`.

## Cut-over and Rollback Plan

- **Cut-over target:** **31 March 2027**. By this date, all 99 migrated tools call v3, the live read-only smoke check and operator-approved write check have passed, the team-token code is removed, and release `3.0.0` is live.
- **Latest acceptable cut-over:** **1 June 2027** (three months ahead of the v1.0 sunset).
- **v1.0 sunset:** **1 September 2027**.
- **Follow-up change:** Open a dedicated change before **1 August 2027** to retire or replace the 23 legacy-only tools.
- **Rollback:** Revert the `3.0.0` release commit and switch the MCP server configuration back to `2.x`. Because v1.0 serves until 1 September 2027, rolling back before that date restores prior behaviour cleanly. Retain `.secrets/team_token` on disk until the live checklist write check passes so rollback can still operate legacy checklist writes if needed.

## Consequences

### Positive

- 101 of 125 tools run on the supported v3 API, insulating daily workflows from the 1 September 2027 v1.0 shutdown.
- Checklist tools use the official public API and the standard personal access token, eliminating manual browser cookie extraction every 90 days.
- Higher v3 write rate limits, `Idempotency-Key` retries, `expected_updated_at` stale-write guards, and RFC 7807 diagnostics improve reliability for agent workflows.
- Existing tool names, snake_case inputs, and local mirror JSON layouts remain compatible.

### Negative

- Returning raw v3 camelCase records and `{ data, hasMore, nextCursor }` envelopes breaks callers that read legacy snake_case response fields or use `offset` pagination (requiring major version `3.0.0`).
- Multi-call tools (such as bulk task deletes, milestone task ties, and multi-item checklist creation) are non-atomic and can partially succeed if a `429` occurs mid-batch.
- `niftypm_move_task` requires extra neighbour reads to compute fractional `order`, and custom-field updates require a read-merge-patch sequence to avoid clearing omitted fields.
- Supporting both v3 and the 23 legacy-only v1.0/v2.0 endpoints temporarily keeps two client code paths until the follow-up cleanup.

### Neutral

- New v3-only resource domains (goals, check-ins, reminders, roles, favourites) and soft-delete restore endpoints remain out of scope for this migration.
- Local mirror files retain legacy top-level task semantics and file structure.

## Alternatives Considered

| Option | Rejected because |
| --- | --- |
| Build a separate `NiftyPMV3Client` class | Both API versions share Bearer authentication, `401` refresh logic, and `onMutation` callbacks, and the overlap period is temporary. |
| Rename tool inputs to camelCase | Breaks existing agent prompts, scripts, and `SKILLS/` workflows without delivering new user capability. |
| Map v3 responses back to legacy snake_case | Requires maintaining reverse mappers for every resource, hides new v3 fields, and breaks whenever NiftyPM adds attributes. |
| Automatically sleep and retry on `429` | NiftyPM blocks for 10 to 60 minutes, so sleeping inside an MCP tool call stalls the client and hits transport timeouts. |
| Keep checklists on `api.niftypm.com` | Retains a fragile private API dependency and 90-day manual browser token extraction despite public v3 endpoints being available. |
| Remove the 23 legacy-only tools immediately | Drops active capabilities before v1.0 stops; deferring removal to a follow-up change before 1 August 2027 gives users time to adapt. |

## References

- [ADR-001: v3 document access and safe mirror sync](001-v3-document-access-and-safe-mirror-sync.md)
- [OpenSpec proposal](../../openspec/changes/migrate-to-niftypm-api-v3/proposal.md) and [design](../../openspec/changes/migrate-to-niftypm-api-v3/design.md)
- [OpenAPI 0.185.0 snapshot metadata](../api/README.md) and [JSON source](../api/v3-openapi-source.json)
- [API Coverage Guide](../guides/api-coverage.md), [Configuration Guide](../guides/configuration.md), [Migration Guide](../guides/migration.md), and [Tool Guide](../guides/tools.md)
- [NiftyPM v3 OpenAPI 0.185.0](https://developers.niftypm.com/docs/api/v3/0.185.0/nifty-v3-openapi.json) and [OpenAPI 0.154.0 research baseline](https://developers.niftypm.com/docs/api/v3/0.154.0/nifty-v3-openapi.json)
- [NiftyPM v1 to v3 migration guide](https://developers.niftypm.com/docs/getting-started#migrating-from-v1)
- [NiftyPM API versioning and v1.0 sunset](https://developers.niftypm.com/docs/versioning)
- [NiftyPM rate limits](https://developers.niftypm.com/docs/rate-limits)
- [NiftyPM RFC 7807 errors](https://developers.niftypm.com/docs/errors)
- [NiftyPM v3 checklists](https://developers.niftypm.com/docs/api/v3/checklist) and [checklist items](https://developers.niftypm.com/docs/api/v3/checklistitem)
