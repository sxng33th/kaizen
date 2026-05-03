// Diet meal plan generation pipeline — Structure-only (recipes are on-demand).
// Architecture reference: docs/diet-architecture.md — read §3 before modifying prompts.
import { runPrompt, type PromptTemplate } from "@/lib/ai/engine";
import { type MealPlanAI } from "@/lib/ai/schemas/diet";
import { calculateMacroTargets, type Goal } from "./nutrition";
import type { UserProfile } from "@prisma/client";
import { z } from "zod";

// ─── Step 1: Plan Structure (meal names + macros + grocery list) ──────────────
// Recipes are NOT generated here — they are fetched on-demand per meal via
// POST /api/diet/recipe when the user opens a meal card.

const STRUCTURE_EXAMPLE = `{
  "week": "2026-W18",
  "meals": [
    { "day": "Mon", "mealType": "breakfast", "name": "Masala Oats", "calories": 420, "macros": { "calories": 420, "protein": 20, "carbs": 55, "fat": 12, "fiber": 8 } },
    { "day": "Mon", "mealType": "lunch",     "name": "Dal Tadka with Rice", "calories": 520, "macros": { "calories": 520, "protein": 25, "carbs": 70, "fat": 12, "fiber": 9 } },
    { "day": "Mon", "mealType": "dinner",    "name": "Paneer Tikka with Roti", "calories": 650, "macros": { "calories": 650, "protein": 38, "carbs": 55, "fat": 25, "fiber": 6 } },
    { "day": "Mon", "mealType": "snack",     "name": "Sprout Chaat", "calories": 180, "macros": { "calories": 180, "protein": 10, "carbs": 25, "fat": 3, "fiber": 5 } }
  ],
  "grocery_list": [
    { "ingredient": "rolled oats", "amount": "350", "unit": "g", "category": "grains", "checked": false, "estimatedPrice": 1.20 },
    { "ingredient": "chicken breast", "amount": "900", "unit": "g", "category": "protein", "checked": false, "estimatedPrice": 6.50 },
    { "ingredient": "mixed greens", "amount": "200", "unit": "g", "category": "produce", "checked": false, "estimatedPrice": 2.00 }
  ],
  "weekly_summary": {
    "total_calories": 12600,
    "avg_daily_calories": 1800,
    "total_protein": 882,
    "total_carbs": 1134,
    "total_fat": 392,
    "total_fiber": 154
  }
}`;

const PLAN_STRUCTURE_SCHEMA = z.object({
  week: z.string(),
  meals: z.array(
    z.object({
      day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]),
      mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]),
      name: z.string(),
      calories: z.number(),
      macros: z.object({
        // calories is optional — repair models often strip it as a perceived "duplicate"
        // the .transform() below fills it from the top-level calories field
        // See docs/diet-architecture.md §5.1
        calories: z.number().optional(),
        protein: z.number().default(0),
        carbs:   z.number().default(0),
        fat:     z.number().default(0),
        fiber:   z.number().default(0),
      }),
    }).transform((meal) => ({
      ...meal,
      macros: { ...meal.macros, calories: meal.macros.calories ?? meal.calories },
    }))
  ),
  grocery_list: z.array(
    z.union([
      z.object({
        ingredient: z.string(),
        amount: z.string(),
        unit: z.string(),
        category: z.enum(["produce", "protein", "dairy", "grains", "pantry", "frozen", "other"]),
        checked: z.boolean().default(false),
        estimatedPrice: z.number().optional(),
      }),
      z.string().transform((s) => ({
        ingredient: s,
        amount: "as needed",
        unit: "",
        category: "other" as const,
        checked: false,
        estimatedPrice: undefined,
      })),
    ])
  ),
  weekly_summary: z.object({
    total_calories:     z.number().default(0),
    avg_daily_calories: z.number().default(0),
    total_protein:      z.number().default(0),
    total_carbs:        z.number().default(0),
    total_fat:          z.number().default(0),
    total_fiber:        z.number().default(0),
  }),
});

const STRUCTURE_TEMPLATE: PromptTemplate = {
  system: `You are a certified nutritionist. Generate a complete 7-day meal plan structure.
Output ONLY valid JSON. No markdown, no explanation.
RULES:
- "day" must be: "Mon","Tue","Wed","Thu","Fri","Sat","Sun"
- "mealType" must be: "breakfast","lunch","dinner","snack"
- Generate EXACTLY 28 meal entries (4 per day × 7 days)
- "grocery_list" items must be objects with: ingredient, amount, unit, category (produce/protein/dairy/grains/pantry/frozen/other), checked, estimatedPrice (USD number)
- "estimatedPrice" is the estimated USD cost for the stated amount of that ingredient
- Consolidate grocery items (no duplicates, combine quantities)

FOLLOW THIS EXACT STRUCTURE:
${STRUCTURE_EXAMPLE}`,
  user: `Week: {{ week }}
User: {{ name }}, {{ age }}y, {{ sex }}, {{ weight }}kg, {{ height }}cm
Goal: {{ goal }}
Cuisine region: {{ region }}
Budget mode: {{ budgetMode }} ({{ budgetHint }})
Dietary restrictions: {{ restrictions }}
Favourite meals to include when possible: {{ favMeals }}
Daily targets: {{ calories }} kcal | Protein: {{ protein_g }}g | Carbs: {{ carbs_g }}g | Fat: {{ fat_g }}g | Fiber: {{ fiber_g }}g

Generate ALL 28 meals (Mon–Sun, breakfast/lunch/dinner/snack each day) plus the consolidated weekly grocery list with estimated prices.
Return ONLY the JSON.`,
};

// ─── Orchestrator ─────────────────────────────────────────────────────────────

export async function generateMealPlan(input: {
  profile: UserProfile;
  weekLabel: string;
}): Promise<Omit<MealPlanAI, "meals"> & { meals: Array<Omit<MealPlanAI["meals"][0], "recipe">> }> {
  const { profile, weekLabel } = input;
  const restrictions = JSON.parse(profile.restrictions || "[]") as string[];
  const favMeals = JSON.parse((profile as any).favMeals || "[]") as string[];
  const region = (profile as any).region || "International";
  const budgetMode = (profile as any).budgetMode || "medium";
  const targets = calculateMacroTargets(profile.weight, profile.tdee, profile.goal as Goal);

  const BUDGET_HINTS: Record<string, string> = {
    budget:  "use affordable pantry staples, lentils, eggs, seasonal produce, minimal processed foods",
    medium:  "balance quality and cost, fresh produce, lean proteins, whole grains",
    premium: "use high-quality cuts, specialty ingredients, superfoods, diverse proteins",
  };

  // ── Step 1: Plan structure ────────────────────────────────────────────────
  // Generates 28 meals + grocery list + weekly summary. NO recipes.
  // Recipes are generated on-demand via POST /api/diet/recipe.
  //
  // max_tokens: 8192 — Step 1 output is ~11-12k chars (~3000 tokens).
  // 4096 default causes mid-JSON truncation. See docs/diet-architecture.md §5.2
  console.log("[Planner] Generating plan structure (28 meals + grocery list)...");
  const structure = await runPrompt<z.infer<typeof PLAN_STRUCTURE_SCHEMA>>(
    STRUCTURE_TEMPLATE,
    {
      week: weekLabel,
      name: profile.name,
      age: profile.age,
      sex: profile.sex,
      weight: profile.weight,
      height: profile.height,
      goal: profile.goal.replace("_", " "),
      region,
      budgetMode,
      budgetHint: BUDGET_HINTS[budgetMode] ?? BUDGET_HINTS.medium,
      restrictions: restrictions.length > 0 ? restrictions.join(", ") : "none",
      favMeals: favMeals.length > 0 ? favMeals.join(", ") : "none specified",
      calories: targets.calories,
      protein_g: targets.protein_g,
      carbs_g: targets.carbs_g,
      fat_g: targets.fat_g,
      fiber_g: targets.fiber_g,
    },
    PLAN_STRUCTURE_SCHEMA,
    { max_tokens: 8192 }
  );
  console.log(
    `[Planner] Done: ${structure.meals.length} meals, ${structure.grocery_list.length} grocery items`
  );

  return {
    week: structure.week,
    meals: structure.meals,
    grocery_list: structure.grocery_list as MealPlanAI["grocery_list"],
    weekly_summary: structure.weekly_summary,
  };
}

export function getWeekLabel(date: Date = new Date()): string {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const week1 = new Date(d.getFullYear(), 0, 4);
  const weekNum =
    Math.round(
      ((d.getTime() - week1.getTime()) / 86400000 -
        3 +
        ((week1.getDay() + 6) % 7)) /
        7
    ) + 1;
  return `${d.getFullYear()}-W${String(weekNum).padStart(2, "0")}`;
}

export function getWeekStart(date: Date = new Date()): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  d.setDate(diff);
  d.setHours(0, 0, 0, 0);
  return d;
}
