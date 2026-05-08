"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentAnalysis, ConnectedService, EmailSummary, Task } from "@/lib/types";

// ─── Types ─────────────────────────────────────────────────────────────────────

type AgentStatus = "idle" | "running" | "done" | "error";

type ProgressStep = {
  step: string;
  message: string;
  at: string;
};

type DashboardView = "command" | "tasks" | "inbox" | "activity";
const orderedViews: DashboardView[] = ["command", "tasks", "inbox", "activity"];

const viewMeta: Record<DashboardView, { title: string; subtitle: string; stage: "observe" | "decide" | "execute" }> = {
  command: {
    title: "Command",
    subtitle: "Mission snapshot",
    stage: "observe",
  },
  tasks: {
    title: "Tasks",
    subtitle: "Prioritized execution",
    stage: "decide",
  },
  inbox: {
    title: "Inbox",
    subtitle: "Signals and intent",
    stage: "observe",
  },
  activity: {
    title: "Activity",
    subtitle: "Agent trace",
    stage: "execute",
  },
};

// ─── Priority badge ─────────────────────────────────────────────────────────────

function PriorityBadge({ priority }: { priority: Task["priority"] }) {
  const styles = {
    P1: "bg-rose-500/20 text-rose-100 border-rose-300/50",
    P2: "bg-amber-400/20 text-amber-100 border-amber-300/40",
    P3: "bg-sky-400/15 text-sky-100 border-sky-300/40",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${styles[priority]}`}
    >
      {priority}
    </span>
  );
}

// ─── Source chip ────────────────────────────────────────────────────────────────

function SourceChip({ source }: { source: Task["source"] }) {
  const styles = {
    gmail: "bg-blue-500/12 text-slate-100",
    asana: "bg-blue-500/12 text-slate-200",
    inferred: "bg-slate-300/15 text-slate-100",
  };
  const labels = { gmail: "Gmail", asana: "Asana", inferred: "Inferred" };
  return (
    <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${styles[source]}`}>
      {labels[source]}
    </span>
  );
}

// ─── Email card ──────────────────────────────────────────────────────────────────

function ImportanceBadge({ importance }: { importance?: EmailSummary["importance"] }) {
  const map = {
    high: "bg-rose-500/18 text-rose-100 border-rose-300/40",
    medium: "bg-amber-500/18 text-amber-100 border-amber-300/40",
    low: "bg-slate-500/18 text-slate-200 border-slate-300/35",
  };
  const labels = { high: "High", medium: "Medium", low: "Low" };
  const key = importance ?? "medium";
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${map[key]}`}>
      {labels[key]}
    </span>
  );
}

function CategoryChip({ category }: { category?: EmailSummary["category"] }) {
  const map: Record<string, string> = {
    "action-required": "bg-rose-500/15 text-rose-100",
    meeting: "bg-blue-500/15 text-blue-100",
    project: "bg-indigo-500/15 text-indigo-100",
    fyi: "bg-slate-500/15 text-slate-200",
    newsletter: "bg-slate-500/12 text-slate-300",
    other: "bg-slate-500/12 text-slate-300",
  };
  const labels: Record<string, string> = {
    "action-required": "Action Required",
    meeting: "Meeting",
    project: "Project",
    fyi: "FYI",
    newsletter: "Newsletter",
    other: "Other",
  };
  const key = category ?? "other";
  return (
    <span className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${map[key] ?? map.other}`}>
      {labels[key] ?? key}
    </span>
  );
}

function EmailCard({ email }: { email: EmailSummary }) {
  const [showReply, setShowReply] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyReply = () => {
    if (!email.replySuggestion) return;
    void navigator.clipboard.writeText(email.replySuggestion).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="reveal-up overflow-hidden rounded-2xl border border-slate-500/30 bg-slate-950/45 shadow-[0_18px_44px_rgba(4,10,24,0.45)]">
      <div className="p-4">
        <div className="flex items-start gap-2 flex-wrap">
          <ImportanceBadge importance={email.importance} />
          <CategoryChip category={email.category} />
        </div>
        <p className="mt-2 text-sm font-semibold text-slate-100 leading-snug">{email.subject}</p>
        <p className="mt-0.5 text-[11px] text-slate-400 truncate">{email.from}</p>
        {email.oneLiner && (
          <p className="mt-2 text-xs leading-relaxed text-slate-300">{email.oneLiner}</p>
        )}
        {email.actionItem && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300/30 bg-amber-500/12 px-3 py-2">
            <span className="mt-0.5 shrink-0 text-amber-200">&#9654;</span>
            <p className="text-xs font-medium text-amber-100">{email.actionItem}</p>
          </div>
        )}
        {!email.oneLiner && !email.actionItem && (
          <p className="mt-2 text-xs leading-relaxed text-slate-400 line-clamp-2">{email.snippet}</p>
        )}
      </div>
      {email.replySuggestion && (
        <div className="border-t border-slate-500/25">
          <button
            onClick={() => setShowReply((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-xs font-medium text-slate-300 hover:bg-slate-900/60 transition"
          >
            <span>Suggested reply</span>
            <span className="text-slate-400">{showReply ? "▴" : "▾"}</span>
          </button>
          {showReply && (
            <div className="px-4 pb-4">
              <p className="whitespace-pre-wrap rounded-lg bg-slate-900/80 border border-sky-300/25 p-3 text-xs leading-relaxed text-slate-100">
                {email.replySuggestion}
              </p>
              <button
                onClick={copyReply}
                className="mt-2 rounded-lg border border-blue-400/45 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-blue-500/22"
              >
                {copied ? "Copied!" : "Copy draft"}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Task card ──────────────────────────────────────────────────────────────────

function TaskCard({ task }: { task: Task }) {
  return (
    <div className="reveal-up flex items-start gap-3 rounded-xl border border-slate-500/30 bg-slate-950/45 p-4 shadow-[0_14px_34px_rgba(2,8,20,0.42)]">
      <div className="mt-0.5 flex flex-col gap-1.5">
        <PriorityBadge priority={task.priority} />
        <SourceChip source={task.source} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-100 leading-snug">{task.title}</p>
        {task.description && (
          <p className="mt-1 text-xs leading-relaxed text-slate-300">{task.description}</p>
        )}
        {task.dueDate && (
          <p className="mt-1.5 text-[10px] text-slate-400">
            Due:{" "}
            {new Date(task.dueDate).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
            })}
          </p>
        )}
        {task.tags && task.tags.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {task.tags.map((tag) => (
              <span
                key={tag}
                className="rounded border border-sky-300/25 bg-slate-900/80 px-1.5 py-0.5 text-[10px] text-slate-200"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Service tile ───────────────────────────────────────────────────────────────

function ServiceTile({ service }: { service: ConnectedService }) {
  const connectHref =
    service.name === "gmail" ? "/api/gmail/auth" : "#";

  const dotClass = service.connected
    ? "bg-emerald-500"
    : service.status === "degraded"
      ? "bg-amber-400"
      : "bg-stone-300";

  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-500/30 bg-slate-950/50 p-4">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-slate-100">{service.label}</p>
        <p className="text-xs text-slate-300">{service.description}</p>
        {service.detail && <p className="mt-1 text-[11px] text-slate-400">{service.detail}</p>}
      </div>

      {!service.connected && service.name === "gmail" && (
        <a
          href={connectHref}
          className="shrink-0 rounded-lg border border-slate-400/45 bg-blue-500/15 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-blue-500/22"
        >
          Connect
        </a>
      )}
      {!service.connected && service.name === "asana" && (
        <span className="shrink-0 rounded-lg border border-slate-500/40 bg-slate-800/70 px-3 py-1.5 text-xs font-medium text-slate-200">
          Set in .env.local
        </span>
      )}
      {!service.connected && service.name === "ollama" && (
        <span className="shrink-0 rounded-lg border border-amber-300/40 bg-amber-300/20 px-3 py-1.5 text-xs font-medium text-amber-100">
          Start Ollama
        </span>
      )}
      {service.connected && (
        <span className="shrink-0 rounded-lg border border-emerald-300/40 bg-emerald-300/20 px-3 py-1.5 text-xs font-medium text-emerald-100">
          Connected
        </span>
      )}
    </div>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <h2 className="text-xs uppercase tracking-[0.2em] text-slate-200/90">{title}</h2>
      <span className="text-[11px] text-slate-400">{subtitle}</span>
    </div>
  );
}

// ─── Main dashboard ─────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [services, setServices] = useState<ConnectedService[]>([]);
  const [agentStatus, setAgentStatus] = useState<AgentStatus>("idle");
  const [progressSteps, setProgressSteps] = useState<ProgressStep[]>([]);
  const [analysis, setAnalysis] = useState<AgentAnalysis | null>(null);
  const [activeTab, setActiveTab] = useState<"all" | "P1" | "P2" | "P3">("all");
  const [emailFilter, setEmailFilter] = useState<"all" | "high" | "action-required">("all");
  const [activeView, setActiveView] = useState<DashboardView>("command");
  const [notification, setNotification] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const gmailReconnectNotifiedRef = useRef(false);

  const fetchConnections = useCallback(async () => {
    try {
      const res = await fetch("/api/connections");
      if (!res.ok) return;
      const data = (await res.json()) as { services: ConnectedService[] };
      setServices(data.services);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void fetchConnections();

    const params = new URLSearchParams(window.location.search);
    const connected = params.get("connected");
    const error = params.get("error");

    if (connected) {
      setNotification(
        `✓ ${connected.charAt(0).toUpperCase() + connected.slice(1)} connected successfully`,
      );
      window.history.replaceState({}, "", window.location.pathname);
    } else if (error) {
      setNotification(`Connection failed: ${error.replace(/_/g, " ")}`);
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [fetchConnections]);

  useEffect(() => {
    if (!notification) return;
    const t = setTimeout(() => setNotification(null), 4000);
    return () => clearTimeout(t);
  }, [notification]);

  useEffect(() => {
    const gmail = services.find((s) => s.name === "gmail");
    if (!gmail) return;

    if (gmail.connected) {
      gmailReconnectNotifiedRef.current = false;
      return;
    }

    if (gmail.status === "degraded" && !gmailReconnectNotifiedRef.current) {
      setNotification("Gmail session expired. Click Connect to re-authorize.");
      gmailReconnectNotifiedRef.current = true;
    }
  }, [services]);

  const runAgent = useCallback(() => {
    if (agentStatus === "running") return;

    const ollama = services.find((s) => s.name === "ollama");
    const gmail = services.find((s) => s.name === "gmail");
    if (ollama && !ollama.connected) {
      setNotification("Ollama is not ready. Run 'ollama serve' and ensure the selected model is available.");
      return;
    }

    if (!gmail?.connected) {
      setNotification("Gmail is not connected. Click Connect to continue.");
      return;
    }

    eventSourceRef.current?.close();
    setAgentStatus("running");
    setProgressSteps([]);
    setAnalysis(null);

    const es = new EventSource("/api/agent/run");
    eventSourceRef.current = es;

    es.onmessage = (event) => {
      try {
        const chunk = JSON.parse(event.data as string) as {
          type: string;
          step?: string;
          message?: string;
          data?: Record<string, unknown>;
          state?: Record<string, unknown>;
        };

        if (chunk.type === "progress" && chunk.message) {
          setProgressSteps((prev) => [
            ...prev,
            {
              step: chunk.step ?? "",
              message: chunk.message!,
              at: new Date().toLocaleTimeString(),
            },
          ]);
        }

        if (chunk.type === "final" && chunk.state) {
          const s = chunk.state;
          setAnalysis({
            focusSummary: (s.focusSummary as string) ?? "",
            keyInsight: (s.keyInsight as string) ?? "",
            tasks: (s.tasks as Task[]) ?? [],
            emailSummaries: (s.emails as AgentAnalysis["emailSummaries"]) ?? [],
            asanaItems: (s.asanaItems as AgentAnalysis["asanaItems"]) ?? [],
            generatedAt: new Date().toISOString(),
          });
          setAgentStatus("done");
          es.close();
        }

        if (chunk.type === "error") {
          setProgressSteps((prev) => [
            ...prev,
            {
              step: "error",
              message: chunk.message ?? "Unknown error",
              at: new Date().toLocaleTimeString(),
            },
          ]);
          setAgentStatus("error");
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    };

    es.onerror = () => {
      setAgentStatus("error");
      es.close();
    };
  }, [agentStatus, services]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isEditable =
        tag === "input" ||
        tag === "textarea" ||
        target?.isContentEditable;

      if (isEditable || event.metaKey || event.ctrlKey || event.altKey) return;

      if (event.key === "1") setActiveView("command");
      if (event.key === "2") setActiveView("tasks");
      if (event.key === "3") setActiveView("inbox");
      if (event.key === "4") setActiveView("activity");

      if (event.key.toLowerCase() === "r") {
        event.preventDefault();
        runAgent();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [runAgent]);

  useEffect(() => () => eventSourceRef.current?.close(), []);

  const filteredTasks =
    analysis?.tasks.filter((t) => activeTab === "all" || t.priority === activeTab) ?? [];

  const p1Count = analysis?.tasks.filter((t) => t.priority === "P1").length ?? 0;
  const p2Count = analysis?.tasks.filter((t) => t.priority === "P2").length ?? 0;
  const p3Count = analysis?.tasks.filter((t) => t.priority === "P3").length ?? 0;
  const connectedCount = services.filter((s) => s.connected).length;
  const ollamaReady = services.find((s) => s.name === "ollama")?.connected ?? false;
  const asanaConnected = services.find((s) => s.name === "asana")?.connected ?? false;
  const currentStep = progressSteps.at(-1);

  const filteredEmails = (analysis?.emailSummaries ?? []).filter((e) => {
    if (emailFilter === "high") return e.importance === "high";
    if (emailFilter === "action-required") return e.hasActionItem || e.category === "action-required";
    return true;
  });
  const highCount = analysis?.emailSummaries.filter((e) => e.importance === "high").length ?? 0;
  const actionCount =
    analysis?.emailSummaries.filter((e) => e.hasActionItem || e.category === "action-required")
      .length ?? 0;
  const createdAsanaCount =
    analysis?.asanaItems.filter((a) => a.title.startsWith("[myClaw]")).length ?? 0;
  const totalAsanaCount = analysis?.asanaItems.length ?? 0;
  const existingAsanaCount = Math.max(totalAsanaCount - createdAsanaCount, 0);

  const topTodayTasks = (analysis?.tasks ?? [])
    .filter((t) => t.priority === "P1" || t.priority === "P2")
    .slice(0, 4);
  const missionBullets =
    topTodayTasks.length > 0
      ? topTodayTasks.map((t) => t.title)
      : (analysis?.emailSummaries ?? [])
          .filter((e) => e.hasActionItem || e.category === "action-required")
          .slice(0, 3)
          .map((e) => e.actionItem ?? e.subject);

  const workflowStage = viewMeta[activeView].stage;

  return (
    <div className="relative mx-auto flex w-full max-w-[1300px] flex-1 flex-col gap-6 px-4 py-7 sm:px-6 lg:px-8 lg:py-10">
      <div className="grid-noise" />
      <aside className="fixed left-4 top-1/2 z-40 hidden w-52 -translate-y-1/2 rounded-2xl border border-slate-500/35 bg-slate-950/85 p-3 shadow-[0_24px_50px_rgba(3,9,22,0.55)] backdrop-blur xl:block">
        <p className="text-[10px] uppercase tracking-[0.22em] text-slate-400">Quick Launcher</p>
        <div className="mt-3 space-y-1.5">
          {orderedViews.map((view, index) => (
            <button
              key={view}
              onClick={() => setActiveView(view)}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition ${
                activeView === view
                  ? "bg-slate-700/45 text-slate-100"
                  : "text-slate-300 hover:bg-slate-800/75"
              }`}
            >
              <span>{viewMeta[view].title}</span>
              <span className="rounded border border-slate-500/45 px-1.5 py-0.5 text-[10px] text-slate-300">
                {index + 1}
              </span>
            </button>
          ))}
        </div>
        <div className="mt-3 border-t border-slate-600/45 pt-3">
          <button
            onClick={runAgent}
            disabled={agentStatus === "running"}
            className="flex w-full items-center justify-between rounded-lg bg-slate-200/12 px-2.5 py-2 text-xs font-medium text-slate-100 transition hover:bg-slate-200/20 disabled:opacity-50"
          >
            <span>Run Analysis</span>
            <span className="rounded border border-slate-500/45 px-1.5 py-0.5 text-[10px] text-slate-300">R</span>
          </button>
        </div>
      </aside>
      {notification && (
        <div className="fixed top-4 right-4 z-50 rounded-xl border border-slate-400/45 bg-slate-950/90 px-4 py-3 text-sm text-slate-100 shadow-[0_18px_40px_rgba(5,12,28,0.45)]">
          {notification}
        </div>
      )}

      <header className="card-shell rounded-3xl p-6 sm:p-8 lg:p-9">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs uppercase tracking-[0.24em] text-slate-300/90">
              myClaw • Autonomous Mission Console
            </p>
            <h1 className="agent-headline mt-2 text-balance text-3xl font-semibold leading-tight text-slate-100 sm:text-5xl">
              Agentic Command Center
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-7 text-slate-200 sm:text-base">
              Connects to Gmail and Asana, analyses what matters, and surfaces your
              priorities — summarised and ranked by an AI agent. Gmail-only mode works,
              so Asana is optional.
            </p>
          </div>
          <div className="agent-chip inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm">
            <span
              className={`pulse-dot h-2 w-2 rounded-full ${
                connectedCount > 0 ? "bg-emerald-500" : "bg-stone-300"
              }`}
            />
            <span>
              {connectedCount}/{services.length} connected
            </span>
          </div>
        </div>
        <div className="mt-5 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {(Object.keys(viewMeta) as DashboardView[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveView(tab)}
              className={`rounded-xl border p-3 text-left transition ${
                activeView === tab
                  ? "border-slate-300/55 bg-slate-700/35 shadow-[0_12px_30px_rgba(7,15,32,0.34)]"
                  : "border-slate-500/35 bg-slate-900/45 hover:bg-slate-800/70"
              }`}
            >
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-100">
                {viewMeta[tab].title}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">{viewMeta[tab].subtitle}</p>
            </button>
          ))}
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.8fr)]">
        <div className="flex flex-col gap-5">
          {/* Run control */}
          <div className="card-shell flex flex-wrap items-center gap-4 rounded-2xl px-5 py-4">
            <button
              onClick={runAgent}
              disabled={agentStatus === "running" || !ollamaReady}
              className="agent-button rounded-xl px-5 py-2.5 text-sm font-semibold transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {agentStatus === "running" ? "Analysing…" : "Run Analysis"}
            </button>
            {!ollamaReady && (
              <span className="text-sm text-amber-200">
                Ollama offline or model missing
              </span>
            )}
            {agentStatus === "running" && (
              <span className="text-sm text-slate-100 animate-pulse">
                {progressSteps.at(-1)?.message ?? "Starting…"}
              </span>
            )}
            {!asanaConnected && ollamaReady && (
              <span className="text-sm text-slate-300">Running in Gmail-only mode</span>
            )}
            {agentStatus === "done" && analysis && (
              <span className="text-sm text-emerald-200">
                Done · {analysis.tasks.length} tasks ·{" "}
                {new Date(analysis.generatedAt).toLocaleTimeString()}
              </span>
            )}
            {agentStatus === "error" && (
              <span className="text-sm text-rose-200">
                Failed. Check API keys and try again.
              </span>
            )}
            <span className="agent-chip rounded-full px-2.5 py-1 text-[10px] font-medium uppercase tracking-wide">
              Workflow: {workflowStage}
            </span>
          </div>

          {/* Focus summary */}
          {analysis && (
            <div className="card-shell rounded-2xl p-5 sm:p-6">
              <SectionTitle title="Mission Brief" subtitle="Action-first AI summary" />
              <p className="mt-3 text-base leading-relaxed text-slate-100">
                {analysis.focusSummary}
              </p>
              {analysis.keyInsight && (
                <div className="mt-4 rounded-xl border border-slate-500/45 bg-slate-700/20 px-4 py-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-200">
                    Key Insight
                  </p>
                  <p className="mt-1 text-sm text-slate-100">{analysis.keyInsight}</p>
                </div>
              )}
              {missionBullets.length > 0 && (
                <div className="mt-4 rounded-xl border border-slate-500/30 bg-slate-950/50 p-4">
                  <p className="text-[11px] uppercase tracking-wide text-slate-400">Today&apos;s execution plan</p>
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-100">
                    {missionBullets.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="mt-1 h-1.5 w-1.5 rounded-full bg-blue-300" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-3 text-sm">
                <span className="agent-chip rounded-lg px-3 py-1.5 font-medium text-rose-100">
                  {p1Count} Urgent
                </span>
                <span className="agent-chip rounded-lg px-3 py-1.5 font-medium text-amber-100">
                  {p2Count} Important
                </span>
                <span className="agent-chip rounded-lg px-3 py-1.5 font-medium text-slate-100">
                  {p3Count} Later
                </span>
                {analysis.emailSummaries.length > 0 && (
                  <span className="agent-chip rounded-lg px-3 py-1.5 font-medium text-slate-100">
                    {analysis.emailSummaries.length} emails scanned
                  </span>
                )}
                {analysis.asanaItems.length > 0 && (
                  <span className="agent-chip rounded-lg px-3 py-1.5 font-medium text-slate-200">
                    {totalAsanaCount} Asana tasks in project
                  </span>
                )}
              </div>
            </div>
          )}

          {analysis && activeView === "command" && (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="card-shell rounded-xl p-4">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Urgent Focus</p>
                <p className="mt-1 text-2xl font-semibold text-rose-100">{p1Count}</p>
              </div>
              <div className="card-shell rounded-xl p-4">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Important</p>
                <p className="mt-1 text-2xl font-semibold text-amber-100">{p2Count}</p>
              </div>
              <div className="card-shell rounded-xl p-4">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Action Emails</p>
                <p className="mt-1 text-2xl font-semibold text-slate-100">{actionCount}</p>
              </div>
              <div className="card-shell rounded-xl p-4">
                <p className="text-[11px] uppercase tracking-wide text-slate-400">Asana in Scope</p>
                <p className="mt-1 text-2xl font-semibold text-slate-100">{totalAsanaCount}</p>
              </div>
            </div>
          )}

          {analysis && activeView === "command" && (
            <div className="grid gap-4 lg:grid-cols-2">
              <div className="card-shell rounded-2xl p-5 lg:min-h-[430px]">
                <SectionTitle title="Observe" subtitle="Inbox signals" />
                <div className="mt-3 max-h-[340px] space-y-2 overflow-y-auto pr-1">
                  {filteredEmails.slice(0, 4).map((email) => (
                    <EmailCard key={email.id} email={email} />
                  ))}
                  {filteredEmails.length === 0 && (
                    <p className="text-sm text-slate-400">No immediate inbox signals in current run.</p>
                  )}
                </div>
              </div>

              <div className="card-shell rounded-2xl p-5 lg:min-h-[430px]">
                <SectionTitle title="Decide" subtitle="Prioritized actions" />
                <div className="mt-3 max-h-[340px] space-y-2 overflow-y-auto pr-1">
                  {topTodayTasks.map((task) => (
                    <TaskCard key={task.id} task={task} />
                  ))}
                  {topTodayTasks.length === 0 && (
                    <p className="text-sm text-slate-400">No immediate priorities yet. Run analysis to populate actions.</p>
                  )}
                </div>
              </div>

              <div className="card-shell rounded-2xl p-5 lg:col-span-2">
                <SectionTitle title="Execute" subtitle="Asana synchronization" />
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  {analysis.asanaItems.slice(0, 6).map((n) => (
                    <a
                      key={n.id}
                      href={n.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-xl border border-slate-500/30 bg-slate-950/40 p-3 transition hover:border-slate-300/55"
                    >
                      <p className="text-xs font-semibold text-slate-100 truncate">{n.title}</p>
                      <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                        {n.status && <span>{n.status}</span>}
                        {n.dueDate && <span>· Due {n.dueDate}</span>}
                      </div>
                    </a>
                  ))}
                  {analysis.asanaItems.length === 0 && (
                    <p className="text-sm text-slate-400">No Asana items in current scope.</p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Email Inbox */}
          {analysis && analysis.emailSummaries.length > 0 && activeView === "inbox" && (
            <div className="card-shell rounded-2xl p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <SectionTitle title="Inbox Analysis" subtitle="Signal triage" />
                  <p className="mt-0.5 text-xs text-slate-300">
                    {analysis.emailSummaries.length} emails · {highCount} high priority · {actionCount} need action
                  </p>
                </div>
                <div className="flex gap-1">
                  {(["all", "high", "action-required"] as const).map((f) => (
                    <button
                      key={f}
                      onClick={() => setEmailFilter(f)}
                      className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                        emailFilter === f
                          ? "agent-button"
                          : "text-slate-300 hover:bg-slate-800/70"
                      }`}
                    >
                      {f === "all" ? "All" : f === "high" ? "High priority" : "Needs action"}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 max-h-[560px] space-y-3 overflow-y-auto pr-1">
                {filteredEmails.map((email) => (
                  <EmailCard key={email.id} email={email} />
                ))}
                {filteredEmails.length === 0 && (
                  <p className="py-6 text-center text-sm text-slate-400">No emails match this filter.</p>
                )}
              </div>
            </div>
          )}

          {/* Task list */}
          {analysis && activeView === "tasks" && (
            <div className="card-shell rounded-2xl p-5 sm:p-6">
              <div className="flex items-center justify-between">
                <SectionTitle title="Priority Tasks" subtitle="Execution queue" />
                <div className="flex gap-1">
                  {(["all", "P1", "P2", "P3"] as const).map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab)}
                      className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                        activeTab === tab
                          ? "agent-button"
                          : "text-slate-300 hover:bg-slate-800/70"
                      }`}
                    >
                      {tab === "all" ? "All" : tab}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-4 max-h-[560px] space-y-2.5 overflow-y-auto pr-1">
                {filteredTasks.map((task) => (
                  <TaskCard key={task.id} task={task} />
                ))}
                {filteredTasks.length === 0 && (
                  <p className="py-4 text-center text-sm text-slate-400">
                    No {activeTab} tasks.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Empty state */}
          {agentStatus === "idle" && !analysis && (
            <div className="card-shell flex flex-col items-center justify-center rounded-2xl py-16 text-center">
              <p className="text-4xl">🎯</p>
              <p className="mt-3 text-base font-medium text-slate-100">
                Ready to analyse your day
              </p>
              <p className="mt-1 max-w-sm text-sm text-slate-300">
                Connect your services on the right, then hit{" "}
                <strong>Run Analysis</strong> to see your prioritised tasks and focus
                summary.
              </p>
            </div>
          )}

          {/* Progress log */}
          {progressSteps.length > 0 && activeView === "activity" && (
            <div className="card-shell rounded-2xl p-5">
              <div className="flex items-center justify-between gap-2">
                <SectionTitle title="Agent Log" subtitle="Transparent reasoning trail" />
                {currentStep && (
                  <span className="agent-chip rounded-full px-2.5 py-1 text-[10px] font-medium">
                    {agentStatus === "running" ? "Running" : agentStatus === "done" ? "Completed" : "Status"}
                  </span>
                )}
              </div>
              {currentStep && (
                <div className="mt-3 rounded-xl border border-slate-400/40 bg-slate-950/60 px-3 py-2.5">
                  <p className="text-[10px] uppercase tracking-wide text-slate-400">Current Step</p>
                  <p className="mt-1 text-sm text-slate-100">{currentStep.message}</p>
                </div>
              )}
              <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {progressSteps.map((s, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs">
                    <span className="shrink-0 font-mono text-slate-500">{s.at}</span>
                    <span className={s.step === "error" ? "text-rose-200" : "text-slate-100"}>
                      {s.message}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar */}
        <aside className="flex flex-col gap-5 xl:sticky xl:top-6 xl:self-start">
          <div className="card-shell rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <SectionTitle title="Services" subtitle="System readiness" />
              <button
                onClick={fetchConnections}
                className="text-xs text-slate-400 hover:text-slate-200 transition"
                title="Refresh"
              >
                ↺ refresh
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {services.length === 0 && (
                <p className="text-xs text-slate-400">Loading…</p>
              )}
              {services.map((service) => (
                <ServiceTile key={service.name} service={service} />
              ))}
            </div>
          </div>

          <div className="card-shell rounded-2xl p-5 text-sm">
            <SectionTitle title="Setup Guide" subtitle="Bootstrap checklist" />
            <ol className="mt-3 space-y-3 text-slate-200">
              <li className="flex gap-2">
                <span className="shrink-0 font-mono text-slate-400">1.</span>
                <span>
                  Ensure Ollama is running locally (
                  <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">ollama serve</code>
                  ) with <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">qwen3.5:9b</code>
                </span>
              </li>
              <li className="flex gap-2">
                <span className="shrink-0 font-mono text-slate-400">2.</span>
                <span>
                  Add{" "}
                  <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">GOOGLE_CLIENT_ID</code>
                  {" "}&amp;{" "}
                  <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">GOOGLE_CLIENT_SECRET</code>{" "}
                  to{" "}
                  <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">.env.local</code>
                </span>
              </li>
              <li className="flex gap-2">
                <span className="shrink-0 font-mono text-slate-400">3.</span>
                <span>Click <strong>Connect</strong> next to Gmail to authorise</span>
              </li>
              <li className="flex gap-2">
                <span className="shrink-0 font-mono text-slate-400">4.</span>
                <span>
                  Add{" "}
                  <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">ASANA_API_TOKEN</code>
                  {" "}to{" "}
                  <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">.env.local</code>
                  {" "}(optional: set <code className="rounded border border-sky-300/25 bg-slate-900/90 px-1 text-xs">ASANA_PROJECT_GID</code> to match one Asana project)
                </span>
              </li>
              <li className="flex gap-2">
                <span className="shrink-0 font-mono text-slate-400">5.</span>
                <span>
                  Hit <strong>Run Analysis</strong>
                </span>
              </li>
            </ol>
          </div>

          {analysis && (
            <div className="card-shell rounded-2xl p-5">
              <SectionTitle title="Overview" subtitle="Run telemetry" />
              <div className="space-y-1.5 text-xs text-slate-200">
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-300" />
                  {analysis.emailSummaries.length} emails scanned
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-300" />
                  {highCount} high priority
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-blue-300" />
                  {actionCount} need your action
                </div>
              </div>
            </div>
          )}

          {analysis && analysis.asanaItems.length > 0 && (
            <div className="card-shell rounded-2xl p-5">
              <SectionTitle title={`Asana Tasks (${totalAsanaCount})`} subtitle="Execution sink" />
              <p className="mt-1 text-[11px] text-slate-300">
                {existingAsanaCount} existing + {createdAsanaCount} created from email actions
              </p>
              <div className="mt-3 space-y-2">
                {analysis.asanaItems.slice(0, 6).map((n) => (
                  <a
                    key={n.id}
                    href={n.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block rounded-xl border border-slate-500/30 bg-slate-950/40 p-3 transition hover:border-slate-300/55"
                  >
                    <p className="text-xs font-semibold text-slate-100 truncate">
                      {n.title}
                    </p>
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-slate-400">
                      {n.status && <span>{n.status}</span>}
                      {n.dueDate && <span>· Due {n.dueDate}</span>}
                    </div>
                  </a>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
