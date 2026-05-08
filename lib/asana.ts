import fs from "fs/promises";
import path from "path";
import type { AsanaItem, EmailSummary } from "./types";

const TOKEN_PATH = path.join(process.cwd(), ".token-store", "asana.json");
const ASANA_BASE_URL = "https://app.asana.com/api/1.0";
const MYCLAW_PROJECT_NAME = "myClaw TODO";

type AsanaConfig = {
  token: string;
};

type AsanaWorkspace = {
  gid: string;
  name?: string;
};

type AsanaProject = {
  gid: string;
  name?: string;
  workspace?: { gid: string };
};

type AsanaSection = {
  gid: string;
  name?: string;
};

type AsanaEnumOption = {
  gid: string;
  name?: string;
};

type AsanaCustomField = {
  gid: string;
  name?: string;
  resource_subtype?: string;
  enum_options?: AsanaEnumOption[];
};

type AsanaProjectDetails = {
  custom_field_settings?: Array<{
    custom_field?: AsanaCustomField;
  }>;
};

type AsanaTask = {
  gid: string;
  name?: string;
  notes?: string;
  memberships?: Array<{ section?: { name?: string } }>;
  completed?: boolean;
  due_on?: string | null;
  due_at?: string | null;
  permalink_url?: string;
  modified_at?: string;
};

export async function saveAsanaToken(token: string): Promise<void> {
  await fs.mkdir(path.dirname(TOKEN_PATH), { recursive: true });
  await fs.writeFile(TOKEN_PATH, JSON.stringify({ token }, null, 2));
}

export async function loadAsanaConfig(): Promise<AsanaConfig | null> {
  try {
    const raw = await fs.readFile(TOKEN_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<AsanaConfig>;
    if (!parsed.token) return null;
    return { token: parsed.token };
  } catch {
    return null;
  }
}

async function getAsanaToken(): Promise<string | null> {
  if (process.env.ASANA_API_TOKEN) return process.env.ASANA_API_TOKEN;
  const config = await loadAsanaConfig();
  return config?.token ?? null;
}

function getConfiguredWorkspaceGid(): string | null {
  return process.env.ASANA_WORKSPACE_GID ?? null;
}

function getConfiguredProjectGid(): string | null {
  return process.env.ASANA_PROJECT_GID ?? null;
}

export async function isAsanaConnected(): Promise<boolean> {
  const token = await getAsanaToken();
  if (!token) return false;
  try {
    const res = await fetch(`${ASANA_BASE_URL}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function asanaGet<T>(pathWithQuery: string, token: string): Promise<T> {
  const res = await fetch(`${ASANA_BASE_URL}${pathWithQuery}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Asana API error ${res.status}${text ? `: ${text}` : ""}`);
  }

  const json = (await res.json()) as { data: T };
  return json.data;
}

async function asanaPost<T>(pathName: string, body: unknown, token: string): Promise<T> {
  const res = await fetch(`${ASANA_BASE_URL}${pathName}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Asana API error ${res.status}${text ? `: ${text}` : ""}`);
  }

  const json = (await res.json()) as { data: T };
  return json.data;
}

async function asanaPut<T>(pathName: string, body: unknown, token: string): Promise<T> {
  const res = await fetch(`${ASANA_BASE_URL}${pathName}`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Asana API error ${res.status}${text ? `: ${text}` : ""}`);
  }

  const json = (await res.json()) as { data: T };
  return json.data;
}

async function resolveWorkspaceId(token: string): Promise<string | null> {
  const configuredWorkspace = getConfiguredWorkspaceGid();
  if (configuredWorkspace) return configuredWorkspace;
  const workspaces = await asanaGet<AsanaWorkspace[]>("/workspaces?limit=1", token);
  return workspaces[0]?.gid ?? null;
}

async function resolveProjectContext(token: string): Promise<{ projectId: string; workspaceId: string } | null> {
  const configuredProject = getConfiguredProjectGid();

  if (configuredProject) {
    try {
      const project = await asanaGet<AsanaProject>(
        `/projects/${configuredProject}?opt_fields=gid,name,workspace.gid`,
        token,
      );
      const workspaceId = project.workspace?.gid ?? (await resolveWorkspaceId(token));
      if (!workspaceId) return null;
      return { projectId: project.gid, workspaceId };
    } catch {
      // Fall through when configured project was deleted or inaccessible.
    }
  }

  const workspaceId = await resolveWorkspaceId(token);
  if (!workspaceId) return null;

  const projects = await asanaGet<AsanaProject[]>(
    `/projects?workspace=${workspaceId}&archived=false&limit=100&opt_fields=gid,name`,
    token,
  );

  const existing = projects.find((p) => (p.name ?? "").trim().toLowerCase() === MYCLAW_PROJECT_NAME.toLowerCase());
  if (existing?.gid) {
    return { projectId: existing.gid, workspaceId };
  }

  const created = await asanaPost<AsanaProject>(
    "/projects",
    {
      data: {
        workspace: workspaceId,
        name: MYCLAW_PROJECT_NAME,
        notes: "Auto-created by myClaw to track email action tasks.",
      },
    },
    token,
  );

  return { projectId: created.gid, workspaceId };
}

async function fetchProjectTasks(token: string, projectId: string): Promise<AsanaItem[]> {
  const params = new URLSearchParams({
    project: projectId,
    limit: "100",
    completed_since: "now",
    opt_fields: "gid,name,notes,completed,due_on,due_at,permalink_url,modified_at",
  });

  const tasks = await asanaGet<AsanaTask[]>(`/tasks?${params.toString()}`, token);
  const items: AsanaItem[] = [];

  for (const task of tasks) {
    if (!task.name) continue;
    items.push({
      id: task.gid,
      title: task.name,
      status: task.completed ? "Completed" : "Open",
      dueDate: task.due_on ?? task.due_at ?? undefined,
      priority: undefined,
      url: task.permalink_url ?? `https://app.asana.com/0/${projectId}/${task.gid}`,
      lastEdited: task.modified_at ?? new Date().toISOString(),
    });
  }

  return items.slice(0, 60);
}

async function ensureTodoSection(token: string, projectId: string): Promise<string | null> {
  const sections = await asanaGet<AsanaSection[]>(
    `/projects/${projectId}/sections?limit=50&opt_fields=gid,name`,
    token,
  );

  const existing = sections.find((s) => {
    const name = (s.name ?? "").trim().toLowerCase();
    return name === "to do" || name === "todo" || name === "backlog";
  });

  if (existing?.gid) return existing.gid;

  const created = await asanaPost<AsanaSection>(
    "/sections",
    {
      data: {
        project: projectId,
        name: "To Do",
      },
    },
    token,
  );

  return created.gid ?? null;
}

function pickEnumOptionId(options: AsanaEnumOption[] | undefined, targets: string[]): string | null {
  if (!options || options.length === 0) return null;
  const normalizedTargets = targets.map((t) => t.toLowerCase());
  for (const option of options) {
    const name = (option.name ?? "").toLowerCase();
    if (normalizedTargets.some((target) => name.includes(target))) {
      return option.gid;
    }
  }
  return null;
}

async function buildCustomFieldsForTask(
  token: string,
  projectId: string,
  importance: EmailSummary["importance"],
): Promise<Record<string, string> | undefined> {
  try {
    const project = await asanaGet<AsanaProjectDetails>(
      `/projects/${projectId}?opt_fields=custom_field_settings.custom_field.gid,custom_field_settings.custom_field.name,custom_field_settings.custom_field.resource_subtype,custom_field_settings.custom_field.enum_options.gid,custom_field_settings.custom_field.enum_options.name`,
      token,
    );

    const customFields = project.custom_field_settings
      ?.map((s) => s.custom_field)
      .filter((f): f is AsanaCustomField => Boolean(f?.gid)) ?? [];

    const values: Record<string, string> = {};

    const priorityField = customFields.find((f) => (f.name ?? "").toLowerCase().includes("priority"));
    if (priorityField?.gid && priorityField.resource_subtype === "enum") {
      const priorityOption =
        importance === "high"
          ? pickEnumOptionId(priorityField.enum_options, ["p1", "high", "urgent"])
          : importance === "medium"
            ? pickEnumOptionId(priorityField.enum_options, ["p2", "medium", "normal"])
            : pickEnumOptionId(priorityField.enum_options, ["p3", "low", "later"]);
      if (priorityOption) values[priorityField.gid] = priorityOption;
    }

    const statusField = customFields.find((f) => {
      const name = (f.name ?? "").toLowerCase();
      return name.includes("status") || name.includes("stage");
    });
    if (statusField?.gid && statusField.resource_subtype === "enum") {
      const statusOption = pickEnumOptionId(statusField.enum_options, ["to do", "todo", "open", "not started", "new"]);
      if (statusOption) values[statusField.gid] = statusOption;
    }

    return Object.keys(values).length > 0 ? values : undefined;
  } catch {
    return undefined;
  }
}

export async function fetchAsanaTasks(): Promise<AsanaItem[]> {
  const token = await getAsanaToken();
  if (!token) throw new Error("Asana not connected. Set ASANA_API_TOKEN in .env.local");

  const context = await resolveProjectContext(token);
  if (!context) return [];
  await ensureTodoSection(token, context.projectId).catch(() => null);
  return fetchProjectTasks(token, context.projectId);
}

function normalizeTitle(value: string): string {
  return value.toLowerCase().replace(/\s+/g, " ").trim();
}

function extractEmailMarker(notes?: string): string | null {
  if (!notes) return null;
  const match = notes.match(/myClawEmailId:([^\s]+)/i);
  return match?.[1] ?? null;
}

async function backfillMyClawTasks(
  token: string,
  projectTasks: AsanaTask[],
  todoSectionId: string | null,
): Promise<void> {
  for (const task of projectTasks) {
    const title = task.name ?? "";
    if (!title.startsWith("[myClaw]")) continue;

    const currentNotes = task.notes ?? "";
    const hasStatus = /Status:\s*Open/i.test(currentNotes);
    const hasPriority = /Priority:\s*P[123]/i.test(currentNotes);

    if (!hasStatus || !hasPriority) {
      const newNotes =
        `Status: Open\nPriority: P2\n\n${currentNotes}`.trim();
      await asanaPut<AsanaTask>(
        `/tasks/${task.gid}`,
        { data: { notes: newNotes } },
        token,
      ).catch(() => null);
    }

    if (todoSectionId) {
      const currentSection = task.memberships?.[0]?.section?.name?.toLowerCase() ?? "";
      if (currentSection !== "to do" && currentSection !== "todo") {
        await asanaPost<Record<string, never>>(
          `/sections/${todoSectionId}/addTask`,
          { data: { task: task.gid } },
          token,
        ).catch(() => null);
      }
    }
  }
}

export async function syncEmailActionsToAsana(
  emails: EmailSummary[],
  existingAsanaItems: AsanaItem[],
): Promise<AsanaItem[]> {
  const token = await getAsanaToken();
  if (!token) return existingAsanaItems;

  const context = await resolveProjectContext(token);
  if (!context) return existingAsanaItems;
  const todoSectionId = await ensureTodoSection(token, context.projectId).catch(() => null);

  const projectItems = await fetchProjectTasks(token, context.projectId);
  const existingTitles = new Set(
    [...existingAsanaItems, ...projectItems].map((i) => normalizeTitle(i.title)),
  );
  const rawProjectTasks = await asanaGet<AsanaTask[]>(
    `/tasks?${new URLSearchParams({
      project: context.projectId,
      limit: "100",
      completed_since: "now",
      opt_fields: "gid,name,notes,memberships.section.name",
    }).toString()}`,
    token,
  );

  await backfillMyClawTasks(token, rawProjectTasks, todoSectionId);

  const refreshedRawProjectTasks = await asanaGet<AsanaTask[]>(
    `/tasks?${new URLSearchParams({
      project: context.projectId,
      limit: "100",
      completed_since: "now",
      opt_fields: "gid,name,notes,memberships.section.name",
    }).toString()}`,
    token,
  );
  const existingMarkers = new Set(
    refreshedRawProjectTasks
      .map((t) => extractEmailMarker(t.notes))
      .filter((v): v is string => Boolean(v)),
  );

  const candidates = emails
    .filter((e) => e.hasActionItem || e.category === "action-required")
    .slice(0, 5)
    .map((e) => {
      const shortAction = (e.actionItem ?? e.oneLiner ?? e.subject).slice(0, 120);
      const marker = e.threadId || e.id;
      const priority = e.importance === "high" ? "P1" : e.importance === "medium" ? "P2" : "P3";
      return {
        title: `[myClaw] ${shortAction}`,
        marker,
        importance: e.importance,
        notes:
          `Status: Open\n` +
          `Priority: ${priority}\n\n` +
          `From: ${e.from}\n` +
          `Subject: ${e.subject}\n` +
          `Action: ${e.actionItem ?? "Review and respond"}\n\n` +
          `Summary: ${e.oneLiner ?? e.snippet}\n\n` +
          `myClawEmailId:${marker}`,
        due_on: e.importance === "high"
          ? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
          : undefined,
      };
    })
    .filter((c) => !existingTitles.has(normalizeTitle(c.title)) && !existingMarkers.has(c.marker));

  const dedupedCandidates: typeof candidates = [];
  const seenCandidateTitles = new Set<string>();
  for (const candidate of candidates) {
    const key = normalizeTitle(candidate.title);
    if (seenCandidateTitles.has(key)) continue;
    seenCandidateTitles.add(key);
    dedupedCandidates.push(candidate);
  }

  for (const c of dedupedCandidates) {
    try {
      const customFields = await buildCustomFieldsForTask(token, context.projectId, c.importance);
      await asanaPost<AsanaTask>(
        "/tasks",
        {
          data: {
            workspace: context.workspaceId,
            assignee: "me",
            name: c.title,
            notes: c.notes,
            due_on: c.due_on,
            projects: [context.projectId],
            ...(todoSectionId
              ? { memberships: [{ project: context.projectId, section: todoSectionId }] }
              : {}),
            ...(customFields ? { custom_fields: customFields } : {}),
          },
        },
        token,
      );
    } catch {
      // Continue on partial sync failures.
    }
  }

  return fetchProjectTasks(token, context.projectId);
}
