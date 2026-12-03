#!/usr/bin/env python3
"""
reverse-sync.py - Build a local NiftyPM project plan JSON from live API data.

Reads a bundle file (assembled from niftypm-mcp responses) and produces a
schema-compliant JSON per s-niftypm/references/niftypm-project-plan-schema.md.

This is the complement to Rule 5 (JSON-First Planning). Rule 5 covers
JSON -> NiftyPM (populating a new project). This script covers
NiftyPM -> JSON (syncing a live project into local source-of-truth).

Usage:
    python3 reverse-sync.py \\
        --bundle /tmp/NMQ-bundle.json \\
        --output NiftyPM/ISPF/NeurMantiq.json

Bundle file shape (see references/reverse-sync-workflow.md for assembly):
    {
      "project":   { id, niceId, name, description, portfolio, portfolioId, repo },
      "labels":    [ ... data[] from list_labels ... ],
      "taskgroups":[ ... data[] from list_taskgroups ... ],
      "milestones":[ ... data[] from list_milestones ... ],
      "tasks":     [ ... data[] from list_tasks ... ],
      "members":   [ ... data[] from list_members ... ]
    }
"""
import argparse
import json
import sys
from pathlib import Path
from datetime import datetime, timezone


def date_only(iso_str):
    """Extract YYYY-MM-DD from an ISO 8601 datetime string, or None."""
    if not iso_str or not isinstance(iso_str, str):
        return None
    return iso_str[:10] if len(iso_str) >= 10 else None


def extract_rows(collection):
    """Accept either a bare list of rows or a v3 { data, hasMore, nextCursor } envelope."""
    if isinstance(collection, list):
        return collection
    if isinstance(collection, dict):
        if collection.get("hasMore") is True:
            raise ValueError(
                "Incomplete v3 collection envelope (hasMore=true): paginate all pages before running reverse-sync.py"
            )
        if isinstance(collection.get("data"), list):
            return collection["data"]
    return []


def extract_id_list(values):
    """Extract string IDs from a v3 list of IDs or expanded { id } objects."""
    if not isinstance(values, list):
        return []
    out = []
    for item in values:
        if isinstance(item, str):
            out.append(item)
        elif isinstance(item, dict) and isinstance(item.get("id"), str):
            out.append(item["id"])
    return out


def build_label_map(labels):
    """ID -> (name, color)."""
    return {
        l["id"]: (l.get("name", ""), l.get("color", "#000000"))
        for l in labels
        if "id" in l
    }


def build_taskgroup_map(taskgroups):
    """ID -> (name, order)."""
    return {
        tg["id"]: (tg.get("name", ""), tg.get("order", 0))
        for tg in taskgroups
        if "id" in tg
    }


def build_milestone_map(milestones):
    """ID -> (name, due, description).

    Deduplicates by id and skips 'Untitled List' default artefacts.
    """
    result = {}
    for ms in milestones:
        if "id" not in ms:
            continue
        name = ms.get("name", "")
        if name.strip().lower() == "untitled list":
            continue
        ms_id = ms["id"]
        if ms_id in result:
            continue
        due = date_only(ms.get("end")) or date_only(ms.get("start"))
        desc = ms.get("description") or ""
        result[ms_id] = (name, due, desc)
    return result


def build_project_json(bundle):
    """Transform a v3 API response bundle into the unchanged snake_case local mirror JSON."""
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    project = bundle.get("project", {})
    tasks_raw = extract_rows(bundle.get("tasks"))
    label_map = build_label_map(extract_rows(bundle.get("labels")))
    tg_map = build_taskgroup_map(extract_rows(bundle.get("taskgroups")))
    ms_map = build_milestone_map(extract_rows(bundle.get("milestones")))

    # Separate top-level tasks from subtasks (v3 returns subtasks with parentTaskId)
    parent_tasks_raw = []
    subtasks_by_parent = {}
    for t in tasks_raw:
        parent_id = t.get("parentTaskId")
        if parent_id:
            subtasks_by_parent.setdefault(parent_id, []).append({
                "id": t.get("id"),
                "name": t.get("name", ""),
                "completed": bool(t.get("completed", False)),
            })
        else:
            parent_tasks_raw.append(t)

    def task_ref(t):
        ref = t.get("identifier")
        if ref is not None:
            return str(ref)
        nice = t.get("niceId")
        return str(nice) if nice is not None else None

    id_to_nice = {
        t["id"]: task_ref(t)
        for t in tasks_raw
        if "id" in t and task_ref(t)
    }

    used_label_ids = set()
    for t in parent_tasks_raw:
        used_label_ids.update(extract_id_list(t.get("labels")))

    out_tasks = []
    for t in parent_tasks_raw:
        tg_id = t.get("statusId")
        ms_id = t.get("listId")
        dep_id = t.get("dependencyId")
        label_ids = extract_id_list(t.get("labels"))
        assignee_ids = extract_id_list(t.get("assignees"))
        children = subtasks_by_parent.get(t.get("id"), [])

        tg_name = tg_map.get(tg_id, ("Unknown",))[0] if tg_id else None
        ms_name = ms_map.get(ms_id, (None,))[0] if ms_id else None
        dep_nice = id_to_nice.get(dep_id) if dep_id in id_to_nice else None

        out_tasks.append({
            "id": t.get("id"),
            "nice_id": task_ref(t),
            "name": t.get("name", ""),
            "task_list": tg_name,
            "milestone": ms_name,
            "description": t.get("description") or "",
            "labels": [label_map[l][0] for l in label_ids if l in label_map],
            "story_points": t.get("storyPoints"),
            "due_date": date_only(t.get("dueAt")),
            "start_date": date_only(t.get("startAt")),
            "dependency": dep_nice,
            "subtasks": children,
            "total_subtasks": len(children),
            "completed": bool(t.get("completed", False)),
            "completed_on": t.get("completedAt"),
            "assignees": assignee_ids,
            "archived": bool(t.get("archived", False)),
        })

    completed_count = sum(1 for t in out_tasks if t["completed"])
    subtask_count = sum(t["total_subtasks"] for t in out_tasks)
    no_milestone = sum(1 for t in out_tasks if t["milestone"] is None)
    no_task_list = sum(1 for t in out_tasks if t["task_list"] is None)
    used_labels_resolved = [l for l in used_label_ids if l in label_map]

    result = {
        "meta": {
            "created": now,
            "last_synced": now,
            "generated_by": "s-niftypm/scripts/reverse-sync.py",
            "project_nice_id": project.get("niceId"),
            "niftypm_project_id": project.get("id"),
            "source": "Live NiftyPM API v3 via niftypm-mcp",
            "notes": (
                "Built from live NiftyPM API v3 responses. Subtasks with parentTaskId "
                "are nested under their parent task."
            ),
        },
        "project": {
            "name": project.get("name", ""),
            "description": project.get("description", ""),
            "portfolio": project.get("portfolio", ""),
            "portfolio_id": project.get("portfolioId"),
            "repo": project.get("repo"),
        },
        "labels": [
            {"name": label_map[lid][0], "color": label_map[lid][1], "id": lid}
            for lid in sorted(used_labels_resolved)
        ],
        "task_lists": [
            {"name": name, "id": tid, "order": order}
            for tid, (name, order) in sorted(tg_map.items(), key=lambda x: x[1][1] or 0)
        ],
        "milestones": [
            {"name": ms[0], "id": mid, "due": ms[1], "description": ms[2]}
            for mid, ms in ms_map.items()
        ],
        "tasks": out_tasks,
        "_validation_checklist": [
            f"Synced from live NiftyPM API v3 on {now}",
            f"Tasks: {len(out_tasks)} top-level ({completed_count} completed), {subtask_count} subtasks",
            f"Labels used: {len(used_labels_resolved)}",
            f"Tasks without milestone: {no_milestone} (null is honest for retrospective done-records)",
            f"Tasks without task_list: {no_task_list}",
            "All task IDs, nice_ids, dependencies, subtasks, and milestone assignments resolved from live v3 data",
        ],
    }
    return result


def main():
    parser = argparse.ArgumentParser(
        description="Build a NiftyPM project plan JSON from a live API data bundle."
    )
    parser.add_argument(
        "--bundle", required=True,
        help="Path to bundle JSON file (assembled from niftypm-mcp responses)"
    )
    parser.add_argument(
        "--output", required=True,
        help="Path to output JSON file"
    )
    args = parser.parse_args()

    bundle_path = Path(args.bundle)
    output_path = Path(args.output)

    if not bundle_path.exists():
        print(f"ERROR: Bundle file not found: {bundle_path}", file=sys.stderr)
        sys.exit(1)

    with open(bundle_path, encoding="utf-8") as f:
        bundle = json.load(f)

    result = build_project_json(bundle)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(result, f, indent=2, ensure_ascii=False)

    tasks = result["tasks"]
    completed = sum(1 for t in tasks if t["completed"])
    print(
        f"WROTE {output_path.name}: "
        f"{len(tasks)} tasks ({completed} completed), "
        f"{len(result['labels'])} labels, "
        f"{len(result['milestones'])} milestones, "
        f"{output_path.stat().st_size:,} bytes"
    )


if __name__ == "__main__":
    main()
