# Configuration and Deployment

This guide contains setup details that are intentionally kept out of the lean README.

## Environment variables

### Auth modes

The server supports two auth modes, tried in this order:

1. **API token (primary, recommended):** a NiftyPM personal access token (`nft_user_...`) from **Settings → MCP & AI assistants → API tokens**. One token authorises all 101 v3 tools (including checklists), the OAuth helper, and the 23 legacy-only tools, with no refresh cycle. Choose **Full access** (or **Custom** with the write scopes you need, including `checklists:write` and `checklist-items:write` for checklist mutations); **Read-only** tokens reject writes. Tokens live up to 365 days and can be revoked from the same UI within about 1 minute. On a `401`, the server throws an error pointing you back to the token-management UI because personal tokens do not use refresh tokens.
2. **OAuth (fallback):** the four-credential OAuth 2.0 flow. Consulted only when `NIFTYPM_API_TOKEN` is absent. The access token is short-lived and refreshes automatically in memory via the refresh token on `401`.

| Variable | Mode | Purpose |
| --- | --- | --- |
| `NIFTYPM_API_TOKEN` | Primary | Personal access token (`nft_user_...`). When set, all OAuth variables are ignored. |
| `NIFTYPM_CLIENT_ID` | Fallback | OAuth client ID. |
| `NIFTYPM_CLIENT_SECRET` | Fallback | OAuth client secret. |
| `NIFTYPM_ACCESS_TOKEN` | Fallback | OAuth bearer token used for NiftyPM API requests. |
| `NIFTYPM_REFRESH_TOKEN` | Fallback | OAuth refresh token for automatic `401` recovery. Required for stable connections in fallback mode. |

### Legacy checklist credential (removed at v3 cut-over)

Versions prior to `3.0.0` required a browser team token (`NIFTYPM_TEAM_TOKEN` or `.secrets/team_token`) for checklist writes against the private `api.niftypm.com` API. Checklist tools now use the public v3 `/api/v3/checklists` and `/api/v3/checklist-items` endpoints with your standard API token. You no longer need to configure `NIFTYPM_TEAM_TOKEN` or `.secrets/team_token`; see [Migration Guide](migration.md) for safe removal after cut-over.

## How to get an API token (recommended)

1. Open NiftyPM → **Settings → MCP & AI assistants → API tokens**.
2. Create a token with **Full access** (or **Custom** with the write actions you need).
3. Set an expiry of up to 365 days.
4. Put it in `.env` as `NIFTYPM_API_TOKEN` (or `.secrets/api_token`).

## How to get the OAuth refresh token (fallback)

The refresh token comes from NiftyPM's **OAuth 2.0 authorisation-code flow**. It is not an API key and it is not the same as the access token.

The sequence is:

1. **Create a NiftyPM app**

   NiftyPM gives you:
   - `Client ID`
   - `Client Secret`
   - `Authorize URL`
   - `Redirect URL`

2. **Open the Authorize URL**

   Example:

   ```text
   https://nifty.pm/authorize?response_type=code&client_id=CLIENT_ID_HERE&redirect_uri=https://127.0.0.1/callback&scope=project%20task%20file
   ```

3. **NiftyPM redirects you back with a temporary `code`**

   Example:

   ```text
   https://127.0.0.1/callback?code=EXAMPLE_AUTH_CODE_FROM_NIFTYPM_CALLBACK
   ```

4. **Exchange that code for tokens**

   Call NiftyPM's token endpoint:

   ```bash
   curl -X POST "https://openapi.niftypm.com/oauth/token" \
     -H "Content-Type: application/json" \
     -H "Authorization: Basic base64(CLIENT_ID:CLIENT_SECRET)" \
     -d '{
       "grant_type": "authorization_code",
       "code": "AUTH_CODE_FROM_REDIRECT",
       "redirect_uri": "https://127.0.0.1/callback"
     }'
   ```

   In a real shell, replace `base64(CLIENT_ID:CLIENT_SECRET)` with the Base64-encoded `CLIENT_ID:CLIENT_SECRET` pair, for example:

   ```bash
   printf '%s:%s' "$NIFTYPM_CLIENT_ID" "$NIFTYPM_CLIENT_SECRET" | base64
   ```

5. **Store the returned tokens**

   NiftyPM returns:
   - `access_token`
   - `refresh_token`
   - `token_type`
   - `expires_in`
   - `scope`

   Store `access_token` as `NIFTYPM_ACCESS_TOKEN` and `refresh_token` as `NIFTYPM_REFRESH_TOKEN`.

Conceptually:

```text
Client ID + Client Secret identify the app.
Authorization code proves the user approved the app.
Refresh token lets the app keep getting new access tokens later.
Access token is what actually authorises API calls.
```

Optional runtime and transport variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `TRANSPORT` | `stdio` | Set to `http` to run a local HTTP stream transport. |
| `PORT` | `8080` | Local HTTP port when `TRANSPORT=http`. |
| `MCP_AUTH_SECRET` | unset | Required by the Cloudflare Workers entry point. |
| `NIFTYPM_AUTO_SYNC` | off | Exact value `true` enables opt-in local mirror updates on mutations (Node stdio, HTTP, and direct CLI only). |

## NiftyPM API v3 defaults

All 101 v3 tools and local mirror sync call `https://openapi.niftypm.com/api/v3` with these built-in behaviours:

- **Cursor pagination:** list tools accept `cursor` (from `nextCursor`) and `limit` (1 to 200, default 50). A non-zero `offset` is rejected.
- **Response shape:** migrated tools return v3 camelCase records and `{ data, hasMore, nextCursor }` list envelopes.
- **Idempotency:** every v3 `POST` sends a random UUID `Idempotency-Key` header and retries once with the same key on network error or `500`/`502`/`503`/`504`.
- **Concurrency guard:** update tools accept optional `expected_updated_at`; conflicting writes fail with `409 stale_write`.
- **Error and rate-limit handling:** RFC 7807 problem details format `status`, `code`, `title`, and `detail` (truncated to 300 characters) without leaking headers or tokens. On `429`, the client reports the `Retry-After` / `retryAfter` wait and does not retry automatically.

The 23 legacy-only tools without a v3 counterpart continue to call `/api/v1.0` (17 tools, stopping 1 September 2027) or `/api/v2.0/folders` (6 tools) using the same credential.

## UI Configurator

The project ships a static HTML configurator at `ui/index.html`. It is the
easiest way to generate a `.env` file without editing anything by hand.

**How to use:**

1. Open `ui/index.html` in a browser (works via `file://`, no server needed).
2. Paste your API token (recommended) in the form. The OAuth fields are only needed when you have no API token.
3. Switch between the **Simple** and **Advanced** tabs to configure tools.

**Simple tab:** 21 domain-level ON/OFF switches, grouped into Core
(projects, tasks, docs) and Extended (workspace and integration). Turning a
domain OFF disables every tool in that domain.

**Advanced tab:** a full per-tool toggle table with 125 tools across all 21
domains, each with a name, human-readable description, and individual toggle.
When a domain is OFF in Simple, the Advanced tab dims that domain's section.
Per-tool overrides you set in Advanced are preserved even when you briefly
disable and re-enable the domain.

**Downloads:** the button saves a `.env` file. Your browser may download it
as `env.txt`; rename it to `.env` and place it in the project root.

**Security:** the page makes no network requests. Credentials never leave
your machine.

## Per-tool disabling (`DISABLED_TOOLS`)

In addition to domain-level `ENABLE_*` toggles, you can disable individual
tools without disabling their entire domain. This is useful when you want
most tools in a category but need to remove a few high-risk or noisy ones.

On the UI's **Advanced** tab, toggle individual tool rows. When you download,
the generated `.env` includes a `DISABLED_TOOLS` line:

```dotenv
# Per-tool overrides
DISABLED_TOOLS=niftypm_delete_document,niftypm_update_document
```

You can also set this variable manually:

```dotenv
DISABLED_TOOLS=niftypm_delete_document,niftypm_archive_task
```

Tools listed here are skipped during registration even when their domain's
`ENABLE_*` flag is `true`. The domain-level gate takes precedence: if a
domain is disabled, none of its tools register regardless of
`DISABLED_TOOLS`.

## `.env` auto-loading

The server automatically loads a `.env` file from the project root at
startup. Credential lines that are empty fall through to `.secrets/` files,
so you can keep credentials in `.secrets/` and toggles in `.env`:

```
Client config (env)  →  .env file  →  .secrets/ files  →  ""
  (highest priority)                                  (fallback)
```

Real environment variables from your MCP client config always take
precedence over values in `.env`. No special flag or `--env-file` option is
needed; dropping a `.env` in the project root works automatically.

## Tool toggles

Each domain can be disabled by setting its flag to `false`:

```dotenv
ENABLE_FILES=false
ENABLE_LABELS=false
ENABLE_DOCUMENTS=false
ENABLE_MILESTONES=false
ENABLE_MESSAGES=false
ENABLE_TASK_GROUPS=false
ENABLE_TASKS=false
ENABLE_SUBTEAMS=false
ENABLE_PROJECTS=false
ENABLE_FOLDERS=false
ENABLE_MEMBERS=false
ENABLE_WEBHOOKS=false
ENABLE_TIME=false
ENABLE_FIELDS=false
ENABLE_APPS=false
ENABLE_CHAT=false
ENABLE_INVITE=false
ENABLE_TEMPLATES=false
ENABLE_USERS=false
ENABLE_AUTH=false
ENABLE_CHECKLISTS=false
```

## Local stdio

```bash
bun run start
```

For watch mode:

```bash
bun run dev
```

## Local HTTP stream

```bash
TRANSPORT=http PORT=8080 bun run start
```

## Cloudflare Workers

```bash
bun run cf:dev
bun run cf:deploy
```

For production Workers secrets:

```bash
wrangler secret put NIFTYPM_API_TOKEN
wrangler secret put MCP_AUTH_SECRET
# OAuth fallback (only if not using an API token):
# wrangler secret put NIFTYPM_CLIENT_ID
# wrangler secret put NIFTYPM_CLIENT_SECRET
# wrangler secret put NIFTYPM_ACCESS_TOKEN
# wrangler secret put NIFTYPM_REFRESH_TOKEN
```

## Claude Desktop example

```json
{
  "mcpServers": {
    "niftypm-local-mcp": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/niftypm-mcp/src/index.ts"],
      "env": {
        "NIFTYPM_API_TOKEN": "nft_user_your_token_here"
      }
    }
  }
}
```

## OpenCode file-secret example

```json
{
  "mcp": {
    "niftypm-local-mcp": {
      "type": "local",
      "command": ["bun", "run", "/absolute/path/to/niftypm-mcp/src/index.ts"],
      "environment": {
        "NIFTYPM_API_TOKEN": "{file:/absolute/path/to/niftypm-mcp/.secrets/api_token}"
      },
      "enabled": true
    }
  }
}
```

## Devin CLI file-secret example

```jsonc
// ~/.config/devin/mcp_config.json
{
  "mcpServers": {
    "niftypm-local-mcp": {
      "command": "bun",
      "args": ["run", "/absolute/path/to/niftypm-mcp/src/index.ts"],
      "env": {
        "NIFTYPM_API_TOKEN": "${file:/absolute/path/to/niftypm-mcp/.secrets/api_token}",
      },
    },
  },
}
```

## OAuth fallback examples

If you cannot use an API token and must use the OAuth flow, use these env vars instead of `NIFTYPM_API_TOKEN`:

```dotenv
NIFTYPM_CLIENT_ID=your_client_id_here
NIFTYPM_CLIENT_SECRET=your_client_secret_here
NIFTYPM_ACCESS_TOKEN=your_access_token_here
NIFTYPM_REFRESH_TOKEN=your_refresh_token_here
```

The same MCP client config applies: swap the `env` block to include the four OAuth variables instead of `NIFTYPM_API_TOKEN`.
