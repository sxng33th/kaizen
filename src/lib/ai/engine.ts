import { z } from "zod";

// Architecture reference & failure mode catalogue: docs/diet-architecture.md
// In Zod v4, use z.ZodTypeAny for generic schema passing
type AnyZodSchema = z.ZodTypeAny;

/**
 * Simple template engine: replaces {{ variable }} with values.
 */
export function interpolate(template: string, vars: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, key) => {
    const value = key.split(".").reduce((obj: unknown, k: string) => {
      if (obj && typeof obj === "object") return (obj as Record<string, unknown>)[k];
      return undefined;
    }, vars as unknown);
    if (value === undefined) return `{{${key}}}`;
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  });
}

export interface PromptTemplate {
  system: string;
  user: string;
}

/**
 * Run an AI operation with schema validation and auto-repair.
 */
export async function runPrompt<T>(
  template: PromptTemplate,
  vars: Record<string, unknown>,
  schema: AnyZodSchema,
  options: { model?: string; temperature?: number; max_tokens?: number } = {}
): Promise<T> {
  const { generate } = await import("./client");
  const systemPrompt = interpolate(template.system, vars);
  const userPrompt = interpolate(template.user, vars);

  const raw = await generate(userPrompt, {
    model: (options.model as never) ?? "gemini-2.0-flash",
    temperature: options.temperature ?? 0.7,
    max_tokens: options.max_tokens,
    systemPrompt,
  });

  // Strip markdown code fences that some models add
  const stripped = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  // Detect early refusals: raw output is a JSON error object
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch {
    // Not valid JSON at all — go straight to repair
    parsed = null;
    console.warn("[AI Engine] Raw output was not valid JSON:", stripped.slice(0, 200));
  }

  // Check if the model returned a refusal/error object instead of the expected data
  const isRefusal =
    parsed !== null &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    "error" in (parsed as object) &&
    !("meals" in (parsed as object));

  if (!isRefusal && parsed !== null) {
    try {
      return schema.parse(parsed) as T;
    } catch (firstError) {
      console.warn("[AI Engine] Validation failed, attempting repair. Raw:", stripped.slice(0, 300));
    }
  } else if (isRefusal) {
    console.warn("[AI Engine] Model returned a refusal:", JSON.stringify(parsed).slice(0, 200));
  }

  // Repair attempt.
  // ⚠️ KNOWN LIMITATION: For large outputs (e.g. 28-meal structure), the repair
  // prompt only receives the first 3000 chars of the failed output. If the original
  // failure was caused by TOKEN TRUNCATION, repair will also truncate and fail.
  // The correct fix is to increase max_tokens on the original call, not rely on repair.
  // See docs/diet-architecture.md §5.7
  const repairPrompt = `The following JSON failed validation. Rewrite it to exactly match the required schema.

FAILED OUTPUT:
${stripped.slice(0, 3000)}

REQUIREMENTS:
- "day" must be exactly one of: "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"
- "mealType" must be exactly one of: "breakfast", "lunch", "dinner", "snack"
- "macros" object MUST include the "calories" field (do not remove it)
- "grocery_list" items must be objects: { "ingredient": "...", "amount": "...", "unit": "...", "category": "produce|protein|dairy|grains|pantry|frozen|other", "checked": false }
- "weekly_summary" must have: total_calories, avg_daily_calories, total_protein, total_carbs, total_fat, total_fiber
- Return ONLY valid JSON. No markdown. No explanation.`;

  const repaired = await generate(repairPrompt, {
    model: "gemini-2.0-flash" as never,
    temperature: 0.1,
    max_tokens: options.max_tokens ?? 8192, // match the original call's budget
    systemPrompt: "You are a JSON repair assistant. Output ONLY valid JSON, nothing else.",
  });

  const repairedStripped = repaired
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .trim();

  try {
    const parsedRepaired = JSON.parse(repairedStripped);
    return schema.parse(parsedRepaired) as T;
  } catch (repairError) {
    throw new Error(
      `AI output failed validation after repair attempt.\n` +
        `Original error: model returned ${isRefusal ? "a refusal" : "invalid structure"}\n` +
        `Repair error: ${repairError instanceof Error ? repairError.message : repairError}\n` +
        `Raw output (first 500 chars): ${stripped.slice(0, 500)}\n` +
        `Repaired (first 500 chars): ${repairedStripped.slice(0, 500)}`
    );
  }
}

/**
 * Convert a Zod schema to a Gemini-compatible JSON Schema object.
 * Handles common Zod types used in this project.
 */
export function zodToGeminiSchema(schema: AnyZodSchema): object {
  return convertZod(schema);
}

function convertZod(schema: AnyZodSchema): object {
  if (schema instanceof z.ZodObject) {
    const shape = schema.shape as Record<string, AnyZodSchema>;
    const properties: Record<string, object> = {};
    const required: string[] = [];
    for (const [key, val] of Object.entries(shape)) {
      properties[key] = convertZod(val as AnyZodSchema);
      if (!(val instanceof z.ZodOptional)) required.push(key);
    }
    return { type: "object", properties, required };
  }
  if (schema instanceof z.ZodArray) {
    return { type: "array", items: convertZod(schema.element as AnyZodSchema) };
  }
  if (schema instanceof z.ZodString) return { type: "string" };
  if (schema instanceof z.ZodNumber) return { type: "number" };
  if (schema instanceof z.ZodBoolean) return { type: "boolean" };
  if (schema instanceof z.ZodOptional) return convertZod(schema.unwrap() as AnyZodSchema);
  if (schema instanceof z.ZodEnum) return { type: "string", enum: schema.options };
  if (schema instanceof z.ZodRecord) return { type: "object", additionalProperties: convertZod(schema.valueType as AnyZodSchema) };
  if (schema instanceof z.ZodDefault) return convertZod(schema.removeDefault() as AnyZodSchema);
  return { type: "string" };
}
