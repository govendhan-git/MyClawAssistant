import { runAgentStreaming } from "@/lib/agent";
import type { AgentGraphState } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const encoder = new TextEncoder();
  let finalState: Partial<AgentGraphState> = {};

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: object) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      };

      try {
        for await (const chunk of runAgentStreaming()) {
          send(chunk);

          if (chunk.type === "progress" && chunk.data) {
            finalState = { ...finalState, ...chunk.data };
          }

          if (chunk.type === "result") {
            // Use the complete final state carried in the result event
            const resultState = chunk.data ?? finalState;
            send({ type: "final", state: resultState });
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        send({ type: "error", message });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
