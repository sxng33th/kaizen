import fs from "fs/promises";
import path from "path";
import type { MealPlanAI } from "@/lib/ai/schemas/diet";
import type { UserProfile } from "@prisma/client";

const JOURNAL_BASE = path.resolve(process.cwd(), "data/journal");

/**
 * Write a meal plan to the markdown journal.
 * Returns the relative journal path.
 */
export async function writeMealPlanJournal(
  plan: MealPlanAI,
  weekLabel: string,
  weekStart: Date
): Promise<string> {
  const dir = path.join(JOURNAL_BASE, "diet", "plans");
  await fs.mkdir(dir, { recursive: true });

  const filePath = path.join(dir, `${weekLabel}.md`);
  const relativePath = `diet/plans/${weekLabel}.md`;

  const dayNames: Record<string, string> = {
    Mon: "Monday",
    Tue: "Tuesday",
    Wed: "Wednesday",
    Thu: "Thursday",
    Fri: "Friday",
    Sat: "Saturday",
    Sun: "Sunday",
  };

  const dayDates: Record<string, string> = {};
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  days.forEach((d, i) => {
    const date = new Date(weekStart);
    date.setDate(date.getDate() + i);
    dayDates[d] = date.toLocaleDateString("en-IN", {
      month: "long",
      day: "numeric",
    });
  });

  const mealsByDay: Record<string, typeof plan.meals> = {};
  for (const meal of plan.meals) {
    if (!mealsByDay[meal.day]) mealsByDay[meal.day] = [];
    mealsByDay[meal.day].push(meal);
  }

  const mealOrder = ["breakfast", "lunch", "dinner", "snack"];

  let md = `---
type: meal-plan
id: ${weekLabel}
week: ${weekLabel}
week_start: ${weekStart.toISOString().split("T")[0]}
generated_at: ${new Date().toISOString()}
total_calories: ${plan.weekly_summary.total_calories}
avg_daily_calories: ${plan.weekly_summary.avg_daily_calories}
avg_daily_protein: ${Math.round(plan.weekly_summary.total_protein / 7)}g
tags: [ai-generated, meal-plan]
---

# Meal Plan: ${weekLabel}

**Total Week**: ${plan.weekly_summary.total_calories.toLocaleString()} kcal | **Daily Avg**: ${plan.weekly_summary.avg_daily_calories} kcal | **Avg Protein**: ${Math.round(plan.weekly_summary.total_protein / 7)}g/day

`;

  for (const day of days) {
    const meals = mealsByDay[day] ?? [];
    md += `## ${dayNames[day]}, ${dayDates[day]}\n\n`;

    const ordered = mealOrder.flatMap((type) =>
      meals.filter((m) => m.mealType === type)
    );

    for (const meal of ordered) {
      const mealTypeLabel =
        meal.mealType.charAt(0).toUpperCase() + meal.mealType.slice(1);
      md += `### ${mealTypeLabel} — ${meal.name}\n`;
      md += `**${meal.calories} kcal** | P: ${meal.macros.protein}g | C: ${meal.macros.carbs}g | F: ${meal.macros.fat}g | Fiber: ${meal.macros.fiber}g\n\n`;

      if (meal.recipe.ingredients.length > 0) {
        md += `**Ingredients** (${meal.recipe.servings} serving${meal.recipe.servings > 1 ? "s" : ""}):\n`;
        for (const ing of meal.recipe.ingredients) {
          md += `- ${ing.amount} ${ing.unit} ${ing.name}\n`;
        }
        md += "\n";
      }

      if (meal.recipe.steps.length > 0) {
        md += `**Steps** (Prep: ${meal.recipe.prepTime}min | Cook: ${meal.recipe.cookTime}min):\n`;
        meal.recipe.steps.forEach((step, i) => {
          md += `${i + 1}. ${step}\n`;
        });
        md += "\n";
      }
    }
  }

  // Grocery list
  const groceryByCategory: Record<string, typeof plan.grocery_list> = {};
  for (const item of plan.grocery_list) {
    if (!groceryByCategory[item.category]) groceryByCategory[item.category] = [];
    groceryByCategory[item.category].push(item);
  }

  md += `## 🛒 Grocery List\n\n`;
  const catOrder = ["produce", "protein", "dairy", "grains", "pantry", "frozen", "other"];
  for (const cat of catOrder) {
    const items = groceryByCategory[cat] ?? [];
    if (items.length === 0) continue;
    md += `### ${cat.charAt(0).toUpperCase() + cat.slice(1)}\n`;
    for (const item of items) {
      md += `- [ ] ${item.amount} ${item.unit} ${item.ingredient}\n`;
    }
    md += "\n";
  }

  // Weekly summary table
  md += `## 📊 Weekly Nutritional Summary\n\n`;
  md += `| Metric | Total | Daily Avg |\n`;
  md += `|--------|-------|----------|\n`;
  md += `| Calories | ${plan.weekly_summary.total_calories.toLocaleString()} kcal | ${plan.weekly_summary.avg_daily_calories} kcal |\n`;
  md += `| Protein | ${plan.weekly_summary.total_protein}g | ${Math.round(plan.weekly_summary.total_protein / 7)}g |\n`;
  md += `| Carbs | ${plan.weekly_summary.total_carbs}g | ${Math.round(plan.weekly_summary.total_carbs / 7)}g |\n`;
  md += `| Fat | ${plan.weekly_summary.total_fat}g | ${Math.round(plan.weekly_summary.total_fat / 7)}g |\n`;
  md += `| Fiber | ${plan.weekly_summary.total_fiber}g | ${Math.round(plan.weekly_summary.total_fiber / 7)}g |\n\n`;

  if (plan.ai_notes) {
    md += `## 🤖 AI Notes\n\n${plan.ai_notes}\n`;
  }

  await fs.writeFile(filePath, md, "utf-8");
  return relativePath;
}

/**
 * Write a recipe to the markdown journal.
 */
export async function writeRecipeJournal(
  recipeId: string,
  recipe: {
    name: string;
    description?: string | null;
    servings: number;
    prepTime: number;
    cookTime: number;
    ingredients: Array<{ name: string; amount: string; unit: string }>;
    steps: string[];
    macros: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
    micros: Record<string, number>;
    tags: string[];
  }
): Promise<string> {
  const dir = path.join(JOURNAL_BASE, "diet", "recipes");
  await fs.mkdir(dir, { recursive: true });

  const slug = recipe.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const filePath = path.join(dir, `${slug}-${recipeId.slice(-6)}.md`);
  const relativePath = `diet/recipes/${slug}-${recipeId.slice(-6)}.md`;

  let md = `---
type: recipe
id: ${recipeId}
name: ${recipe.name}
generated_at: ${new Date().toISOString()}
calories: ${recipe.macros.calories}
tags: [${recipe.tags.join(", ")}]
---

# ${recipe.name}

${recipe.description ?? ""}

**Servings**: ${recipe.servings} | **Prep**: ${recipe.prepTime}min | **Cook**: ${recipe.cookTime}min | **Total**: ${recipe.prepTime + recipe.cookTime}min

## Nutrition (per serving)
| Macro | Amount |
|-------|--------|
| Calories | ${recipe.macros.calories} kcal |
| Protein | ${recipe.macros.protein}g |
| Carbohydrates | ${recipe.macros.carbs}g |
| Fat | ${recipe.macros.fat}g |
| Fiber | ${recipe.macros.fiber}g |

## Ingredients
`;

  for (const ing of recipe.ingredients) {
    md += `- ${ing.amount} ${ing.unit} ${ing.name}\n`;
  }

  md += `\n## Instructions\n\n`;
  recipe.steps.forEach((step, i) => {
    md += `${i + 1}. ${step}\n`;
  });

  if (Object.keys(recipe.micros).length > 0) {
    md += `\n## Micronutrients\n`;
    for (const [micro, value] of Object.entries(recipe.micros)) {
      md += `- ${micro.replace(/_/g, " ")}: ${value}\n`;
    }
  }

  await fs.writeFile(filePath, md, "utf-8");
  return relativePath;
}

/**
 * Write an AI insight/analysis to the journal.
 */
export async function writeInsightJournal(
  title: string,
  content: string,
  tags: string[] = []
): Promise<string> {
  const dir = path.join(JOURNAL_BASE, "diet", "insights");
  await fs.mkdir(dir, { recursive: true });

  const date = new Date().toISOString().split("T")[0];
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  const fileName = `${date}-${slug}.md`;
  const filePath = path.join(dir, fileName);
  const relativePath = `diet/insights/${fileName}`;

  const md = `---
type: insight
title: ${title}
generated_at: ${new Date().toISOString()}
tags: [${["insight", "ai-generated", ...tags].join(", ")}]
---

# ${title}

${content}
`;

  await fs.writeFile(filePath, md, "utf-8");
  return relativePath;
}
