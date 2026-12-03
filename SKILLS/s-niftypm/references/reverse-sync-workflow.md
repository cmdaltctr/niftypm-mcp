# Reverse Sync Workflow (NiftyPM -> JSON)

When you need to build or refresh a local JSON source-of-truth from a live NiftyPM project, use this workflow. It is the complement to Rule 5 (JSON-First Planning): Rule 5 covers JSON -> NiftyPM (populating a new project); this covers NiftyPM -> JSON (syncing a live project into local truth).

## When to use

- Initial build of `NiftyPM/<portfolio>/<project>.json` from a live project
- Re-syncing after the NiftyPM app is updated (new tasks, moved milestones, relabelled items)
- Verifying local JSON still matches live state (check `last_synced` for staleness)

## Step 1: Fetch all data via niftypm-mcp

Call these **in parallel** for a single project (replace `PROJECT_ID`):

| Call | Purpose |
|------|---------|
| `niftypm_list_labels(limit=200)` | All labels (workspace-scoped; do not pass `project_id`) |
| `niftypm_list_taskgroups(project_id, limit=200)` | All task lists / statuses |
| `niftypm_list_milestones(project_id, limit=200)` | All milestones (`isMilestone: true`) and flat lists (`isMilestone: false`) in one call |
| `niftypm_list_tasks(project_id, limit=200, expand="labels,assignees")` | All tasks and subtasks (subtasks carry `parentTaskId`; `expand="labels,assignees"` keeps labels and assignees intact on re-sync; `niftypm-mcp sync` passes this automatically) |
| `niftypm_list_members(limit=200)` | Workspace members (cursor-paginated; do not pass `project_id`) |

**Cursor pagination (v3)**: Every migrated list tool returns `{ data, hasMore, nextCursor }`. Whenever `hasMore` is `true`, call the tool again with `cursor=<nextCursor>` and `limit=200` until `hasMore` is `false`, concatenating the `data` arrays. Do not pass a non-zero `offset` (rejected on v3).

## Step 2: Assemble the bundle file

Combine the v3 responses into a single JSON bundle. Each collection holds the concatenated `data[]` rows from the corresponding list tool (or a single `{ data: [...] }` page directly). The script reads v3 camelCase response fields (`niceId`, `statusId`, `listId`, `parentTaskId`, `dependencyId`, `dueAt`, `startAt`, `completedAt`, `storyPoints`, `portfolioId`) and writes the local mirror JSON in its unchanged snake_case schema:

```json
{
  "project": {
    "id": "hvKcn0yt1V",
    "niceId": "NMQ",
    "name": "NeurMantiq",
    "description": "...",
    "portfolio": "ISPF",
    "portfolioId": "jMiWCyVBed",
    "repo": null
  },
  "labels":     [ ... data[] from list_labels ... ],
  "taskgroups": [ ... data[] from list_taskgroups ... ],
  "milestones": [ ... data[] from list_milestones ... ],
  "tasks":      [ ... data[] from list_tasks ... ],
  "members":    [ ... data[] from list_members ... ]
}
```

Save to `/tmp/<niceId>-bundle.json`.

**Milestones and flat lists**: On v3, a single `niftypm_list_milestones(project_id, limit=200)` call returns both date-spanning milestones (`isMilestone: true`) and flat lists (`isMilestone: false`, such as "M0: Project Overview"). The script deduplicates by `id` and skips any entry named "Untitled List" (a default NiftyPM artefact that should be cleaned up in the app).

**Project metadata**: populate `portfolio` (name) and `portfolioId` from the matching `niftypm_list_subteams()` `data[]` entry. Populate `repo` only if the project description references one.

## Step 3: Run reverse-sync.py

```bash
python3 ~/.config/opencode/skills/s-niftypm/scripts/reverse-sync.py \
    --bundle /tmp/NMQ-bundle.json \
    --output NiftyPM/ISPF/NeurMantiq.json
```

The script:
- Maps v3 camelCase response keys (`niceId`, `statusId`, `listId`, `parentTaskId`, `dependencyId`, `dueAt`, `startAt`, `completedAt`, `storyPoints`, `portfolioId`) into the unchanged snake_case local mirror schema
- Nests subtasks (rows with `parentTaskId`) under their parent task's `subtasks[]` and sets `total_subtasks`
- Resolves label IDs -> names
- Resolves status/taskgroup IDs (`statusId`) -> names (sorted by display order)
- Resolves list/milestone IDs (`listId`) -> names (skipping "Untitled List")
- Resolves dependency task IDs (`dependencyId`) -> `nice_id` strings
- Sets `meta.last_synced` to current UTC timestamp
- Writes schema-compliant local mirror JSON with a `_validation_checklist`

## Step 4: Verify

Check the output JSON:

- `meta.last_synced` is set to a recent timestamp
- `tasks` count matches top-level parent tasks from `list_tasks` (rows without `parentTaskId`), with subtasks nested under their parent's `subtasks[]`
- `tasks[].task_list` is never `null` (every task must belong to a list)
- `tasks[].milestone` is `null` only for retrospective done-records (acceptable)
- Spot-check 2-3 dependencies resolved to `nice_id` strings (e.g. `"NMQ-18"`), not raw IDs
- `_validation_checklist` shows expected counts

## Known gaps

- **"Untitled List" milestones**: skipped automatically by the script. Clean these up in the NiftyPM app via `niftypm_update_milestone` (rename) or `niftypm_delete_milestone` (remove).
- **Task labels and assignees without expansion**: v3 `GET /api/v3/tasks` omits `labels` and `assignees` unless you pass `expand="labels,assignees"` (`niftypm-mcp sync` does this automatically). Without `expand="labels,assignees"`, re-syncing wipes labels and assignees to empty arrays.

## Sync discipline

Once the JSON exists locally, it is the source of truth for AI work. When the NiftyPM app is updated, re-run this workflow to refresh the JSON. The `last_synced` timestamp lets agents detect staleness. Never edit the JSON by hand to reflect app changes - always re-sync from live.
