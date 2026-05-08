export type Priority = "P1" | "P2" | "P3";

export type TaskSource = "gmail" | "asana" | "inferred";

export interface Task {
  id: string;
  title: string;
  description?: string;
  priority: Priority;
  source: TaskSource;
  dueDate?: string;
  url?: string;
  tags?: string[];
}

export type EmailImportance = "high" | "medium" | "low";
export type EmailCategory =
  | "action-required"
  | "meeting"
  | "project"
  | "fyi"
  | "newsletter"
  | "other";

export interface EmailSummary {
  id: string;
  subject: string;
  from: string;
  snippet: string;
  date: string;
  threadId: string;
  hasActionItem: boolean;
  // Enriched by LLM
  importance?: EmailImportance;
  category?: EmailCategory;
  oneLiner?: string;       // single-sentence digest of the email
  actionItem?: string;     // what the user needs to do
  replySuggestion?: string; // draft reply text
}

export interface AsanaItem {
  id: string;
  title: string;
  status?: string;
  dueDate?: string;
  priority?: string;
  url: string;
  lastEdited: string;
}

export interface ConnectedService {
  name: string;
  connected: boolean;
  label: string;
  description: string;
  status?: "healthy" | "degraded" | "offline";
  detail?: string;
}

export interface AgentAnalysis {
  focusSummary: string;
  keyInsight: string;
  tasks: Task[];
  emailSummaries: EmailSummary[];
  asanaItems: AsanaItem[];
  generatedAt: string;
}

export interface AgentGraphState {
  emails: EmailSummary[];
  asanaItems: AsanaItem[];
  tasks: Task[];
  focusSummary: string;
  keyInsight: string;
  errors: string[];
  step: string;
}
