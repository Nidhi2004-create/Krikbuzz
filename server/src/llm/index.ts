export type LlmProvider = 'gemini' | 'groq';

export interface LlmGenerateOptions {
  system?: string;
  prompt: string;
  timeoutMs?: number;
  maxTokens?: number;
}

export interface LlmClient {
  isConfigured: boolean;
  provider: LlmProvider;
  model: string;
  generateText(opts: LlmGenerateOptions): Promise<string>;
}

const DEFAULT_TIMEOUT_MS = 2500;

export function createLlmClient(env: {
  provider?: string;
  apiKey?: string;
  model?: string;
} = {}): LlmClient {
  const providerRaw = (env.provider ?? process.env.LLM_PROVIDER ?? 'gemini').toLowerCase();
  const provider: LlmProvider = providerRaw === 'groq' ? 'groq' : 'gemini';
  const apiKey = (env.apiKey ?? process.env.LLM_API_KEY ?? '').trim();
  const model =
    (env.model ?? process.env.LLM_MODEL ?? '').trim() ||
    (provider === 'groq' ? 'llama-3.1-8b-instant' : 'gemini-2.5-flash');

  return {
    isConfigured: apiKey.length > 0,
    provider,
    model,
    async generateText(opts: LlmGenerateOptions): Promise<string> {
      if (!apiKey) {
        throw new Error('LLM API key not configured');
      }
      const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      try {
        if (provider === 'groq') {
          const messages: Array<{ role: string; content: string }> = [];
          if (opts.system) messages.push({ role: 'system', content: opts.system });
          messages.push({ role: 'user', content: opts.prompt });

          const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
              model,
              messages,
              max_tokens: opts.maxTokens ?? 120,
              temperature: 0.2,
            }),
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`Groq HTTP ${res.status}`);
          const data = (await res.json()) as {
            choices?: Array<{ message?: { content?: string } }>;
          };
          const text = data.choices?.[0]?.message?.content?.trim();
          if (!text) throw new Error('Empty Groq response');
          return text;
        }

        // Gemini generateContent REST endpoint
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          model
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const body: Record<string, unknown> = {
          contents: [{ role: 'user', parts: [{ text: opts.prompt }] }],
          generationConfig: {
            maxOutputTokens: opts.maxTokens ?? 120,
            temperature: 0.2,
          },
        };
        if (opts.system) {
          body.systemInstruction = { parts: [{ text: opts.system }] };
        }
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (!text) throw new Error('Empty Gemini response');
        return text;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
