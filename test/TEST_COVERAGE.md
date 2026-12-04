# Test Coverage Report

**Updated:** 2026-12-04
**Release:** `v3.0.0` (NiftyPM API v3 migration)

## Summary

| Metric | Value |
| --- | --- |
| Total tests | 726 |
| Test files | 48 |
| All passing | Yes (`bun run test`) |
| Build status | Passes (`bun run build`) |

## Test File Breakdown

### Core, Client & Contract Tests
| File | Tests | Scope |
| --- | --- | --- |
| `test/client.test.ts` | 22 | `NiftyPMClient` HTTP, API-token / OAuth auth, 401 refresh |
| `test/client-v3.test.ts` | 17 | v3 request layer, cursor pagination, `Idempotency-Key`, RFC 7807 errors, `409 stale_write`, `429` wait |
| `test/client-rate-limit.test.ts` | 8 | `Retry-After` seconds and HTTP-date parsing |
| `test/client-mutation-regression.test.ts` | 20 | `onMutation` callback for `POST`/`PUT`/`PATCH`/`DELETE` |
| `test/client-unhandled-rejection.test.ts` | 1 | Unhandled rejection containment on async callbacks |
| `test/config.test.ts` | 24 | Config loading, API-token precedence, `.secrets/`, defaults |
| `test/configurator-ui.test.ts` | 4 | Static configurator `.env` generation and toggle parity |
| `test/dependency-security-contract.test.ts` | 3 | Lockfile floor regressions for transitive CVEs |
| `test/document-content-contract.test.ts` | 24 | v3 document content schema contract against OpenAPI fixture |
| `test/document-domain.test.ts` | 4 | Document domain registration |
| `test/document-read-regression.test.ts` | 77 | v3 document metadata and Markdown body read regressions |
| `test/index.test.ts` | 3 | Server creation and tool registration baseline |
| `test/integration.test.ts` | 7 | Cross-domain registration, naming, schema validation |
| `test/benchmark.test.ts` | 3 | Registration overhead benchmarks |
| `test/regression-api-contract.test.ts` | 21 | API path, verb, and query contract regressions |
| `test/v3-migration-contract.test.ts` | 2 | Legacy v1.0/v2.0 path allowlist and 23 sunset notices |

### Local Sync & CLI Regression Tests
| File | Tests | Scope |
| --- | --- | --- |
| `test/cli-init-regression.test.ts` | 29 | `niftypm-mcp init` interactive bootstrap, overwrite and `--allow-empty` guards |
| `test/cli-sync-regression.test.ts` | 36 | `niftypm-mcp sync` full mirror refresh, backups, enrichment retention |
| `test/local-sync.test.ts` | 15 | Opt-in discovery, project ID resolution, targeted refetch |
| `test/local-sync-v3.test.ts` | 8 | v3 mirror pagination, subtask nesting, `PATCH`/action interception |
| `test/local-sync-ownership-regression.test.ts` | 23 | Duplicate mirror disabling, post-startup rescan, race guard |
| `test/local-sync-production-regression.test.ts` | 12 | Production fixture mirror preservation (parent/subtask layout, story points) |
| `test/local-sync-validation-regression.test.ts` | 31 | Envelope, foreign-project, repeated-ID, and empty-result guards |
| `test/local-sync-writer-regression.test.ts` | 7 | Exclusive `.bak` / `.tmp` atomic writer guarantees |
| `test/mirror-path-regression.test.ts` | 4 | Safe mirror path handling |
| `test/sync-bootstrap.test.ts` | 8 | Mirror bootstrap and `reverse-sync.ts` helpers |

### Domain Tool Tests (21 Domains, 125 Tools)
| File | Tests | Domain | Registered Tools |
| --- | --- | --- | --- |
| `test/tools/apps.test.ts` | 4 | Apps | 2 |
| `test/tools/auth.test.ts` | 4 | Auth | 1 |
| `test/tools/chat.test.ts` | 8 | Chat | 2 |
| `test/tools/checklists.test.ts` | 12 | Checklists | 8 |
| `test/tools/documents.test.ts` | 33 | Documents | 14 |
| `test/tools/fields.test.ts` | 7 | Custom fields | 2 |
| `test/tools/files.test.ts` | 18 | Files | 8 |
| `test/tools/folders.test.ts` | 9 | Folders | 6 |
| `test/tools/invite.test.ts` | 3 | Invite links | 1 |
| `test/tools/labels.test.ts` | 16 | Labels | 5 |
| `test/tools/list-tasks-params.test.ts` | 10 | Tasks (list filters) | (covered with Tasks) |
| `test/tools/members.test.ts` | 8 | Members | 2 |
| `test/tools/messages.test.ts` | 15 | Messages | 7 |
| `test/tools/milestones.test.ts` | 34 | Milestones / lists | 9 |
| `test/tools/projects.test.ts` | 32 | Projects | 11 |
| `test/tools/subteams.test.ts` | 13 | Portfolios / subteams | 8 |
| `test/tools/taskgroups.test.ts` | 21 | Task groups / statuses | 8 |
| `test/tools/tasks.test.ts` | 33 | Tasks | 23 |
| `test/tools/templates.test.ts` | 3 | Templates | 1 |
| `test/tools/time.test.ts` | 11 | Time tracking | 2 |
| `test/tools/users.test.ts` | 3 | Users | 1 |
| `test/tools/webhooks.test.ts` | 16 | Webhooks | 4 |
| **Total** | **313** | **21 domains** | **125 tools** |

## Notes

- All unit and contract tests mock the NiftyPM client and require no live network calls or credentials.
- Contract tests enforce that only the 23 legacy-only tools target `/api/v1.0` or `/api/v2.0/folders`, and that no source file references `api.niftypm.com` or `NIFTYPM_TEAM_TOKEN`.
