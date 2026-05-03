// On-demand recipe generation for a single meal entry.
// Architecture reference: docs/diet-architecture.md — §3 (pipeline) and §7 (API layer).
//
// This is called lazily when the user opens a meal card that has no recipe yet.
// Each recipe is a standalone AI call, so it can be very detailed.
// The grocery_list from the parent MealPlan is used as ingredient context.

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { runPrompt, type PromptTemplate } from "@/lib/ai/engine";
import { RecipeSchema, type Recipe } from "@/lib/ai/schemas/diet";
import { writeRecipeJournal } from "@/lib/journal/writer";
import { indexJournalFile } from "@/lib/search/index";

// ─── Recipe prompt ────────────────────────────────────────────────────────────

const RECIPE_EXAMPLE = `{
  "name": "Dal Tadka with Jeera Rice",
  "description": "Classic Indian comfort food — smoky tempered lentils with fragrant cumin rice",
  "servings": 1,
  "prepTime": 10,
  "cookTime": 25,
  "ingredients": [
    { "name": "red lentils (masoor dal)", "amount": "80", "unit": "g" },
    { "name": "basmati rice", "amount": "60", "unit": "g" },
    { "name": "onion", "amount": "1", "unit": "medium, diced" },
    { "name": "tomato", "amount": "1", "unit": "medium, chopped" },
    { "name": "garlic", "amount": "3", "unit": "cloves, minced" },
    { "name": "cumin seeds", "amount": "1", "unit": "tsp" },
    { "name": "turmeric", "amount": "0.5", "unit": "tsp" },
    { "name": "ghee", "amount": "1", "unit": "tsp" }
  ],
  "steps": [
    "Rinse lentils and rice separately under cold water.",
    "Cook rice with 1.5× water and a pinch of salt until fluffy. Set aside.",
    "Pressure-cook lentils with turmeric and 2 cups water for 3 whistles (or simmer 20 min).",
    "Heat ghee in a pan. Add cumin seeds and let them splutter.",
    "Add onion; sauté until golden. Add garlic and cook 1 minute.",
    "Add tomatoes and cook until oil separates, about 5 minutes.",
    "Pour the cooked dal into the pan, stir to combine, and simmer 3 minutes.",
    "Serve dal over rice. Garnish with fresh coriander if available."
  ],
  "macros": { "calories": 520, "protein": 25, "carbs": 70, "fat": 12, "fiber": 9 },
  "micros": { "iron_mg": 4.5, "potassium_mg": 580, "folate_mcg": 120 },
  "tags": ["indian", "vegetarian", "high-protein", "budget-friendly"]
}`;

const RECIPE_TEMPLATE: PromptTemplate = {
  system: `You are a professional chef and nutritionist. Generate a single detailed recipe in JSON format.
Output ONLY valid JSON. No markdown, no explanation.
The recipe must be realistic, delicious, and match the macro targets closely.
Follow this exact structure:
${RECIPE_EXAMPLE}`,
  user: `Generate a complete, detailed recipe for: {{ mealName }}
Cuisine style: {{ region }}
Macro targets: {{ calories }} kcal | {{ protein }}g protein | {{ carbs }}g carbs | {{ fat }}g fat
Dietary restrictions: {{ restrictions }}

Available ingredients from the weekly grocery list (use as many as appropriate):
{{ availableIngredients }}

Requirements:
- Include at least 5 ingredients with precise amounts
- Include at least 5 clear cooking steps
- Add realistic micronutrient data (iron, potassium, vitamin C, etc.)
- Tag the recipe (cuisine, dietary type, cooking method, etc.)
Return ONLY the JSON.`,
};

// ─── GET /api/diet/recipe?mealEntryId=xxx ─────────────────────────────────────
// Returns the existing recipe for a meal entry (if generated).

export async function GET(req: NextRequest) {
  const mealEntryId = req.nextUrl.searchParams.get("mealEntryId");
  if (!mealEntryId) {
    return NextResponse.json({ error: "mealEntryId is required" }, { status: 400 });
  }

  const meal = await prisma.mealEntry.findUnique({
    where: { id: mealEntryId },
    include: { recipe: true },
  });

  if (!meal) return NextResponse.json({ error: "Meal not found" }, { status: 404 });
  if (!meal.recipe) return NextResponse.json({ recipe: null });

  return NextResponse.json({
    recipe: {
      ...meal.recipe,
      ingredients: safeParseJson(meal.recipe.ingredients, []),
      steps:       safeParseJson(meal.recipe.steps, []),
      macros:      safeParseJson(meal.recipe.macros, {}),
      micros:      safeParseJson(meal.recipe.micros, {}),
      tags:        safeParseJson(meal.recipe.tags, []),
    },
  });
}

// ─── POST /api/diet/recipe ────────────────────────────────────────────────────
// Generates a recipe for a meal entry and saves it to the DB.
// Body: { mealEntryId: string }

export async function POST(req: NextRequest) {
  try {
    const { mealEntryId } = await req.json();
    if (!mealEntryId) {
      return NextResponse.json({ error: "mealEntryId is required" }, { status: 400 });
    }

    // Load the meal entry + its plan's grocery list
    const meal = await prisma.mealEntry.findUnique({
      where: { id: mealEntryId },
      include: {
        recipe: true,
        plan: {
          select: { groceryList: true },
        },
      },
    });

    if (!meal) return NextResponse.json({ error: "Meal entry not found" }, { status: 404 });

    // Return cached recipe if already generated
    if (meal.recipe) {
      return NextResponse.json({
        cached: true,
        recipe: {
          ...meal.recipe,
          ingredients: safeParseJson(meal.recipe.ingredients, []),
          steps:       safeParseJson(meal.recipe.steps, []),
          macros:      safeParseJson(meal.recipe.macros, {}),
          micros:      safeParseJson(meal.recipe.micros, {}),
          tags:        safeParseJson(meal.recipe.tags, []),
        },
      });
    }

    // Load profile for context
    const profile = await prisma.userProfile.findUnique({ where: { id: "local" } });
    const region = (profile as any)?.region ?? "International";
    const restrictions = safeParseJson<string[]>((profile as any)?.restrictions, []);

    // Extract grocery items relevant to this meal from the weekly list
    const groceryList = safeParseJson<Array<{ ingredient: string; amount: string; unit: string }>>(
      meal.plan?.groceryList ?? null,
      []
    );
    const availableIngredients = groceryList.length > 0
      ? groceryList.map((g) => `${g.ingredient} (${g.amount} ${g.unit})`).join(", ")
      : "standard pantry ingredients";

    // Parse meal macros
    const macros = safeParseJson<{ calories: number; protein: number; carbs: number; fat: number; fiber: number }>(
      meal.macros,
      { calories: meal.calories, protein: 0, carbs: 0, fat: 0, fiber: 0 }
    );

    console.log(`[Recipe] Generating recipe for: ${meal.name}`);

    const recipe = await runPrompt<Recipe>(
      RECIPE_TEMPLATE,
      {
        mealName: meal.name,
        region,
        calories: macros.calories,
        protein:  macros.protein,
        carbs:    macros.carbs,
        fat:      macros.fat,
        restrictions: restrictions.length > 0 ? restrictions.join(", ") : "none",
        availableIngredients,
      },
      RecipeSchema,
      { max_tokens: 2048 } // One recipe — well within budget
    );

    console.log(`[Recipe] ✓ Generated: ${recipe.name}`);

    // Save recipe to DB
    const savedRecipe = await prisma.recipe.create({
      data: {
        name:        recipe.name,
        description: recipe.description ?? "",
        servings:    recipe.servings,
        prepTime:    recipe.prepTime,
        cookTime:    recipe.cookTime,
        ingredients: JSON.stringify(recipe.ingredients),
        steps:       JSON.stringify(recipe.steps),
        macros:      JSON.stringify(recipe.macros),
        micros:      JSON.stringify(recipe.micros ?? {}),
        tags:        JSON.stringify(recipe.tags ?? []),
      },
    });

    // Link to meal entry
    await prisma.mealEntry.update({
      where: { id: mealEntryId },
      data: { recipeId: savedRecipe.id },
    });

    // Journal + index (async, non-blocking)
    (async () => {
      try {
        const rPath = await writeRecipeJournal(savedRecipe.id, recipe);
        await prisma.recipe.update({
          where: { id: savedRecipe.id },
          data: { journalPath: rPath },
        });
        await indexJournalFile(rPath, "recipe", { name: recipe.name, tags: recipe.tags ?? [] });
      } catch (err) {
        console.error("[Recipe] Journal error:", err);
      }
    })();

    return NextResponse.json({ recipe, recipeId: savedRecipe.id });
  } catch (err) {
    console.error("[Recipe API] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

function safeParseJson<T>(val: string | null | undefined, fallback: T): T {
  if (!val) return fallback;
  try { return JSON.parse(val) as T; } catch { return fallback; }
}
