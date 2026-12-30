// Provider-agnostic LLM adapter. Uses whichever key is configured in the environment:
//   LLM_PROVIDER = openai | anthropic | google | openrouter | pollinations
//   LLM_API_KEY / LLM_MODEL (optional overrides), or provider-standard OPENAI_API_KEY,
//   ANTHROPIC_API_KEY, GOOGLE_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY.
// Falls back to the free Pollinations OpenAI-compatible endpoint if no working key exists.

export type LLMUsage = { tokensIn: number; tokensOut: number; model: string; provider: string };

type ProviderConfig = { provider: string; model: string; apiKey: string; baseUrl: string };

let cached: ProviderConfig | null = null;

const PREFERRED_OPENAI = ["gpt-5-mini", "gpt-5.1-mini", "gpt-4.1-mini", "gpt-4o-mini", "gpt-5-nano", "gpt-4.1"];
const PREFERRED_ANTHROPIC = ["claude-haiku-4-5", "claude-haiku-5.5", "claude-3-5-haiku", "claude-sonnet-4-5", "claude-3-5-sonnet"];
const PREFERRED_OPENROUTER = ["anthropic/claude-haiku-5.5", "google/gemini-3.5-flash", "openai/gpt-5.4-nano", "anthropic/claude-3.5-haiku", "google/gemini-2.5-flash", "openai/gpt-4o-mini"];
const PREFERRED_GOOGLE = ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3.8-flash", "gemini-2.5-flash-lite", "gemini-2.5-flash"];

function candidates(): ProviderConfig[] {
  const list: ProviderConfig[] = [];
  const explicitProvider = (process.env.LLM_PROVIDER || "").toLowerCase();
  const explicitKey = process.env.LLM_API_KEY || "";
  const modelOverride = process.env.LLM_MODEL || "";

  const add = (provider: string, apiKey: string, baseUrl: string, model: string) => {
    if (!apiKey && provider !== "pollinations" && provider !== "ollama") return;
    list.push({ provider, model, apiKey, baseUrl });
  };

  if (explicitProvider === "openai") {
    add("openai", explicitKey || process.env.OPENAI_API_KEY || "", process.env.LLM_BASE_URL || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1", modelOverride);
  } else if (explicitProvider === "anthropic") {
    add("anthropic", explicitKey || process.env.ANTHROPIC_API_KEY || "", "https://api.anthropic.com/v1", modelOverride);
  } else if (explicitProvider === "google") {
    add("google", explicitKey || process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "", "https://generativelanguage.googleapis.com/v1beta", modelOverride);
  } else if (explicitProvider === "openrouter") {
    add("openrouter", explicitKey || process.env.OPENROUTER_API_KEY || "", "https://openrouter.ai/api/v1", modelOverride);
  } else if (explicitProvider === "ollama") {
    add("ollama", "", process.env.LLM_BASE_URL || "http://127.0.0.1:11434/v1", modelOverride || process.env.LLM_MODEL || "qwen2.5:7b");
  } else if (explicitProvider === "pollinations") {
    add("pollinations", "", "https://text.pollinations.ai/openai", modelOverride || "openai");
  }

  if (process.env.OPENAI_API_KEY) add("openai", process.env.OPENAI_API_KEY, process.env.OPENAI_BASE_URL || "https://api.openai.com/v1", modelOverride);
  if (process.env.ANTHROPIC_API_KEY) add("anthropic", process.env.ANTHROPIC_API_KEY, "https://api.anthropic.com/v1", modelOverride);
  if (process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY) add("google", process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY || "", "https://generativelanguage.googleapis.com/v1beta", modelOverride);
  if (process.env.OPENROUTER_API_KEY) add("openrouter", process.env.OPENROUTER_API_KEY, "https://openrouter.ai/api/v1", modelOverride);
  add("pollinations", "", "https://text.pollinations.ai/openai", modelOverride || "openai");

  // de-dup by provider+key prefix
  const seen = new Set<string>();
  return list.filter((c) => {
    const k = `${c.provider}:${c.apiKey.slice(-6)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function pickModel(provider: string, available: string[], explicit: string): string {
  if (explicit) return explicit;
  const prefs =
    provider === "openai" ? PREFERRED_OPENAI :
    provider === "anthropic" ? PREFERRED_ANTHROPIC :
    provider === "openrouter" ? PREFERRED_OPENROUTER :
    provider === "google" ? PREFERRED_GOOGLE : ["openai"];
  for (const p of prefs) {
    const hit = available.find((m) => m === p || m.startsWith(p) || m.includes(p));
    if (hit) return hit;
  }
  return available[0] || prefs[0];
}

async function resolveModel(config: ProviderConfig): Promise<ProviderConfig> {
  if (config.provider === "pollinations") return { ...config, model: config.model || "openai" };
  if (config.provider === "ollama") return { ...config, model: config.model || "qwen2.5:7b" };
  if (config.model) return config;
  try {
    const headers: Record<string, string> = {};
    let url = "";
    if (config.provider === "openai") { url = `${config.baseUrl}/models`; headers.Authorization = `Bearer ${config.apiKey}`; }
    else if (config.provider === "openrouter") { url = `${config.baseUrl}/models`; headers.Authorization = `Bearer ${config.apiKey}`; }
    else if (config.provider === "anthropic") { url = `${config.baseUrl}/models`; headers["x-api-key"] = config.apiKey; headers["anthropic-version"] = "2023-06-01"; }
    else if (config.provider === "google") { url = `${config.baseUrl}/models?key=${config.apiKey}`; }
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.json();
    const ids: string[] = (data.data || data.models || [])
      .map((m: any) => m.id || m.name?.replace(/^models\//, "") || "")
      .filter(Boolean);
    return { ...config, model: pickModel(config.provider, ids, "") };
  } catch {
    const fallback =
      config.provider === "openai" ? "gpt-4o-mini" :
      config.provider === "anthropic" ? "claude-3-5-haiku-latest" :
      config.provider === "openrouter" ? "google/gemini-2.5-flash" :
      config.provider === "google" ? "gemini-3.5-flash-lite" : "openai";
    return { ...config, model: fallback };
  }
}

async function getWorkingConfig(): Promise<ProviderConfig> {
  if (cached) return cached;
  const list = candidates();
  let lastErr: unknown = null;
  for (const raw of list) {
    const cfg = await resolveModel(raw);
    if (cfg.provider === "pollinations") {
      cached = cfg;
      return cfg;
    }
    try {
      // Validate with a tiny completion only for keyed providers — cheap and catches expired keys.
      await callProvider(cfg, [{ role: "user", content: "Reply with the single word: ok" }], { maxTokens: 5, temperature: 0 });
      cached = cfg;
      return cfg;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`No working LLM provider configured. ${lastErr instanceof Error ? lastErr.message : ""}`);
}


function retryDelayMs(text: string, header: string | null, attempt: number): number {
  const fromHeader = header ? Number(header) : NaN;
  if (Number.isFinite(fromHeader) && fromHeader > 0) return Math.min(70_000, fromHeader * 1000 + 500);
  const m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(text);
  if (m) return Math.min(70_000, Math.ceil(Number(m[1])) * 1000 + 800);
  return Math.min(70_000, 6000 * (attempt + 1));
}

async function fetchJsonWithRetry(label: string, url: string, init: RequestInit, maxAttempts = 5): Promise<any> {
  let lastText = "";
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    // fresh timeout signal per attempt
    const res = await fetch(url, { ...init, signal: AbortSignal.timeout(120000) });
    const text = await res.text();
    if (res.ok) {
      try {
        return JSON.parse(text);
      } catch {
        throw new Error(`${label}: invalid JSON response`);
      }
    }
    lastText = text;
    const retryable = res.status === 429 || res.status === 503 || res.status === 500 || res.status === 502;
    if (!retryable || attempt === maxAttempts - 1) {
      throw new Error(`${label} ${res.status}: ${text.slice(0, 300)}`);
    }
    const wait = retryDelayMs(text, res.headers.get("retry-after"), attempt);
    await new Promise((r) => setTimeout(r, wait));
  }
  throw new Error(`${label}: ${lastText.slice(0, 200)}`);
}

type Msg = { role: "system" | "user" | "assistant"; content: string };

// Pollinations' anonymous tier allows one reply per network every ~45 seconds.
// Serialize calls and space them out so parallel extractors don't collide.
let pollinationsNextAt = 0;
async function acquirePollinationsSlot(): Promise<void> {
  const now = Date.now();
  const wait = Math.max(0, pollinationsNextAt - now);
  pollinationsNextAt = Math.max(now, pollinationsNextAt) + 46_000;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait + 500));
}

async function callProvider(cfg: ProviderConfig, messages: Msg[], opts: { maxTokens?: number; temperature?: number }): Promise<{ text: string; tokensIn: number; tokensOut: number }> {
  const maxTokens = opts.maxTokens ?? 2400;
  const temperature = opts.temperature ?? 0.1;

  if (cfg.provider === "anthropic") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const rest = messages.filter((m) => m.role !== "system").map((m) => ({ role: m.role, content: m.content }));
    const data = await fetchJsonWithRetry("Anthropic", `${cfg.baseUrl}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": cfg.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens, temperature, system, messages: rest }),
    });
    const text = (data.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    return { text, tokensIn: data.usage?.input_tokens ?? 0, tokensOut: data.usage?.output_tokens ?? 0 };
  }

  if (cfg.provider === "google") {
    const system = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const user = messages.filter((m) => m.role !== "system").map((m) => m.content).join("\n\n");
    const data = await fetchJsonWithRetry("Google", `${cfg.baseUrl}/models/${encodeURIComponent(cfg.model)}:generateContent?key=${cfg.apiKey}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        system_instruction: system ? { parts: [{ text: system }] } : undefined,
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { temperature, maxOutputTokens: maxTokens, responseMimeType: "application/json" },
      }),
    });
    const text = (data.candidates?.[0]?.content?.parts || []).map((p: any) => p.text || "").join("");
    return { text, tokensIn: data.usageMetadata?.promptTokenCount ?? 0, tokensOut: data.usageMetadata?.candidatesTokenCount ?? 0 };
  }

  // OpenAI-compatible: openai, openrouter, pollinations, ollama
  if (cfg.provider === "pollinations") await acquirePollinationsSlot();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.provider === "openrouter") {
    headers["HTTP-Referer"] = "https://tarnfield-lynx.example";
    headers["X-Title"] = "Tarnfield Lynx Underwriting Desk";
  }
  const data = await fetchJsonWithRetry(cfg.provider, `${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({ model: cfg.model, messages, temperature, max_tokens: maxTokens }),
  });
  const choice = data.choices?.[0];
  let text: string = choice?.message?.content ?? "";
  if (Array.isArray(text)) text = text.map((p: any) => p.text || "").join("");
  return {
    text: text || "",
    tokensIn: data.usage?.prompt_tokens ?? 0,
    tokensOut: data.usage?.completion_tokens ?? 0,
  };
}

export async function llmComplete(input: { system: string; user: string; maxTokens?: number; temperature?: number }): Promise<{ text: string; usage: LLMUsage }> {
  const cfg = await getWorkingConfig();
  const messages: Msg[] = [
    { role: "system", content: input.system },
    { role: "user", content: input.user },
  ];
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const out = await callProvider(cfg, messages, { maxTokens: input.maxTokens, temperature: input.temperature });
      return { text: out.text, usage: { tokensIn: out.tokensIn, tokensOut: out.tokensOut, model: cfg.model, provider: cfg.provider } };
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      const wait = cfg.provider === "pollinations" && /402|429|FREE_LIMIT/i.test(msg) ? 48_000 : 600 * (attempt + 1);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function extractJson(raw: string): unknown {
  let text = raw.trim();
  // strip reasoning blocks some models emit
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // strip code fences
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  // direct parse
  try {
    return JSON.parse(text);
  } catch {
    // find first balanced object
    const start = text.indexOf("{");
    if (start === -1) throw new Error("No JSON object in model response");
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          const candidate = text.slice(start, i + 1);
          try {
            return JSON.parse(candidate);
          } catch {
            // try removing trailing commas
            const cleaned = candidate.replace(/,\s*([}\]])/g, "$1");
            return JSON.parse(cleaned);
          }
        }
      }
    }
    throw new Error("Model response was not valid JSON");
  }
}

export async function llmJson<T>(input: { system: string; user: string; maxTokens?: number; temperature?: number }): Promise<{ data: T; usage: LLMUsage }> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const system =
      attempt === 0
        ? input.system
        : `${input.system}\n\nYour previous reply could not be parsed as JSON. Reply with ONLY a single valid JSON object and no prose or code fences.`;
    const { text, usage } = await llmComplete({ ...input, system, temperature: attempt === 0 ? input.temperature ?? 0.1 : 0 });
    try {
      return { data: extractJson(text) as T, usage };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Failed to parse model JSON");
}

export function llmStatus(): { provider: string; model: string; keyed: boolean } {
  if (cached) return { provider: cached.provider, model: cached.model, keyed: cached.provider !== "pollinations" };
  const list = candidates();
  const first = list[0];
  return { provider: first?.provider || "none", model: first?.model || "", keyed: (first?.provider || "pollinations") !== "pollinations" };
}
