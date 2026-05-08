import { getGmailConnectionStatus } from "@/lib/gmail";
import { isAsanaConnected } from "@/lib/asana";
import { getOllamaStatus } from "@/lib/ollama";

export const dynamic = "force-dynamic";

export async function GET() {
  const [gmail, asana, ollama] = await Promise.all([
    getGmailConnectionStatus(),
    isAsanaConnected(),
    getOllamaStatus(),
  ]);

  return Response.json({
    services: [
      {
        name: "ollama",
        label: "Ollama",
        connected: ollama.connected && ollama.modelAvailable,
        description: `LLM runtime (${ollama.modelConfigured})`,
        status:
          ollama.connected && ollama.modelAvailable
            ? "healthy"
            : ollama.connected
              ? "degraded"
              : "offline",
        detail:
          ollama.connected && ollama.modelAvailable
            ? `Running at ${ollama.baseUrl}`
            : ollama.connected
              ? `Model ${ollama.modelConfigured} not found`
              : `Not reachable at ${ollama.baseUrl}`,
      },
      {
        name: "gmail",
        label: "Gmail",
        connected: gmail.connected,
        description: "Reads recent emails and extracts action items",
        status: gmail.connected ? "healthy" : gmail.reauthRequired ? "degraded" : "offline",
        detail: gmail.detail,
      },
      {
        name: "asana",
        label: "Asana",
        connected: asana,
        description: "Reads your assigned tasks and due items",
        detail: asana ? "Connected" : "Optional",
      },
    ],
  });
}
