import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { generateMealPlan, getWeekLabel, getWeekStart } from "@/lib/modules/diet/planner";
import { writeMealPlanJournal, writeRecipeJournal } from "@/lib/journal/writer";
import { indexJournalFile } from "@/lib/search/index";

// GET /api/diet/plan?week=2026-W18
export async function GET(req: NextRequest) {
  const week = req.nextUrl.searchParams.get("week") ?? getWeekLabel();

  const plan = await prisma.mealPlan.findUnique({
    where: { weekLabel: week },
    include: { meals: { include: { recipe: true }, orderBy: [{ day: "asc" }, { mealType: "asc" }] } },
  });

  if (!plan) {
    return NextResponse.json({ error: "No plan found for this week" }, { status: 404 });
  }

  // Parse all JSON string fields stored in SQLite
  return NextResponse.json({
    ...plan,
    estimatedCost: plan.estimatedCost,
    budgetMode: plan.budgetMode,
    groceryList: safeParseJson(plan.groceryList, []),
    weeklyMacros: safeParseJson(plan.weeklyMacros, {}),
    meals: plan.meals.map((meal) => ({
      ...meal,
      macros: safeParseJson(meal.macros, {}),
      recipe: meal.recipe
        ? {
            ...meal.recipe,
            ingredients: safeParseJson(meal.recipe.ingredients, []),
            steps: safeParseJson(meal.recipe.steps, []),
            macros: safeParseJson(meal.recipe.macros, {}),
            micros: safeParseJson(meal.recipe.micros, {}),
            tags: safeParseJson(meal.recipe.tags, []),
          }
        : null,
    })),
  });
}

function safeParseJson<T>(val: string | null | undefined, fallback: T): T {
  if (!val) return fallback;
  try { return JSON.parse(val) as T; } catch { return fallback; }
}

// POST /api/diet/plan — generate a new meal plan for a given week
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const weekLabel: string = body.week ?? getWeekLabel();

    // Check if plan already exists
    const existing = await prisma.mealPlan.findUnique({
      where: { weekLabel },
    });
    if (existing && !body.force) {
      return NextResponse.json(
        { error: "Plan already exists for this week. Pass force:true to regenerate." },
        { status: 409 }
      );
    }

    // Load user profile
    const profile = await prisma.userProfile.findUnique({ where: { id: "local" } });
    if (!profile) {
      return NextResponse.json(
        { error: "User profile not set up. Complete onboarding first." },
        { status: 400 }
      );
    }

    // Generate plan via AI
    const aiPlan = await generateMealPlan({ profile, weekLabel });

    const weekStart = getWeekStart(new Date());

    // Delete existing plan if regenerating
    if (existing) {
      await prisma.mealPlan.delete({ where: { weekLabel } });
    }

    // Compute estimated weekly grocery cost
    const estimatedCost = aiPlan.grocery_list.reduce((sum, item) => {
      const price = (item as { estimatedPrice?: number }).estimatedPrice;
      return sum + (price ?? 0);
    }, 0);

    const mealPlan = await prisma.mealPlan.create({
      data: {
        weekLabel,
        weekStart,
        groceryList: JSON.stringify(aiPlan.grocery_list),
        weeklyMacros: JSON.stringify(aiPlan.weekly_summary),
        estimatedCost: estimatedCost > 0 ? estimatedCost : null,
        budgetMode: profile.budgetMode ?? "medium",
        aiModel: "gemini-2.0-flash",
        promptVersion: "3.0",
        status: "active",
        meals: {
          create: aiPlan.meals.map((meal) => ({
            day: meal.day,
            mealType: meal.mealType,
            name: meal.name,
            calories: meal.calories,
            macros: JSON.stringify(meal.macros),
            // recipeId is null — recipes generated on-demand via POST /api/diet/recipe
          })),
        },
      },
    });

    // Write meal plan journal (async, non-blocking)
    (async () => {
      try {
        const journalPath = await writeMealPlanJournal(aiPlan as any, weekLabel, weekStart);
        await prisma.mealPlan.update({
          where: { id: mealPlan.id },
          data: { journalPath },
        });
        await indexJournalFile(journalPath, "meal-plan", {
          weekLabel,
          totalCalories: aiPlan.weekly_summary.total_calories,
        });
      } catch (err) {
        console.error("[Journal] Error writing journal:", err);
      }
    })();

    return NextResponse.json({ success: true, weekLabel, planId: mealPlan.id });
  } catch (err) {
    console.error("[Plan API] Error generating plan:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
