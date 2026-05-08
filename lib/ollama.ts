type OllamaStatus = {
  connected: boolean;
  modelConfigured: string;
  modelAvailable: boolean;
  baseUrl: string;
  error?: string;
};

export async function getOllamaStatus(): Promise<OllamaStatus> {
  const baseUrl = process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434";
  const modelConfigured = process.env.OLLAMA_ANALYSIS_MODEL ?? "qwen3.5:9b";

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);

  try {
    const tagsRes = await fetch(`${baseUrl}/api/tags`, {
      method: "GET",
      signal: controller.signal,
      cache: "no-store",
    });

    if (!tagsRes.ok) {
      return {
        connected: false,
        modelConfigured,
        modelAvailable: false,
        baseUrl,
        error: `HTTP ${tagsRes.status}`,
      };
    }

    const data = (await tagsRes.json()) as {
      models?: Array<{ name?: string; model?: string }>;
    };

    const names = new Set(
      (data.models ?? [])
        .flatMap((m) => [m.name, m.model])
        .filter((v): v is string => Boolean(v)),
    );

    const modelAvailable = names.has(modelConfigured);

    return {
      connected: true,
      modelConfigured,
      modelAvailable,
      baseUrl,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      connected: false,
      modelConfigured,
      modelAvailable: false,
      baseUrl,
      error: message,
    };
  } finally {
    clearTimeout(timeout);
  }
}
