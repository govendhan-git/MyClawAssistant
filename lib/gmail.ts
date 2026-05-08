import { google } from "googleapis";
import fs from "fs/promises";
import path from "path";
import type { EmailSummary } from "./types";

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
];

const TOKEN_PATH = path.join(process.cwd(), ".token-store", "gmail.json");

export type GmailConnectionStatus = {
  connected: boolean;
  reauthRequired: boolean;
  detail: string;
};

export function createOAuth2Client() {
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3000/api/gmail/callback",
  );
}

export function getAuthUrl(): string {
  const client = createOAuth2Client();
  return client.generateAuthUrl({
    access_type: "offline",
    scope: SCOPES,
    prompt: "consent",
  });
}

export async function saveToken(tokens: object): Promise<void> {
  await fs.mkdir(path.dirname(TOKEN_PATH), { recursive: true });
  await fs.writeFile(TOKEN_PATH, JSON.stringify(tokens, null, 2));
}

export async function loadToken(): Promise<object | null> {
  try {
    const raw = await fs.readFile(TOKEN_PATH, "utf-8");
    return JSON.parse(raw) as object;
  } catch {
    return null;
  }
}

function parseGmailAuthError(error: unknown): { reauthRequired: boolean; detail: string } {
  const code = (error as { code?: number })?.code;
  const message = (error as { message?: string })?.message?.toLowerCase() ?? "";

  if (code === 401 || message.includes("invalid_grant") || message.includes("invalid credentials")) {
    return {
      reauthRequired: true,
      detail: "Session expired. Reconnect Gmail.",
    };
  }

  return {
    reauthRequired: false,
    detail: "Unable to verify Gmail right now.",
  };
}

export async function getGmailConnectionStatus(): Promise<GmailConnectionStatus> {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    return {
      connected: false,
      reauthRequired: false,
      detail: "Missing Google OAuth credentials in .env.local",
    };
  }

  const token = await loadToken();
  if (!token) {
    return {
      connected: false,
      reauthRequired: false,
      detail: "Not connected. Click Connect.",
    };
  }

  try {
    const client = createOAuth2Client();
    client.setCredentials(token as Parameters<typeof client.setCredentials>[0]);
    const gmail = google.gmail({ version: "v1", auth: client });
    await gmail.users.getProfile({ userId: "me" });
    return {
      connected: true,
      reauthRequired: false,
      detail: "Connected",
    };
  } catch (error) {
    const parsed = parseGmailAuthError(error);
    return {
      connected: false,
      reauthRequired: parsed.reauthRequired,
      detail: parsed.detail,
    };
  }
}

export async function isGmailConnected(): Promise<boolean> {
  const status = await getGmailConnectionStatus();
  return status.connected;
}

export async function getAuthorizedClient() {
  const token = await loadToken();
  if (!token) throw new Error("Gmail not connected. Please authorize first.");
  const client = createOAuth2Client();
  client.setCredentials(token as Parameters<typeof client.setCredentials>[0]);
  return client;
}

export async function fetchUnreadEmails(maxResults = 20): Promise<EmailSummary[]> {
  const auth = await getAuthorizedClient();
  const gmail = google.gmail({ version: "v1", auth });
  const limit = process.env.GMAIL_MAX_RESULTS
    ? parseInt(process.env.GMAIL_MAX_RESULTS, 10)
    : maxResults;

  const since = process.env.GMAIL_QUERY ?? "newer_than:1d";
  let listRes = await gmail.users.messages.list({
    userId: "me",
    q: since,
    maxResults: limit,
  });

  // Auto-widen: if last 24h returned nothing, try last 7d
  if ((listRes.data.messages ?? []).length === 0 && since === "newer_than:1d") {
    listRes = await gmail.users.messages.list({
      userId: "me",
      q: "newer_than:7d",
      maxResults: limit,
    });
  }

  const messages = listRes.data.messages ?? [];
  if (messages.length === 0) return [];

  const summaries: EmailSummary[] = [];

  for (const msg of messages) {
    if (!msg.id) continue;
    try {
      const full = await gmail.users.messages.get({
        userId: "me",
        id: msg.id,
        format: "metadata",
        metadataHeaders: ["Subject", "From", "Date"],
      });

      const headers = full.data.payload?.headers ?? [];
      const get = (name: string) =>
        headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";

      summaries.push({
        id: msg.id,
        subject: get("Subject") || "(no subject)",
        from: get("From"),
        snippet: full.data.snippet ?? "",
        date: get("Date"),
        threadId: full.data.threadId ?? "",
        hasActionItem: false, // will be enriched by LLM
      });
    } catch {
      // skip problematic messages
    }
  }

  return summaries;
}
