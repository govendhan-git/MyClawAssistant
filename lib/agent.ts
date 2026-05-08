import { StateGraph, Annotation, END } from "@langchain/langgraph";
import { ChatOllama } from "@langchain/ollama";
import { HumanMessage } from "@langchain/core/messages";
import { fetchUnreadEmails, isGmailConnected } from "./gmail";
import { fetchAsanaTasks, isAsanaConnected, syncEmailActionsToAsana } from "./asana";
import type {
  AgentGraphState,
  EmailSummary,
  EmailImportance,
  EmailCategory,
  AsanaItem,
  Task,
  Priority,
} from "./types";

// ─── Graph state ──────────────────────────────────────────────────────────────

const GraphState = Annotation.Root({
  emails: Annotation<EmailSummary[]>({ reducer: (_, v) => v, default: () => [] }),
  asanaItems: Annotation<AsanaItem[]>({ reducer: (_, v) => v, default: () => [] }),
  tasks: Annotation<Task[]>({ reducer: (_, v) => v, default: () => [] }),
  focusSummary: Annotation<string>({ reducer: (_, v) => v, default: () => "" }),
  keyInsight: Annotation<string>({ reducer: (_, v) => v, default: () => "" }),
  errors: Annotation<string[]>({ reducer: (a, b) => [...a, ...b], default: () => [] }),
  step: Annotation<string>({ reducer: (_, v) => v, default: () => "idle" }),
});

// ─── LLM ──────────────────────────────────────────────────────────────────────

function getLLM(mode: "analysis" | "fast" = "analysis") {
  const analysisModel = process.env.OLLAMA_ANALYSIS_MODEL ?? "qwen3.5:9b";
  const fastModel = process.env.OLLAMA_FAST_MODEL ?? analysisModel;
  return new ChatOllama({
    baseUrl: process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434",
    model: mode === "fast" ? fastModel : analysisModel,
    temperature: 0.2,
    keepAlive: "10m",
  });
}

// ─── JSON extraction (handles <think> tokens from qwen3 / deepseek-r1) ─────────

function extractJSON(raw: string): string {
  const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const start = stripped.indexOf("{");
  if (start === -1) throw new Error("No JSON object in LLM response");
  let depth = 0;
  for (let i = start; i < stripped.length; i++) {
    if (stripped[i] === "{") depth++;
    else if (stripped[i] === "}") {
      depth--;
      if (depth === 0) return stripped.slice(start, i + 1);
    }
  }
  throw new Error("Malformed JSON in LLM response");
}

function extractJSONArray(raw: string): string {
  const stripped = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const start = stripped.indexOf("[");
  const end = stripped.lastIndexOf("]");
  if (start === -1 || end === -1) throw new Error("No JSON array in LLM response");
  return stripped.slice(start, end + 1);
}

// ─── Nodes ────────────────────────────────────────────────────────────────────

async function fetchGmailNode(_state: typeof GraphState.State) {
  const connected = await isGmailConnected();
  if (!connected) {
    return { step: "fetch_gmail:skipped", emails: [] as EmailSummary[] };
  }
  try {
    const emails = await fetchUnreadEmails(20);
    return { step: "fetch_gmail:done", emails };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { step: "fetch_gmail:error", errors: [`Gmail: ${message}`], emails: [] as EmailSummary[] };
  }
}

async function fetchAsanaNode(_state: typeof GraphState.State) {
  const connected = await isAsanaConnected();
  if (!connected) {
    return { step: "fetch_asana:skipped", asanaItems: [] as AsanaItem[] };
  }
  try {
    const asanaItems = await fetchAsanaTasks();
    return { step: "fetch_asana:done", asanaItems };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { step: "fetch_asana:error", errors: [`Asana: ${message}`], asanaItems: [] as AsanaItem[] };
  }
}

async function enrichEmailsNode(state: typeof GraphState.State) {
  const { emails } = state;
  if (emails.length === 0) return { step: "enrich_emails:skipped", emails };

  const llm = getLLM("fast");
  const inputEmails = emails.slice(0, 12);
  const BATCH_SIZE = 4;
  const parsedAll: Array<{
    idx?: number;
    importance?: string;
    category?: string;
    oneLiner?: string;
    actionItem?: string | null;
    replySuggestion?: string | null;
  }> = [];

  const batchStarts = Array.from({ length: Math.ceil(inputEmails.length / BATCH_SIZE) }, (_, i) => i * BATCH_SIZE);
  const batchJobs = batchStarts.map(async (start) => {
    const batch = inputEmails.slice(start, start + BATCH_SIZE);
    const emailList = batch
      .map(
        (e, i) =>
          `[${start + i}] id="${e.id}"\nSubject: ${e.subject}\nFrom: ${e.from}\nDate: ${e.date}\nSnippet: ${e.snippet.slice(0, 180)}`,
      )
      .join("\n\n");

    const prompt = `You are an email triage assistant. Analyse these emails and return ONLY a JSON array — no explanation, no markdown.

Today is ${new Date().toDateString()}.

${emailList}

Return a JSON array with one object per email (same order):
[
  {
    "idx": ${start},
    "importance": "high|medium|low",
    "category": "action-required|meeting|project|fyi|newsletter|other",
    "oneLiner": "<one sentence digest>",
    "actionItem": "<what user must do, or null>",
    "replySuggestion": "<short draft reply starting Hi [Name], or null if no reply needed>"
  }
]

Rules:
- high = needs reply or action within 24h
- medium = needs attention this week
- low = newsletters, automated, FYI
- replySuggestion: write a real draft, 2-4 sentences, professional tone. null if no reply needed.`;

    const response = await llm.invoke([new HumanMessage(prompt)]);
    const raw = response.content as string;
    return JSON.parse(extractJSONArray(raw)) as Array<{
      idx?: number;
      importance?: string;
      category?: string;
      oneLiner?: string;
      actionItem?: string | null;
      replySuggestion?: string | null;
    }>;
  });

  const settled = await Promise.allSettled(batchJobs);
  for (const item of settled) {
    if (item.status === "fulfilled") {
      parsedAll.push(...item.value);
    }
  }

  if (parsedAll.length === 0) {
    return {
      step: "enrich_emails:error",
      errors: ["Email enrichment: no valid model output"],
      emails,
    };
  }

  const enriched: EmailSummary[] = inputEmails.map((email, i) => {
    const a = parsedAll.find((p) => (p.idx ?? i) === i) ?? parsedAll[i];
    if (!a) return email;
    return {
      ...email,
      importance: (["high", "medium", "low"].includes(a.importance ?? "")
        ? a.importance
        : "medium") as EmailImportance,
      category: (
        ["action-required", "meeting", "project", "fyi", "newsletter", "other"].includes(
          a.category ?? "",
        )
          ? a.category
          : "other"
      ) as EmailCategory,
      oneLiner: a.oneLiner ?? undefined,
      actionItem: a.actionItem ?? undefined,
      replySuggestion: a.replySuggestion ?? undefined,
      hasActionItem: a.category === "action-required" || !!a.actionItem,
    };
  });

  return { step: "enrich_emails:done", emails: enriched };
}

async function analyzeNode(state: typeof GraphState.State) {
  const { emails, asanaItems } = state;
  const hasData = emails.length > 0 || asanaItems.length > 0;

  if (!hasData) {
    return {
      step: "analyze:no_data",
      focusSummary:
        "No recent items were found from your connected sources for this run.",
      keyInsight:
        "If Gmail is connected, check account permissions and try again. Asana is optional.",
      tasks: [],
    };
  }

  const llm = getLLM("fast");

  const emailSection =
    emails.length > 0
      ? `## Emails (${emails.length})\n` +
        emails
          .slice(0, 12)
          .map(
            (e, i) =>
              `${i + 1}. [${e.importance ?? "?"}] [${e.category ?? "?"}] "${e.subject}" from ${e.from}\n   Action: ${e.actionItem ?? "none"}`,
          )
          .join("\n")
      : "## Emails\nNone.";

  const asanaSection =
    asanaItems.length > 0
      ? `## Asana Tasks (${asanaItems.length})\n` +
        asanaItems
          .slice(0, 10)
          .map(
            (n, i) =>
              `${i + 1}. "${n.title}" | Status: ${n.status ?? "N/A"} | Due: ${n.dueDate ?? "N/A"} | Last edited: ${n.lastEdited.slice(0, 10)}`,
          )
          .join("\n")
      : "## Asana\nNo Asana connected or no tasks found.";

  const prompt = `You are a personal productivity assistant. Analyze the user's data and produce a prioritized action plan.

Today is ${new Date().toDateString()}.

${emailSection}

${asanaSection}

Respond in this exact JSON format (no markdown fences, pure JSON):
{
  "focusSummary": "<3 short sentences max, action-first executive brief for today>",
  "keyInsight": "<1 concise insight about risk, bottleneck, or opportunity>",
  "tasks": [
    {
      "id": "<unique short id>",
      "title": "<action-oriented task title>",
      "description": "<brief context>",
      "priority": "<P1|P2|P3>",
      "source": "<gmail|asana|inferred>",
      "dueDate": "<ISO date or null>",
      "tags": ["<tag1>", "<tag2>"]
    }
  ]
}

Rules:
- P1 = urgent/critical (do today)
- P2 = important but not urgent (this week)
- P3 = nice to have (someday/later)
- Extract real action items from emails and Asana tasks
- Infer tasks from patterns across both sources
- Return 5-12 tasks maximum, sorted P1 first
- focusSummary must include:
  1) what to do first today,
  2) what to stabilize next,
  3) what can wait
- Avoid generic words like "improve productivity" unless tied to a concrete task`;

  try {
    const response = await llm.invoke([new HumanMessage(prompt)]);
    const raw = response.content as string;
    const parsed = JSON.parse(extractJSON(raw)) as {
      focusSummary?: string;
      keyInsight?: string;
      tasks?: Array<{
        id?: string;
        title?: string;
        description?: string;
        priority?: string;
        source?: string;
        dueDate?: string | null;
        tags?: string[];
      }>;
    };

    const tasks: Task[] = (parsed.tasks ?? []).map((t, i) => ({
      id: t.id ?? `task-${i}`,
      title: t.title ?? "Untitled task",
      description: t.description,
      priority: (["P1", "P2", "P3"].includes(t.priority ?? "") ? t.priority : "P3") as Priority,
      source: (["gmail", "asana", "inferred"].includes(t.source ?? "")
        ? t.source
        : "inferred") as Task["source"],
      dueDate: t.dueDate ?? undefined,
      tags: t.tags ?? [],
    }));

    return {
      step: "analyze:done",
      focusSummary: (parsed.focusSummary ?? "").trim(),
      keyInsight: parsed.keyInsight ?? "",
      tasks,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      step: "analyze:error",
      errors: [`Analysis: ${message}`],
      focusSummary: "Analysis failed. Check Ollama is running and OLLAMA_ANALYSIS_MODEL is set.",
      keyInsight: "",
      tasks: [],
    };
  }
}

async function syncAsanaNode(state: typeof GraphState.State) {
  const connected = await isAsanaConnected();
  if (!connected || state.emails.length === 0) {
    return { step: "sync_asana:skipped", asanaItems: state.asanaItems };
  }

  try {
    const refreshedItems = await syncEmailActionsToAsana(state.emails, state.asanaItems);
    return { step: "sync_asana:done", asanaItems: refreshedItems };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      step: "sync_asana:error",
      errors: [`Asana sync: ${message}`],
      asanaItems: state.asanaItems,
    };
  }
}

// ─── Graph definition ─────────────────────────────────────────────────────────

const workflow = new StateGraph(GraphState)
  .addNode("fetch_gmail", fetchGmailNode)
  .addNode("fetch_asana", fetchAsanaNode)
  .addNode("enrich_emails", enrichEmailsNode)
  .addNode("analyze", analyzeNode)
  .addNode("sync_asana", syncAsanaNode)
  .addEdge("__start__", "fetch_gmail")
  .addEdge("fetch_gmail", "fetch_asana")
  .addEdge("fetch_asana", "enrich_emails")
  .addEdge("enrich_emails", "analyze")
  .addEdge("analyze", "sync_asana")
  .addEdge("sync_asana", END);

export const graph = workflow.compile();

// ─── Run with streaming ────────────────────────────────────────────────────────

export async function* runAgentStreaming(): AsyncGenerator<{
  type: "progress" | "result" | "error";
  step?: string;
  data?: Partial<AgentGraphState>;
  message?: string;
}> {
  try {
    let state: typeof GraphState.State = {
      emails: [],
      asanaItems: [],
      tasks: [],
      focusSummary: "",
      keyInsight: "",
      errors: [],
      step: "idle",
    };

    // ── Step 1: Gmail ──
    yield { type: "progress", step: "fetch_gmail", message: "Fetching emails from the last 24 hours…" };
    const gmailOut = await fetchGmailNode(state);
    state = { ...state, ...gmailOut };
    yield {
      type: "progress",
      step: "fetch_gmail",
      message: state.emails.length > 0
        ? `Loaded ${state.emails.length} emails`
        : state.errors.length
          ? `Gmail error: ${state.errors[state.errors.length - 1]}`
          : "No emails found in the last 24 hours",
      data: gmailOut,
    };

    // ── Step 2: Asana ──
    yield { type: "progress", step: "fetch_asana", message: "Checking Asana connection…" };
    const asanaOut = await fetchAsanaNode(state);
    state = { ...state, ...asanaOut };
    yield {
      type: "progress",
      step: "fetch_asana",
      message: state.asanaItems.length > 0
        ? `Loaded ${state.asanaItems.length} Asana tasks`
        : "Asana not connected — skipping",
      data: asanaOut,
    };

    // ── Step 3: Enrich emails ──
    if (state.emails.length > 0) {
      yield {
        type: "progress",
        step: "enrich_emails",
        message: `AI analysing ${state.emails.length} emails for priority and action items…`,
      };
      const enrichOut = await enrichEmailsNode(state);
      state = { ...state, ...enrichOut };
      yield {
        type: "progress",
        step: "enrich_emails",
        message: `Enriched emails — ${state.emails.filter((e) => e.hasActionItem).length} need action`,
        data: enrichOut,
      };
    }

    // ── Step 4: Analyze ──
    yield { type: "progress", step: "analyze", message: "Building your prioritised task list…" };
    const analyzeOut = await analyzeNode(state);
    state = { ...state, ...analyzeOut };
    yield {
      type: "progress",
      step: "analyze",
      message: state.tasks.length > 0
        ? `Done — ${state.tasks.length} tasks ranked by priority`
        : "Analysis complete",
      data: analyzeOut,
    };

    // ── Step 5: Sync to Asana ──
    yield { type: "progress", step: "sync_asana", message: "Creating Asana tasks from key email actions…" };
    const syncOut = await syncAsanaNode(state);
    state = { ...state, ...syncOut };
    yield {
      type: "progress",
      step: "sync_asana",
      message: state.asanaItems.some((i) => i.title.startsWith("[myClaw]"))
        ? "Email action tasks synced to Asana"
        : "No new Asana tasks needed",
      data: syncOut,
    };

    yield { type: "result", message: "Analysis complete", data: state };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    yield { type: "error", message };
  }
}
