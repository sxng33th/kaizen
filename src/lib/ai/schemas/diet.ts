// SOURCE OF TRUTH for all diet AI output types and validation rules.
// Architecture reference: docs/diet-architecture.md — read §4 before modifying schemas.
import { z } from "zod";

// ─── Normalizers (called before validation) ───────────────────────────────────

const DAY_MAP: Record<string, string> = {
  monday: "Mon", tuesday: "Tue", wednesday: "Wed", thursday: "Thu",
  friday: "Fri", saturday: "Sat", sunday: "Sun",
  mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu",
  fri: "Fri", sat: "Sat", sun: "Sun",
};

const MEAL_MAP: Record<string, string> = {
  breakfast: "breakfast", lunch: "lunch", dinner: "dinner", snack: "snack",
  morning: "breakfast", evening: "dinner", supper: "dinner",
  "morning meal": "breakfast", "evening meal": "dinner",
};

function normalizeDay(v: unknown): string {
  if (typeof v !== "string") return String(v ?? "Mon");
  return DAY_MAP[v.toLowerCase().trim()] ?? v;
}

function normalizeMealType(v: unknown): string {
  if (typeof v !== "string") return String(v ?? "breakfast");
  return MEAL_MAP[v.toLowerCase().trim()] ?? v;
}

// ─── Ingredient ───────────────────────────────────────────────────────────────

export const IngredientSchema = z.object({
  name: z.string(),
  amount: z.string(),
  unit: z.string().default(""),
});

// ─── Macros ───────────────────────────────────────────────────────────────────

export const MacrosSchema = z.object({
  calories: z.number().default(0),
  protein: z.number().default(0),
  carbs: z.number().default(0),
  fat: z.number().default(0),
  fiber: z.number().default(0),
});

// ─── Micros ───────────────────────────────────────────────────────────────────

export const MicrosSchema = z.record(z.string(), z.number()).default({});

// ─── Recipe ───────────────────────────────────────────────────────────────────

export const RecipeSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  servings: z.number().int().positive().default(1),
  prepTime: z.number().int().nonnegative().default(15),
  cookTime: z.number().int().nonnegative().default(20),
  ingredients: z.array(IngredientSchema).min(1),
  steps: z.array(z.string()).min(1),
  macros: MacrosSchema,
  micros: MicrosSchema,
  tags: z.array(z.string()).default([]),
});

export type Recipe = z.infer<typeof RecipeSchema>;

// ─── Grocery Item ─────────────────────────────────────────────────────────────
// Accepts both structured objects AND bare strings (graceful degradation)

export const GroceryItemSchema = z.union([
  // Expected: structured object
  z.object({
    ingredient: z.string(),
    amount: z.string().default("as needed"),
    unit: z.string().default(""),
    category: z
      .string()
      .transform((v) => {
        const c = v.toLowerCase().trim();
        const valid = ["produce", "protein", "dairy", "grains", "pantry", "frozen", "other"];
        return valid.includes(c) ? c : "other";
      })
      .pipe(z.enum(["produce", "protein", "dairy", "grains", "pantry", "frozen", "other"])),
    checked: z.boolean().default(false),
    estimatedPrice: z.number().optional(), // USD estimate for this item
  }),
  // Fallback: bare string → convert to object
  z.string().transform((s) => ({
    ingredient: s,
    amount: "as needed",
    unit: "",
    category: "other" as const,
    checked: false,
    estimatedPrice: undefined,
  })),
]);

export type GroceryItem = {
  ingredient: string;
  amount: string;
  unit: string;
  category: "produce" | "protein" | "dairy" | "grains" | "pantry" | "frozen" | "other";
  checked: boolean;
};

// ─── Meal Entry ───────────────────────────────────────────────────────────────

export const MealEntrySchema = z.object({
  day: z
    .string()
    .transform(normalizeDay)
    .pipe(z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])),
  mealType: z
    .string()
    .transform(normalizeMealType)
    .pipe(z.enum(["breakfast", "lunch", "dinner", "snack"])),
  name: z.string(),
  calories: z.number(),
  macros: MacrosSchema,
  recipe: RecipeSchema,
});

export type MealEntry = z.infer<typeof MealEntrySchema>;

// ─── Weekly Summary ───────────────────────────────────────────────────────────
// Accept common field name variants that models use

export const WeeklySummarySchema = z
  .object({
    total_calories: z.number().optional(),
    avg_daily_calories: z.number().optional(),
    total_protein: z.number().optional(),
    total_carbs: z.number().optional(),
    total_fat: z.number().optional(),
    total_fiber: z.number().optional(),
    // Common aliases
    protein_grams: z.number().optional(),
    carbs_grams: z.number().optional(),
    fat_grams: z.number().optional(),
    fiber_grams: z.number().optional(),
    totalCalories: z.number().optional(),
    avgDailyCalories: z.number().optional(),
  })
  .transform((d) => ({
    total_calories: d.total_calories ?? d.totalCalories ?? 0,
    avg_daily_calories: d.avg_daily_calories ?? d.avgDailyCalories ?? Math.round((d.total_calories ?? d.totalCalories ?? 0) / 7),
    total_protein: d.total_protein ?? d.protein_grams ?? 0,
    total_carbs: d.total_carbs ?? d.carbs_grams ?? 0,
    total_fat: d.total_fat ?? d.fat_grams ?? 0,
    total_fiber: d.total_fiber ?? d.fiber_grams ?? 0,
  }));

// ─── Meal Plan (full AI output) ───────────────────────────────────────────────

export const MealPlanAISchema = z.object({
  week: z.string().optional().default("current"),
  meals: z.array(MealEntrySchema).min(1),
  grocery_list: z.array(GroceryItemSchema).min(1),
  weekly_summary: WeeklySummarySchema,
  ai_notes: z.string().optional(),
});

export type MealPlanAI = z.infer<typeof MealPlanAISchema>;

// ─── Target Macros ────────────────────────────────────────────────────────────

export const TargetMacrosSchema = z.object({
  calories: z.number(),
  protein_g: z.number(),
  carbs_g: z.number(),
  fat_g: z.number(),
  fiber_g: z.number(),
});

export type TargetMacros = z.infer<typeof TargetMacrosSchema>;
