import {
  GoogleGenerativeAI,
  type GenerationConfig,
} from "@google/generative-ai";

// ─── Gemini Client ────────────────────────────────────────────────────────────

const geminiApiKey = process.env.GEMINI_API_KEY;
const openRouterApiKey = process.env.OPENROUTER_API_KEY;

if (!geminiApiKey && !openRouterApiKey) {
  throw new Error(
    "No AI provider configured. Set GEMINI_API_KEY or OPENROUTER_API_KEY in .env.local"
  );
}

const genAI = geminiApiKey ? new GoogleGenerativeAI(geminiApiKey) : null;

export type GeminiModel = "gemini-2.0-flash" | "gemini-1.5-flash" | "gemini-1.5-pro";


// Ordered fallback chain — diversified across providers to avoid hitting one rate limiter.
// Verified live on OpenRouter as of 2026-05-03. To override, set
// OPENROUTER_FALLBACK_MODELS=model1,model2,... in .env.local
//
// For reliable production use: set OPENROUTER_FALLBACK_MODELS to a paid model:
//   google/gemini-2.0-flash     ~$0.075/1M tokens (~$0.01/meal plan)
//   anthropic/claude-3.5-haiku  ~$0.80/1M tokens
const OPENROUTER_FALLBACK_CHAIN: string[] =
  process.env.OPENROUTER_FALLBACK_MODELS
    ? process.env.OPENROUTER_FALLBACK_MODELS.split(",").map((m) => m.trim())
    : [
        // Provider: OpenAI — different rate pool
        "openai/gpt-oss-20b:free",
        "openai/gpt-oss-120b:free",
        // Provider: Qwen — different rate pool
        "qwen/qwen3-next-80b-a3b-instruct:free",
        // Provider: MiniMax — different rate pool
        "minimax/minimax-m2.5:free",
        // Provider: Poolside — different rate pool
        "poolside/laguna-m.1:free",
        // Provider: Meta/Venice (often rate-limited but worth a try last)
        "meta-llama/llama-3.3-70b-instruct:free",
      ];


export interface GenerateOptions {
  model?: GeminiModel;
  temperature?: number;
  max_tokens?: number;
  systemPrompt?: string;
  responseSchema?: object;
}

// ─── Gemini errors that should trigger a fallback ─────────────────────────────
function isQuotaError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("resource_exhausted") ||
    msg.includes("too many requests")
  );
}

// ─── OpenRouter generation (with fallback chain) ─────────────────────────────
async function generateWithOpenRouter(
  userPrompt: string,
  options: GenerateOptions
): Promise<string> {
  if (!openRouterApiKey) {
    throw new Error(
      "Gemini quota exceeded and OPENROUTER_API_KEY is not set. Add it to .env.local"
    );
  }

  const { temperature = 0.7, max_tokens = 4096, systemPrompt, responseSchema } = options;

  // Build messages once — shared across retries
  const baseMessages: Array<{ role: string; content: string }> = [];
  if (systemPrompt) baseMessages.push({ role: "system", content: systemPrompt });

  // Append JSON schema hint if needed
  if (responseSchema) {
    const schemaHint = `\n\nYou MUST return valid JSON only, matching this schema:\n${JSON.stringify(responseSchema, null, 2)}`;
    if (baseMessages[0]?.role === "system") {
      baseMessages[0] = { ...baseMessages[0], content: baseMessages[0].content + schemaHint };
    } else {
      baseMessages.unshift({ role: "system", content: `Return only valid JSON.${schemaHint}` });
    }
  }

  baseMessages.push({ role: "user", content: userPrompt });

  const errors: string[] = [];

  // Try each model in the chain
  for (const orModel of OPENROUTER_FALLBACK_CHAIN) {
    const body: Record<string, unknown> = {
      model: orModel,
      messages: baseMessages,
      temperature,
      max_tokens,
      ...(responseSchema ? { response_format: { type: "json_object" } } : {}),
    };

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s timeout

      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openRouterApiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "https://kaizen.local",
          "X-Title": "Kaizen OS",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!res.ok) {
        const errText = await res.text();
        const errMsg = `[${orModel}] ${res.status}: ${errText}`;
        console.warn(`[AI] OpenRouter model failed, trying next — ${errMsg}`);
        errors.push(errMsg);
        continue; // try next model
      }

      const data = await res.json() as {
        choices?: Array<{ message?: { content?: string } }>;
        error?: { message: string };
      };

      if (data.error) {
        const errMsg = `[${orModel}] ${data.error.message}`;
        console.warn(`[AI] OpenRouter model error, trying next — ${errMsg}`);
        errors.push(errMsg);
        continue;
      }

      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        errors.push(`[${orModel}] empty response`);
        continue;
      }

      console.log(`[AI] OpenRouter succeeded with model: ${orModel}`);
      return content;
    } catch (fetchErr) {
      const errMsg = `[${orModel}] network error: ${fetchErr instanceof Error ? fetchErr.message : fetchErr}`;
      console.warn(`[AI] ${errMsg}`);
      errors.push(errMsg);
    }
  }

  // All models exhausted
  throw new Error(
    `All OpenRouter fallback models failed:\n${errors.map((e, i) => `  ${i + 1}. ${e}`).join("\n")}`
  );
}

// ─── Gemini generation ────────────────────────────────────────────────────────
async function generateWithGemini(
  userPrompt: string,
  options: GenerateOptions
): Promise<string> {
  if (!genAI) throw new Error("Gemini client not initialized");

  const { model = "gemini-2.0-flash", temperature = 0.7, max_tokens = 4096, systemPrompt, responseSchema } = options;

  const generationConfig: GenerationConfig = {
    temperature,
    maxOutputTokens: max_tokens,
    ...(responseSchema
      ? { responseMimeType: "application/json", responseSchema: responseSchema as never }
      : {}),
  };

  const geminiModel = genAI.getGenerativeModel({
    model,
    ...(systemPrompt ? { systemInstruction: systemPrompt } : {}),
    generationConfig,
  });

  const result = await geminiModel.generateContent(userPrompt);
  return result.response.text();
}

// ─── Main generate() with automatic fallback ──────────────────────────────────

/**
 * Generate text using Gemini (primary) with automatic fallback chain through OpenRouter.
 * Falls back on quota errors (429, resource_exhausted) or if Gemini isn't configured.
 * Tries each model in OPENROUTER_FALLBACK_CHAIN in order until one succeeds.
 */
export async function generate(
  userPrompt: string,
  options: GenerateOptions = {}
): Promise<string> {
  // If Gemini is not configured, go straight to OpenRouter chain
  if (!genAI) {
    console.log("[AI] Using OpenRouter chain (no Gemini key configured)");
    return generateWithOpenRouter(userPrompt, options);
  }

  // Try Gemini first
  try {
    return await generateWithGemini(userPrompt, options);
  } catch (err) {
    if (isQuotaError(err)) {
      console.warn("[AI] Gemini quota/rate-limit hit — trying OpenRouter fallback chain");
      return generateWithOpenRouter(userPrompt, options);
    }
    // Non-quota errors — don't fallback, throw directly
    throw err;
  }
}

// ─── Embeddings (Gemini only — much higher limits than generation) ─────────────

/**
 * Generate embeddings using Gemini text-embedding-004.
 * Returns a 768-dimensional float32 array.
 * Note: embeddings stay on Gemini — they have much higher limits than generation.
 */
export async function embed(text: string): Promise<number[]> {
  if (!genAI) {
    throw new Error(
      "GEMINI_API_KEY is required for embeddings (OpenRouter does not support embeddings). " +
      "Generation can use OpenRouter as fallback, but embeddings need Gemini."
    );
  }

  const embeddingModel = genAI.getGenerativeModel({ model: "text-embedding-004" });
  const result = await embeddingModel.embedContent(text);
  return result.embedding.values;
}

/**
 * Batch embed multiple texts.
 */
export async function embedBatch(texts: string[]): Promise<number[][]> {
  return Promise.all(texts.map(embed));
}
