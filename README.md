# NiftyPM MCP Server

> [!IMPORTANT]
> **Legacy API disclaimer (until 1 September 2027):** This server runs on NiftyPM API v3 for 101 of 125 tools (including all checklists and local mirror sync) using a single `NIFTYPM_API_TOKEN`. The remaining 23 tools have no v3 endpoint yet (17 on `/api/v1.0` and 6 folder tools on `/api/v2.0/folders`) and stay enabled on the same token until NiftyPM retires v1.0 on **1 September 2027**. Each legacy tool notes this in its description. See [API Coverage](docs/guides/api-coverage.md#legacy-only-tools-retiring-1-september-2027) for the full list, or disable them via `ENABLE_*` and `DISABLED_TOOLS`.

A [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server for the [NiftyPM](https://niftypm.com) project management API, built on NiftyPM API v3 with safe local mirror sync.

AI assistants can manage projects, tasks, checklists, documents, and other workspace resources through 125 typed MCP tools. Of those, 101 tools (99 migrated tools plus 2 existing document reads) and local mirror sync call `/api/v3`, 1 OAuth helper calls the unversioned `/oauth/token` endpoint, and 23 legacy-only tools with no v3 counterpart remain on `/api/v1.0` (17 tools) or `/api/v2.0` (6 folder tools). Local mirrors keep their existing JSON layout with validated fetches, backups, atomic replacement, and opt-in auto-sync.

## Highlights

- NiftyPM API v3 default across 101 tools, with cursor pagination (`cursor`, `limit` 1 to 200) and unchanged snake_case tool inputs.
- Built-in v3 reliability: `Idempotency-Key` on creates, optional `expected_updated_at` concurrency guards (`409 stale_write`), RFC 7807 error reporting, and `429` wait reporting without retry.
- Public v3 checklist tools (`/checklists` and `/checklist-items`) using your standard API token.
- Local `stdio` server for desktop MCP clients.
- CLI subcommands: `init` (bootstrap local JSON), `sync` (re-sync from API), and direct tool invocation.
- Local auto-sync: off by default; only `NIFTYPM_AUTO_SYNC=true` enables mutation-triggered mirror updates.
- Optional HTTP stream transport for local testing.
- Cloudflare Workers entry point for hosted/remote use.
- API-token-first auth: NiftyPM personal access token (`nft_user_...`) as primary, OAuth as fallback.
- Zod-validated tool parameters.
- Per-domain tool toggles through `ENABLE_*` environment variables, plus per-tool granularity via `DISABLED_TOOLS`.

## Requirements

- Node.js 20+
- Bun 1.1+
- A NiftyPM **personal access token** (`nft_user_...`), the recommended credential. See [API token setup](#api-token-recommended) below.
- _Optional:_ OAuth credentials (`NIFTYPM_CLIENT_ID`, `NIFTYPM_CLIENT_SECRET`, `NIFTYPM_ACCESS_TOKEN`, `NIFTYPM_REFRESH_TOKEN`) as a fallback when no API token is set.

## Install

```bash
git clone https://github.com/cmdaltctr/niftypm-mcp.git
cd niftypm-mcp
bun install
```

## Configure

### Configurator UI

The easiest setup path is the static configurator at [`ui/index.html`](ui/index.html):

1. Open `ui/index.html` directly in a browser.
2. Paste your API token (recommended) or OAuth credentials.
3. Switch between **Simple** (domain-level toggles) and **Advanced** (per-tool toggle table) tabs.
4. Click **Download `.env`**.
5. Rename it to `.env`, place it in the project root, and restart your MCP client.

The configurator runs entirely in your browser. It makes no network requests and does not send secrets anywhere.

The **Simple** tab shows 21 domain-level switches (core + extended + checklists). The
**Advanced** tab gives you per-tool control — disable individual tools
within an enabled domain, down to a single unwanted operation. The
generated `.env` is auto-loaded on server start.

### API token (recommended)

The simplest and most stable auth path is a NiftyPM **personal access token** (`nft_user_…`). One token replaces the entire OAuth credential set and never needs a refresh dance.

1. In NiftyPM, open **Settings → MCP & AI assistants → API tokens**.
2. Create a token with **Full access** (or **Custom** with the write actions you need — this MCP creates/updates/deletes across domains, so **Read-only will reject writes**).
3. Set an expiry of up to 365 days. Shorter lifetimes are safer; you can rotate or revoke anytime from the same UI (revocation takes effect within ~1 minute).
4. Put the token in your `.env`:

```dotenv
NIFTYPM_API_TOKEN=nft_user_your_token_here
```

When `NIFTYPM_API_TOKEN` is set, the OAuth credentials below are ignored. On a `401` the server surfaces an actionable error pointing you back to the token-management UI — there is no refresh mechanism for personal tokens, and none is needed.

### Manual `.env` setup

Copy the example env file and fill in your API token (or OAuth credentials as a fallback):

```bash
cp .env.example .env
```

**API token (recommended):**

```dotenv
NIFTYPM_API_TOKEN=nft_user_your_token_here
```

When `NIFTYPM_API_TOKEN` is set, all OAuth variables are ignored.

**OAuth (fallback):**

```dotenv
NIFTYPM_CLIENT_ID=your_client_id_here
NIFTYPM_CLIENT_SECRET=your_client_secret_here
NIFTYPM_ACCESS_TOKEN=your_access_token_here
NIFTYPM_REFRESH_TOKEN=your_refresh_token_here
```

`NIFTYPM_REFRESH_TOKEN` is only needed in OAuth fallback mode for automatic `401` recovery. With an API token, there is no refresh mechanism — on `401` the server surfaces an actionable error pointing you back to the token-management UI.

### How to obtain the OAuth refresh token

Use NiftyPM's OAuth authorisation-code flow:

1. Create or use a NiftyPM OAuth app and note its client ID, client secret, and redirect URI.
2. Open the app's authorisation URL in a browser and approve access.
3. Copy the `code` value from the callback URL sent to your redirect URI.
4. Exchange that code for tokens with `POST https://openapi.niftypm.com/oauth/token`.

Example token exchange:

```bash
curl -X POST https://openapi.niftypm.com/oauth/token \
  -H "Authorization: Basic $(printf '%s:%s' "$NIFTYPM_CLIENT_ID" "$NIFTYPM_CLIENT_SECRET" | base64)" \
  -H "Content-Type: application/json" \
  -d '{
    "grant_type": "authorization_code",
    "code": "AUTHORIZATION_CODE_FROM_CALLBACK",
    "redirect_uri": "YOUR_REDIRECT_URI"
  }'
```

The response includes both `access_token` and `refresh_token`. Store them as `NIFTYPM_ACCESS_TOKEN` and `NIFTYPM_REFRESH_TOKEN`.

### Manual `.secrets/` option

For OpenCode or local setups, you may store credentials in `.secrets/` files instead of `.env`:

```text
.secrets/api_token        (recommended; primary credential)
.secrets/client_id        (fallback; only used when api_token is absent)
.secrets/client_secret    (fallback)
.secrets/access_token     (fallback)
.secrets/refresh_token    (fallback)
```

Checklist tools now call the public v3 `/checklists` and `/checklist-items` endpoints using your standard API token (or OAuth fallback). No separate browser team token is required in v3.0.0.

The UI configurator remains the easiest path because it generates a complete `.env` by copy-paste and download. See [Configuration and Deployment](docs/guides/configuration.md) for deployment details.

## Run locally

```bash
bun run start
```

Watch mode:

```bash
bun run dev
```

HTTP stream mode:

```bash
TRANSPORT=http PORT=8080 bun run start
```

## Deploy to Cloudflare Workers

```bash
bun run cf:dev
bun run cf:deploy
```

Worker access is protected by `MCP_AUTH_SECRET`. Store production values with `wrangler secret put`.

```bash
wrangler secret put NIFTYPM_API_TOKEN       # recommended
wrangler secret put MCP_AUTH_SECRET
# OAuth fallback (only if not using an API token):
# wrangler secret put NIFTYPM_CLIENT_ID
# wrangler secret put NIFTYPM_CLIENT_SECRET
# wrangler secret put NIFTYPM_ACCESS_TOKEN
# wrangler secret put NIFTYPM_REFRESH_TOKEN
```

## Tool domains

The server groups tools by NiftyPM resource domain:

- Projects, portfolios/subteams, members
- Task groups, tasks, subtasks, labels, custom fields
- Checklists and checklist items (public v3 API using your standard API token)
- Documents, files, messages, chat
- Milestones, time tracking, webhooks
- Apps, templates, invite links, current user, auth helpers

For detailed tool names and examples, see [Tool Guide](docs/guides/tools.md).

## Project Planning Workflow

The most effective way to populate complex projects is using a **JSON-first planning workflow**. Instead of making ad-hoc tool calls, define your project structure (milestones, labels, tasks, dependencies) in a JSON file first. This serves as the source of truth, allowing you to validate relationships and ensure tasks have required fields (like story points and real subtasks) before making any API calls to NiftyPM.

For details on executing this four-phase pipeline, see the [Workflow Guide](docs/guides/workflow.md).

## AI Agent Skills

The `SKILLS/` folder contains drop-in agent skill instructions that teach AI coding assistants (Claude Code, OpenCode, Cursor, etc.) how to use this MCP server effectively — including the JSON-first project planning workflow, the four-phase execution pipeline, and NiftyPM best practices.

Copy the `SKILLS/s-niftypm/` folder to the appropriate location for your AI client:

| AI Client       | Destination path                                           |
| --------------- | ---------------------------------------------------------- |
| **Claude Code** | `~/.claude/skills/s-niftypm/`                              |
| **OpenCode**    | `~/.config/opencode/skills/s-niftypm/`                     |
| **Cursor**      | `~/.cursor/rules/` (then wrap `SKILL.md` in a `.mdc` rule) |
| **Other**       | Check your client's docs for a skills/rules directory      |

Example (Claude Code / OpenCode):

```bash
# From inside the cloned repo
cp -r SKILLS/s-niftypm ~/.claude/skills/
# or for OpenCode
cp -r SKILLS/s-niftypm ~/.config/opencode/skills/
```

Once installed, your AI agent will automatically load the `s-niftypm` skill when working with NiftyPM MCP tools and follow the JSON-first planning workflow by default.

## Example tool calls

Read document metadata, with optional related records. Replace placeholder IDs with your resource IDs.

```json
{
  "tool": "niftypm_get_document",
  "arguments": {
    "document_id": "document_id_here",
    "expand": ["project", "author"]
  }
}
```

Read its Markdown body separately:

```json
{
  "tool": "niftypm_get_document_content",
  "arguments": { "document_id": "document_id_here" }
}
```

The content response preserves `format`, `content`, `truncated`, `byteSize` and `lossy`. Check `truncated` for incomplete content and `lossy` for formatting loss. Both read tools require IDs matching `^[0-9A-Za-z_!]+$`; hyphens are rejected.

Create a task:

```json
{
  "tool": "niftypm_create_task",
  "arguments": {
    "name": "Prepare fellowship report",
    "task_group_id": "task_group_id_here",
    "description": "Draft the report outline."
  }
}
```

Create a related subtask by passing the parent task ID as `task_id`:

```json
{
  "tool": "niftypm_create_task",
  "arguments": {
    "name": "Collect reviewer feedback",
    "task_group_id": "task_group_id_here",
    "task_id": "parent_task_id_here"
  }
}
```

## Compatibility

| Operation | API contract |
| --- | --- |
| 99 migrated tools, 2 existing document reads, and local mirror sync | `/api/v3` routes (`https://openapi.niftypm.com/api/v3`) |
| OAuth token refresh (`niftypm_refresh_token`) | `/oauth/token` (unversioned) |
| 17 legacy-only tools without a v3 counterpart | Legacy `/api/v1.0` routes (stop serving on 1 September 2027) |
| 6 folder tools without a v3 counterpart | Legacy `/api/v2.0/folders` routes |

**Breaking changes (major release 3.0.0):**

1. **v3 response shape:** Migrated tools return v3 camelCase records unchanged, and list tools return `{ data, hasMore, nextCursor }`. Tool names and snake_case input parameter names stay unchanged.
2. **Cursor pagination:** Migrated list tools accept `cursor` (from `nextCursor`) and `limit` (1 to 200, default 50). Supplying a non-zero `offset` returns an error directing callers to use `cursor`.
3. **Document writes on v3:** `niftypm_create_document` accepts Markdown text in `content`. `niftypm_update_document` updates metadata via `PATCH` and updates body text via `/edit-text` (`find` and `replace`) or `/append` (`content`). Legacy v1.0 tools (`niftypm_create_personal_document`, `niftypm_change_document`) keep their legacy contracts.
4. **Concurrency, idempotency, and error handling:** Update tools accept optional `expected_updated_at` (`409 stale_write` on conflict). Every v3 `POST` sends an `Idempotency-Key` UUID header and retries once on network error or `500`/`502`/`503`/`504`. Errors parse RFC 7807 problem details, and `429` responses report the `Retry-After` wait without retrying.
5. **Checklist credentials:** Checklist tools now call public v3 `/checklists` and `/checklist-items`. Legacy team-token settings (`NIFTYPM_TEAM_TOKEN` / `.secrets/team_token`) were removed in v3.0.0; see the [Migration Guide](docs/guides/migration.md) for upgrade and rollback steps.
6. **Opt-in mirror sync:** Automatic mirror sync remains off by default. Establish one writer per mirror before enabling `NIFTYPM_AUTO_SYNC=true`. Mirror sync fetches from v3 while keeping legacy top-level task layout and string story estimates where v3 returns `null`.

See [ADR-002](docs/adr/002-migrate-to-niftypm-api-v3.md) for the v3 migration decision, [ADR-001](docs/adr/001-v3-document-access-and-safe-mirror-sync.md) for document reads and mirror safety, [TDR-001](docs/tdr/001-legacy-document-read-403.md) for the legacy document diagnosis, and [TDR-002](docs/tdr/002-safe-local-mirror-sync.md) for mirror safeguards. Read the [Migration Guide](docs/guides/migration.md) before upgrading to `3.0.0`.

When upgrading from an earlier version, stop the running server first. Versions before ADR-001 ignore `NIFTYPM_AUTO_SYNC`, so an old process can still write mirrors. Restart your MCP client and confirm it runs the updated version before enabling automatic sync.

## CLI Usage

The `niftypm-mcp` binary supports CLI subcommands in addition to starting the MCP server. This is useful for bootstrapping local project JSON files, re-syncing from the live API, and calling tools directly from the command line.

### `niftypm-mcp init`

Interactive wizard that validates the complete project list, lets you select a project, and fetches its mirror collections from NiftyPM API v3. It creates `niftypm/<project-name>.json` in the current working directory through an atomic rename while preserving the existing mirror format. Existing targets require confirmation and a matching project ID; overwrites also receive an exact backup.

```bash
cd /path/to/your/project
niftypm-mcp init
```

### `niftypm-mcp sync`

Re-syncs a selected local mirror using `meta.niftypm_project_id`. Complete, validated fetches refresh API-owned fields while preserving `meta.created`, custom top-level keys and retained-task enrichment. Each overwrite backs up the original bytes before atomic replacement.

Manual `init` and `sync` work independently of `NIFTYPM_AUTO_SYNC`. A populated collection becoming empty stops the overwrite. After verifying an intentional clear, use `niftypm-mcp sync --allow-empty` or confirmed `niftypm-mcp init --allow-empty`. This boolean flag permits complete, validated empty results only; every other check remains active. New mirrors and already-empty sections accept valid empty results without it.

```bash
cd /path/to/your/project
niftypm-mcp sync
```

### Direct tool invocation

Any registered MCP tool can be called directly from the CLI. Arguments are parsed as `--key value` pairs:

```bash
niftypm-mcp niftypm_get_document --document_id "document_id_here"
niftypm-mcp niftypm_get_document_content --document_id "document_id_here"
niftypm-mcp niftypm_list_tasks --project_id "abc123"
niftypm-mcp niftypm_create_task --name "Fix bug" --task_group_id "abc123"
niftypm-mcp niftypm_list_tasks --project_id "abc123" --completed
```

- Repeated flags produce arrays: `--label lab1 --label lab2`
- Boolean flags: `--completed` (true), `--no-archived` (false)

### Local auto-sync

Automatic sync is **off by default**. Only the exact value `NIFTYPM_AUTO_SYNC=true` enables discovery and mutation-triggered updates in Node stdio, Node HTTP and direct CLI tools. Unset, `false`, `TRUE` and other values keep it disabled. Cloudflare Workers omit local filesystem sync.

After deployment approval, select one server launch mode:

```bash
cd /path/to/your/project
NIFTYPM_AUTO_SYNC=true niftypm-mcp
# Node HTTP alternative
NIFTYPM_AUTO_SYNC=true TRANSPORT=http PORT=8080 niftypm-mcp
```

- Supported successful POST, PUT, PATCH and DELETE operations (including v3 action endpoints) trigger scoped v3 refreshes. Supporting reads resolve task references without replacing unrelated sections.
- Duplicate project mirrors disable automatic writes for that project. Conflicting ownership evidence or ambiguous shared-label ownership skips sync.
- Automatic updates cannot clear populated collections. Rejected operations preserve mirror bytes and `meta.last_synced`.
- Each overwrite creates an exact adjacent `project.json.<UUID>.bak`, then renames a unique `.tmp` onto the mirror. Backup failure aborts replacement. Backups require operator-managed retention.
- The shared per-file queue covers reading, fetching and writing within one process. Run **one writer process per mirror**. Stop the server before manual CLI refreshes or edits.
- Server requests return without awaiting mirror work. Direct CLI tools await their pending mirror work before exit. Local failures retain the successful cloud result and produce safe stderr diagnostics.

For an opted-in direct CLI mutation, stop the server writer first. Replace `task_id_here` with your task ID:

```bash
NIFTYPM_AUTO_SYNC=true niftypm-mcp niftypm_update_task --task_id "task_id_here" --name "Updated task name"
```

Atomic rename provides complete-file visibility. Cross-process exclusion and power-loss durability are outside this guarantee. See the [CLI Guide](docs/guides/cli.md#backups-and-writer-limits) for recovery steps and path checks.

## Documentation

- [Documentation Index](docs/guides/index.md)
- [Architecture Decision Records](docs/adr/ADR_README.md)
- [Technical Decision Records](docs/tdr/README.md)
- [CLI Guide](docs/guides/cli.md)
- [Configuration and Deployment](docs/guides/configuration.md)
- [Tool Guide](docs/guides/tools.md)
- [API Coverage](docs/guides/api-coverage.md)
- [Migration Guide](docs/guides/migration.md)
- [Workflow Guide](docs/guides/workflow.md)

## Development

```bash
bun run vitest run
bun run build
```

## Project layout

```text
src/              MCP server, API client, and tool registrations
test/             Vitest tests
docs/guides/      Documentation index, guides and reference docs
docs/adr/         Architecture decisions and index
docs/tdr/         Technical findings and regression evidence
docs/api/         Upstream OpenAPI source files
docs/security/    Security audit notes
```

## Licence

MIT. See [LICENSE](LICENSE).
