import type { NiftyPMClient } from "./client.js";
import type { Bundle, BundleProject, BundleTask, ProjectJsonTask } from "./reverse-sync.js";

export type Collection = "tasks" | "labels" | "taskgroups" | "milestones" | "projects" | "members";
const PAGE_SIZE = 200;
const ID = /^[a-zA-Z0-9_!-]+$/;

const V3_PATHS: Record<Collection, string> = {
  tasks: "/tasks",
  labels: "/labels",
  taskgroups: "/statuses",
  milestones: "/lists",
  projects: "/projects",
  members: "/members",
};

/** Identify trusted local validation messages without exposing external error bodies. */
export class SyncError extends Error {}

/** Return a diagnostic that cannot include an upstream body or filesystem exception. */
export function syncFailure(error: unknown): string {
  return error instanceof SyncError ? error.message : "Local sync failed; the existing mirror was preserved.";
}

/** Recognise JSON records before accessing boundary fields. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Validate identifiers used in API paths and project bindings. */
export function validId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

function readOptionalString(row: Record<string, unknown>, keys: string[], collection: Collection): string | undefined {
  for (const key of keys) {
    if (!Object.hasOwn(row, key) || row[key] == null) continue;
    if (typeof row[key] !== "string") {
      throw new SyncError(`Invalid ${collection} field; sync was refused.`);
    }
    return row[key] as string;
  }
  return undefined;
}

function readTaskNiceId(row: Record<string, unknown>): string | undefined {
  if (Object.hasOwn(row, "identifier") && row.identifier != null) {
    if (typeof row.identifier !== "string") {
      throw new SyncError("Invalid tasks field; sync was refused.");
    }
    return row.identifier;
  }
  if (Object.hasOwn(row, "niceId") && row.niceId != null) {
    if (typeof row.niceId === "string") return row.niceId;
    if (typeof row.niceId === "number" && Number.isFinite(row.niceId)) {
      return String(row.niceId);
    }
    throw new SyncError("Invalid tasks field; sync was refused.");
  }
  return readOptionalString(row, ["nice_id"], "tasks");
}

function readOptionalNullableString(row: Record<string, unknown>, keys: string[], collection: Collection): string | null | undefined {
  let sawNull = false;
  for (const key of keys) {
    if (!Object.hasOwn(row, key)) continue;
    if (row[key] === null) {
      sawNull = true;
      continue;
    }
    if (row[key] === undefined) continue;
    if (typeof row[key] !== "string") {
      throw new SyncError(`Invalid ${collection} field; sync was refused.`);
    }
    return row[key] as string;
  }
  return sawNull ? null : undefined;
}

function readIdList(value: unknown): string[] | undefined {
  if (value == null) return undefined;
  if (!Array.isArray(value)) throw new SyncError("Invalid task references; sync was refused.");
  const out: string[] = [];
  for (const item of value) {
    if (validId(item)) {
      out.push(item);
    } else if (isRecord(item) && validId(item.id)) {
      out.push(item.id);
    } else {
      throw new SyncError("Invalid task references; sync was refused.");
    }
  }
  return out;
}

function checkOwnership(row: Record<string, unknown>, projectId?: string): void {
  if (!projectId) return;
  for (const key of ["project", "project_id", "projectId"]) {
    if (row[key] != null && row[key] !== projectId) {
      throw new SyncError("Fetched project ownership conflicts with the mirror.");
    }
  }
}

interface NormalizedTaskRow extends BundleTask {
  _parentTaskId?: string;
}

function normalizeRow(value: unknown, collection: Collection, projectId?: string): Record<string, unknown> {
  if (!isRecord(value) || !validId(value.id)) {
    throw new SyncError(`Invalid ${collection} record; sync was refused.`);
  }
  checkOwnership(value, projectId);

  if (collection === "labels") {
    return {
      id: value.id,
      name: readOptionalString(value, ["name"], collection),
      color: readOptionalString(value, ["color"], collection),
    };
  }

  if (collection === "taskgroups") {
    const order = value.order;
    if (order != null && (typeof order !== "number" || !Number.isFinite(order))) {
      throw new SyncError("Invalid taskgroups number; sync was refused.");
    }
    return {
      id: value.id,
      name: readOptionalString(value, ["name"], collection),
      order: order ?? undefined,
    };
  }

  if (collection === "milestones") {
    return {
      id: value.id,
      name: readOptionalString(value, ["name"], collection),
      description: readOptionalString(value, ["description"], collection),
      start: readOptionalString(value, ["start"], collection),
      end: readOptionalString(value, ["end"], collection),
    };
  }

  if (collection === "projects") {
    return {
      id: value.id,
      nice_id: readOptionalString(value, ["niceId", "nice_id"], collection),
      name: readOptionalString(value, ["name"], collection),
      description: readOptionalString(value, ["description"], collection),
      portfolio: readOptionalString(value, ["portfolio"], collection),
      portfolio_id: readOptionalString(value, ["portfolioId", "portfolio_id"], collection),
      repo: readOptionalString(value, ["repo"], collection),
    };
  }

  if (collection === "members") {
    return {
      id: value.id,
      name: readOptionalString(value, ["name"], collection),
      email: readOptionalString(value, ["email"], collection),
    };
  }

  // Tasks: validate and map v3 camelCase (with snake_case fallback) to BundleTask
  const totalSubtasks = value.total_subtasks;
  if (totalSubtasks != null && (typeof totalSubtasks !== "number" || !Number.isFinite(totalSubtasks))) {
    throw new SyncError("Invalid tasks number; sync was refused.");
  }

  const estimate = Object.hasOwn(value, "storyPoints") ? value.storyPoints : value.story_points;
  if (
    estimate != null &&
    typeof estimate !== "string" &&
    (typeof estimate !== "number" || !Number.isFinite(estimate))
  ) {
    throw new SyncError("Invalid task estimate; sync was refused.");
  }

  for (const key of ["completed", "archived"]) {
    if (value[key] != null && typeof value[key] !== "boolean") {
      throw new SyncError("Invalid task status; sync was refused.");
    }
  }

  const parentTaskId = readOptionalString(value, ["parentTaskId", "parent_task_id"], collection);
  const normalized: NormalizedTaskRow = {
    id: value.id,
    nice_id: readTaskNiceId(value),
    name: readOptionalString(value, ["name"], collection),
    description: readOptionalString(value, ["description"], collection),
    task_group: readOptionalString(value, ["statusId", "task_group"], collection),
    milestone: readOptionalString(value, ["listId", "milestone"], collection),
    dependency: readOptionalString(value, ["dependencyId", "dependency"], collection),
    due_date: readOptionalNullableString(value, ["dueAt", "due_date"], collection),
    start_date: readOptionalNullableString(value, ["startAt", "start_date"], collection),
    completed_on: readOptionalNullableString(value, ["completedAt", "completed_on"], collection),
    story_points: (estimate as number | string | null | undefined) ?? null,
    labels: readIdList(value.labels),
    assignees: readIdList(value.assignees),
    total_subtasks: typeof totalSubtasks === "number" ? totalSubtasks : undefined,
    completed: typeof value.completed === "boolean" ? value.completed : undefined,
    archived: typeof value.archived === "boolean" ? value.archived : undefined,
  };
  if (parentTaskId) {
    normalized._parentTaskId = parentTaskId;
  }
  return normalized as unknown as Record<string, unknown>;
}

function buildV3Query(collection: Collection, params: Record<string, unknown>): Record<string, unknown> {
  const query: Record<string, unknown> = {};
  if (collection !== "labels" && collection !== "members" && collection !== "projects") {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null) continue;
      if (key === "project_id") {
        query.projectId = value;
      } else if (key === "is_list") {
        continue;
      } else {
        query[key] = value;
      }
    }
  }
  if (collection === "tasks" && query.expand === undefined) {
    query.expand = "labels,assignees";
  }
  query.limit = PAGE_SIZE;
  return query;
}

/**
 * Fetch a complete validated v3 collection using cursor pagination (v3ListAll, limit=200).
 * For tasks, rows with parentTaskId are nested under their parent task so top-level
 * tasks preserve legacy mirror semantics (ADR-001).
 */
export async function fetchCollection<T extends { id?: string }>(
  client: NiftyPMClient,
  collection: Collection,
  params: Record<string, unknown> = {},
  projectId?: string,
): Promise<T[]> {
  const path = V3_PATHS[collection];
  const query = buildV3Query(collection, params);
  const rawRows: unknown[] = await client.v3ListAll(path, query);

  const ids = new Set<string>();
  const normalized: Record<string, unknown>[] = [];
  for (const value of rawRows) {
    const row = normalizeRow(value, collection, projectId);
    const id = row.id as string;
    if (ids.has(id)) throw new SyncError(`Repeated ${collection} IDs; sync was refused.`);
    ids.add(id);
    normalized.push(row);
  }

  if (collection !== "tasks") {
    return normalized as T[];
  }

  // Nest subtasks (rows with parentTaskId) under their parent task.
  const parents: NormalizedTaskRow[] = [];
  const childrenByParent = new Map<string, Array<{ id: string; name: string; completed: boolean }>>();
  for (const row of normalized as unknown as NormalizedTaskRow[]) {
    if (row._parentTaskId) {
      const list = childrenByParent.get(row._parentTaskId) ?? [];
      list.push({
        id: row.id,
        name: row.name ?? "",
        completed: Boolean(row.completed),
      });
      childrenByParent.set(row._parentTaskId, list);
    } else {
      parents.push(row);
    }
  }

  for (const parent of parents) {
    const children = childrenByParent.get(parent.id);
    if (children && children.length > 0) {
      parent.subtasks = children;
      if (parent.total_subtasks === undefined) {
        parent.total_subtasks = children.length;
      }
    }
  }

  return parents as unknown as T[];
}

/** Read and validate one project's metadata from v3 before building its mirror. */
export async function fetchProject(client: NiftyPMClient, projectId: string): Promise<BundleProject> {
  if (!validId(projectId)) throw new SyncError("Invalid mirror project ID.");
  const response = await client.v3Get<unknown>(`/projects/${projectId}`);
  const project = normalizeRow(response, "projects");
  if (project.id !== projectId) throw new SyncError("Fetched project metadata belongs to another project.");
  return project as BundleProject;
}

/** Fetch all project lists and milestones in one v3 /lists call. */
export async function fetchMilestones(
  client: NiftyPMClient,
  projectId: string,
): Promise<NonNullable<Bundle["milestones"]>> {
  return fetchCollection<NonNullable<Bundle["milestones"]>[number]>(
    client,
    "milestones",
    { projectId },
    projectId,
  );
}

/** Fetch a full project snapshot from v3 while keeping top-level mirror task semantics. */
export async function fetchBundle(client: NiftyPMClient, project: BundleProject): Promise<Bundle> {
  const projectId = project.id;
  if (!validId(projectId)) throw new SyncError("Invalid selected project ID.");
  const [labels, taskgroups, milestones, tasks, members] = await Promise.all([
    fetchCollection<NonNullable<Bundle["labels"]>[number]>(client, "labels"),
    fetchCollection<NonNullable<Bundle["taskgroups"]>[number]>(client, "taskgroups", { projectId }, projectId),
    fetchMilestones(client, projectId),
    fetchCollection<BundleTask>(client, "tasks", { projectId }, projectId),
    fetchCollection<NonNullable<Bundle["members"]>[number]>(client, "members"),
  ]);
  return { project, labels, taskgroups, milestones, tasks, members };
}

/**
 * Retain local enrichment while refreshing all fields owned by the task transformer.
 * Preserves legacy string story_points only when the fresh v3 value is null (Decision 9).
 */
export function mergeTasks(previous: ProjectJsonTask[], fresh: ProjectJsonTask[]): ProjectJsonTask[] {
  const old = new Map(previous.map((task) => [task.id, task]));
  return fresh.map((task) => {
    const local = old.get(task.id);
    if (!local) return task;

    const storyPoints =
      task.story_points !== null && task.story_points !== undefined
        ? task.story_points
        : typeof local.story_points === "string"
          ? local.story_points
          : null;

    let subtasks = local.subtasks ?? task.subtasks;
    if (Array.isArray(task.subtasks) && task.subtasks.length > 0) {
      const oldSubs = new Map(
        (Array.isArray(local.subtasks) ? local.subtasks : [])
          .filter((s) => isRecord(s) && typeof s.id === "string")
          .map((s) => [s.id as string, s]),
      );
      subtasks = task.subtasks.map((sub) => {
        const prevSub = isRecord(sub) && typeof sub.id === "string" ? oldSubs.get(sub.id) : undefined;
        return prevSub ? { ...prevSub, ...sub } : sub;
      });
    } else if (Array.isArray(task.subtasks) && task.subtasks.length === 0 && task.total_subtasks === 0) {
      subtasks = [];
    }

    return {
      ...local,
      ...task,
      story_points: storyPoints,
      subtasks,
    };
  });
}
