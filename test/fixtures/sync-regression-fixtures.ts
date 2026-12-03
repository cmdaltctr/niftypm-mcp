/** Synthetic, deterministic v3 mirror data. No operator mirror content. */
export const PROJECT_ID = "proj1";
export const LAST_SYNCED = "2020-01-02T03:04:05Z";

export const labels = Array.from({ length: 7 }, (_, i) => ({
  id: `lab${i + 1}`, name: `Synthetic label ${i + 1}`, color: "#123456",
}));
export const taskgroups = Array.from({ length: 6 }, (_, i) => ({
  id: `group${i + 1}`, name: `Synthetic list ${i + 1}`, order: i + 1, projectId: PROJECT_ID,
}));
export const milestones = Array.from({ length: 7 }, (_, i) => ({
  id: `mile${i + 1}`, name: `Synthetic milestone ${i + 1}`,
  end: "2030-04-05T00:00:00Z", description: "Synthetic milestone description",
  isMilestone: true, projectId: PROJECT_ID,
}));
export const tasks = Array.from({ length: 48 }, (_, i) => ({
  id: `task${i + 1}`, niceId: `SYN-${i + 1}`, name: `Cloud synthetic task ${i + 1}`,
  projectId: PROJECT_ID, statusId: `group${i % 6 + 1}`, listId: `mile${i % 7 + 1}`,
  dependencyId: i === 0 ? undefined : "task1", labels: [`lab${i % 7 + 1}`],
  description: "Synthetic cloud description", storyPoints: 3, dueAt: "2030-05-06T12:00:00Z",
  startAt: "2030-05-01T12:00:00Z", total_subtasks: i < 5 ? 2 : 1,
  completed: false, completedAt: null, assignees: ["member1"], archived: false,
}));
export const subtasks = tasks.flatMap((parent, i) =>
  Array.from({ length: i < 5 ? 2 : 1 }, (_, j) => ({
    id: `child${i + 1}_${j + 1}`,
    name: `Synthetic child ${i + 1}.${j + 1}`,
    projectId: PROJECT_ID,
    parentTaskId: parent.id,
    completed: false,
  })),
);
export const tasksWithSubtasks = [...tasks, ...subtasks];

// Expected mirror fields are seeded explicitly, independently of buildProjectJson.
export const syntheticMirror = {
  meta: {
    created: "2019-01-01T00:00:00Z", last_synced: LAST_SYNCED,
    generated_by: "synthetic-fixture", project_nice_id: "SYN", niftypm_project_id: PROJECT_ID,
    source: "Synthetic regression data", notes: "Local enrichment retained", custom_meta: "keep",
  },
  project: {
    name: "Stored synthetic project", description: "Stored synthetic description",
    portfolio: "Synthetic portfolio", portfolio_id: "portfolio1", repo: "https://example.invalid/synthetic",
  },
  labels: labels.map((l) => ({ id: l.id, name: l.name, color: l.color, local_label: "keep" })),
  task_lists: taskgroups.map((g) => ({ id: g.id, name: g.name, order: g.order, local_list: "keep" })),
  milestones: milestones.map((m) => ({
    id: m.id, name: m.name, due: "2030-04-05", description: m.description, local_milestone: "keep",
  })),
  tasks: Array.from({ length: 48 }, (_, i) => ({
    id: `task${i + 1}`, nice_id: `SYN-${i + 1}`, name: `Stored synthetic task ${i + 1}`,
    task_list: `Synthetic list ${i % 6 + 1}`, milestone: `Synthetic milestone ${i % 7 + 1}`,
    description: "Stored synthetic description", labels: [`Synthetic label ${i % 7 + 1}`],
    story_points: 1, due_date: null, start_date: null, dependency: i === 0 ? null : "SYN-1",
    subtasks: Array.from({ length: i < 5 ? 2 : 1 }, (_, j) => ({
      id: `child${i + 1}_${j + 1}`, name: `Synthetic child ${i + 1}.${j + 1}`, completed: false,
    })),
    subtask_details: { source: "Synthetic local enrichment", checked: true },
    total_subtasks: i < 5 ? 2 : 1, completed: false, completed_on: null, assignees: ["member1"],
    archived: false, local_note: "Retain local-only field",
  })),
  _validation_checklist: ["Synthetic checklist stays unchanged for targeted writes"],
  custom_top_level: { preserve: true },
};

/** Return a fresh mutable mirror for each isolated test. */
export function mirrorFixture(): typeof syntheticMirror {
  return structuredClone(syntheticMirror);
}

/** Verified v3 endpoint wrappers with cursor pagination. Bare API arrays are deliberately absent. */
export function collectionResponse(url: URL): unknown {
  const start = Number(url.searchParams.get("cursor") || 0);
  const limit = Number(url.searchParams.get("limit") || 200);
  const page = (rows: unknown[]) => {
    const slice = rows.slice(start, start + limit);
    const hasMore = start + limit < rows.length;
    return {
      data: slice,
      hasMore,
      nextCursor: hasMore ? String(start + limit) : null,
      limit,
    };
  };
  switch (url.pathname) {
    case "/api/v3/tasks": return page(tasksWithSubtasks);
    case "/api/v3/labels": return page(labels);
    case "/api/v3/statuses": return page(taskgroups);
    case "/api/v3/lists": return page(milestones);
    case "/api/v3/projects/proj1":
      return { id: PROJECT_ID, name: "Cloud synthetic project", description: "Cloud synthetic description" };
    default: throw new Error(`Unexpected synthetic HTTP route: ${url.pathname}`);
  }
}
