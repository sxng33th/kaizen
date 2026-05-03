"use client";

import { useState, useEffect, useCallback } from "react";
import styles from "./page.module.css";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_LABELS: Record<string, string> = {
  Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday",
  Fri: "Friday", Sat: "Saturday", Sun: "Sunday",
};
const MEAL_ORDER = ["breakfast", "lunch", "dinner", "snack"] as const;
const MEAL_LABELS: Record<string, string> = {
  breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snack: "Snack"
};
const MEAL_ICONS: Record<string, string> = {
  breakfast: "☀️", lunch: "🌤️", dinner: "🌙", snack: "🍎"
};

function getTodayDay(): string {
  const d = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return d[new Date().getDay()];
}

interface Macros { calories: number; protein: number; carbs: number; fat: number; fiber: number; }
interface TargetMacros { calories: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number; }
interface WeeklySummary { total_calories: number; avg_daily_calories: number; total_protein: number; total_carbs: number; total_fat: number; total_fiber: number; }
interface Recipe { name: string; description?: string; servings: number; ingredients: Array<{ name: string; amount: string; unit: string }>; steps: string[]; prepTime: number; cookTime: number; macros: Macros; tags: string[]; }
interface MealEntry {
  id: string; day: string; mealType: string; name: string; calories: number; macros: Macros;
  recipe?: Recipe | null;
}
interface MealPlan {
  id: string; weekLabel: string; meals: MealEntry[];
  groceryList: unknown[]; weeklyMacros: WeeklySummary; status: string;
  estimatedCost?: number; budgetMode?: string;
}

// ─── On-demand recipe hook ────────────────────────────────────────────────────

function useRecipe(meal: MealEntry | null) {
  const [recipe, setRecipe] = useState<Recipe | null>(meal?.recipe ?? null);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  // Sync when selected meal changes
  useEffect(() => {
    setRecipe(meal?.recipe ?? null);
    setStatus("idle");
    setError(null);
  }, [meal?.id]);

  const generate = useCallback(async (mealEntryId: string) => {
    setStatus("loading");
    setError(null);
    try {
      const res = await fetch("/api/diet/recipe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mealEntryId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Recipe generation failed");
      setRecipe(data.recipe);
      setStatus("idle");
      return data.recipe as Recipe;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
      setStatus("error");
      return null;
    }
  }, []);

  return { recipe, status, error, generate, setRecipe };
}

// ─── RecipePanel (shared by drawer + day view) ────────────────────────────────

function RecipePanel({ meal, recipe, status, error, onGenerate }: {
  meal: MealEntry;
  recipe: Recipe | null;
  status: "idle" | "loading" | "error";
  error: string | null;
  onGenerate: () => void;
}) {
  if (status === "loading") {
    return (
      <div className={styles.recipePending}>
        <span className="spinner" style={{ width: 18, height: 18 }} />
        <span>Generating recipe…</span>
      </div>
    );
  }

  if (!recipe) {
    return (
      <div className={styles.recipePending}>
        <span style={{ fontSize: 13, color: "var(--text-muted)" }}>Recipe not generated yet</span>
        <button className="btn btn-primary btn-sm" onClick={onGenerate} disabled={status !== "idle"}>
          ✨ Generate Recipe
        </button>
        {error && <span style={{ fontSize: 12, color: "var(--orange)" }}>{error}</span>}
      </div>
    );
  }

  return (
    <>
      <div className={styles.drawerMeta}>
        <span>⏱ Prep: {recipe.prepTime}min</span>
        <span>🔥 Cook: {recipe.cookTime}min</span>
        <span>⏰ Total: {(recipe.prepTime || 0) + (recipe.cookTime || 0)}min</span>
        <span>🍽 {recipe.servings} serving{recipe.servings !== 1 ? "s" : ""}</span>
      </div>

      {recipe.description && (
        <p style={{ fontSize: 13, color: "var(--text-secondary)", marginBottom: 16, lineHeight: 1.6 }}>
          {recipe.description}
        </p>
      )}

      <div className="divider" />

      <h3 style={{ marginBottom: 12 }}>Ingredients</h3>
      <ul className={styles.ingredientList}>
        {recipe.ingredients.map((ing, i) => (
          <li key={i} className={styles.ingredientItem}>
            <span className={styles.ingredientAmount}>{ing.amount} {ing.unit}</span>
            <span>{ing.name}</span>
          </li>
        ))}
      </ul>

      <div className="divider" />

      <h3 style={{ marginBottom: 12 }}>Instructions</h3>
      <ol className={styles.stepList}>
        {recipe.steps.map((step, i) => (
          <li key={i} className={styles.stepItem}>
            <span className={styles.stepNum}>{i + 1}</span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
    </>
  );
}

function MacroPills({ macros, compact = false }: { macros: Macros; compact?: boolean }) {
  return (
    <div className="macro-pills">
      {!compact && <span className="macro-pill kcal">{Math.round(macros.calories)} kcal</span>}
      <span className="macro-pill protein">P {Math.round(macros.protein)}g</span>
      <span className="macro-pill carbs">C {Math.round(macros.carbs)}g</span>
      <span className="macro-pill fat">F {Math.round(macros.fat)}g</span>
    </div>
  );
}

function MacroBar({ label, value, target, color }: { label: string; value: number; target: number; color: string }) {
  const pct = Math.min((value / target) * 100, 100);
  const over = value > target;
  return (
    <div className={styles.macroBar}>
      <div className={styles.macroBarHeader}>
        <span className={styles.macroBarLabel}>{label}</span>
        <span className={styles.macroBarValue} style={{ color: over ? "var(--orange)" : "var(--text-secondary)" }}>
          {Math.round(value)}g <span style={{ color: "var(--text-muted)" }}>/ {target}g</span>
        </span>
      </div>
      <div className="stat-bar">
        <div className="stat-bar-fill" style={{ width: `${pct}%`, background: over ? "var(--orange)" : color }} />
      </div>
    </div>
  );
}

// ─── Day View Meal Card (self-contained recipe state) ─────────────────────────

function DayMealCard({ type, meal }: { type: string; meal: MealEntry | null }) {
  const r = useRecipe(meal);

  return (
    <div className={`${styles.dayMealCard}${meal ? "" : ` ${styles.dayMealCardEmpty}`}`}>
      <div className={styles.dayMealCardHeader}>
        <div className={styles.dayMealCardTitle}>
          <span className={styles.dayMealCardIcon}>{MEAL_ICONS[type]}</span>
          <span>{MEAL_LABELS[type]}</span>
        </div>
        {meal && <MacroPills macros={meal.macros} />}
      </div>

      {meal ? (
        <div className={styles.dayMealCardBody}>
          <div className={styles.dayMealName}>{meal.name}</div>
          <div className="divider" style={{ margin: "12px 0" }} />
          <RecipePanel
            meal={meal}
            recipe={r.recipe}
            status={r.status}
            error={r.error}
            onGenerate={() => r.generate(meal.id)}
          />
        </div>
      ) : (
        <div style={{ padding: "16px 0", color: "var(--text-muted)", fontSize: 13 }}>No meal planned</div>
      )}
    </div>
  );
}

export default function DietPage() {
  const [plan, setPlan] = useState<MealPlan | null>(null);
  const [profile, setProfile] = useState<{ targetMacros: TargetMacros; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [selectedMeal, setSelectedMeal] = useState<MealEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weekLabel, setWeekLabel] = useState("");
  const [successAudio, setSuccessAudio] = useState<HTMLAudioElement | null>(null);
  const [viewMode, setViewMode] = useState<"week" | "day">("week");
  const [selectedDay, setSelectedDay] = useState<string>(getTodayDay());

  // On-demand recipe for the drawer (weekly view)
  const drawerRecipe = useRecipe(selectedMeal);

  useEffect(() => {
    const audio = new Audio("https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3");
    audio.volume = 0.4;
    setSuccessAudio(audio);
  }, []);

  const fetchData = useCallback(async (wk: string) => {
    setLoading(true);
    setError(null);
    try {
      const [planRes, profileRes] = await Promise.all([
        fetch(`/api/diet/plan?week=${wk}`),
        fetch("/api/diet/profile"),
      ]);
      if (profileRes.ok) setProfile(await profileRes.json());
      if (planRes.ok) setPlan(await planRes.json());
      else setPlan(null);
    } catch {
      setError("Failed to load data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const now = new Date();
    const d = new Date(now);
    d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
    const w1 = new Date(d.getFullYear(), 0, 4);
    const wn = Math.round(((d.getTime() - w1.getTime()) / 86400000 - 3 + ((w1.getDay() + 6) % 7)) / 7) + 1;
    const wl = `${d.getFullYear()}-W${String(wn).padStart(2, "0")}`;
    setWeekLabel(wl);
    fetchData(wl);
  }, [fetchData]);

  const handleGenerate = async (force = false) => {
    if (!profile) { window.location.href = "/diet/setup"; return; }
    setGenerating(true);
    setError(null);
    try {
      const res = await fetch("/api/diet/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ week: weekLabel, force }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409) {
          if (confirm("A plan already exists. Regenerate?")) handleGenerate(true);
        } else {
          setError(data.error ?? "Generation failed");
        }
        return;
      }
      successAudio?.play().catch(() => {});
      await fetchData(weekLabel);
    } catch {
      setError("Failed to generate plan");
    } finally {
      setGenerating(false);
    }
  };

  // Group meals by day
  const mealsByDay: Record<string, Record<string, MealEntry>> = {};
  if (plan?.meals) {
    for (const meal of plan.meals) {
      if (!mealsByDay[meal.day]) mealsByDay[meal.day] = {};
      mealsByDay[meal.day][meal.mealType] = meal;
    }
  }

  // Compute daily totals
  const dailyTotals: Record<string, number> = {};
  for (const day of DAYS) {
    const meals = mealsByDay[day] ?? {};
    dailyTotals[day] = Object.values(meals).reduce((s, m) => s + m.calories, 0);
  }

  const weeklyMacros = plan?.weeklyMacros as WeeklySummary | null;
  const targets = profile?.targetMacros;
  const todayDay = getTodayDay();

  // Daily view: compute macros for selected day
  const dayMeals = mealsByDay[selectedDay] ?? {};
  const dayMacros: Macros = Object.values(dayMeals).reduce(
    (acc, m) => ({
      calories: acc.calories + (m.macros?.calories ?? m.calories),
      protein: acc.protein + (m.macros?.protein ?? 0),
      carbs: acc.carbs + (m.macros?.carbs ?? 0),
      fat: acc.fat + (m.macros?.fat ?? 0),
      fiber: acc.fiber + (m.macros?.fiber ?? 0),
    }),
    { calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 }
  );

  return (
    <div>
      {/* Header */}
      <div className="page-header">
        <div className="page-title-block">
          <h1>🥗 Diet</h1>
          <p className="page-subtitle">
            {weekLabel} {profile ? `· ${profile.name}` : ""}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {/* View toggle */}
          {plan && (
            <div className={styles.viewToggle}>
              <button
                className={`${styles.viewToggleBtn}${viewMode === "week" ? ` ${styles.viewToggleBtnActive}` : ""}`}
                onClick={() => setViewMode("week")}
              >Week</button>
              <button
                className={`${styles.viewToggleBtn}${viewMode === "day" ? ` ${styles.viewToggleBtnActive}` : ""}`}
                onClick={() => setViewMode("day")}
              >Day</button>
            </div>
          )}
          {plan && (
            <button className="btn btn-secondary btn-sm" onClick={() => handleGenerate(true)} disabled={generating}>
              {generating ? <><span className="spinner" />Regenerating…</> : "↺ Regenerate"}
            </button>
          )}
          <a href="/diet/grocery" className="btn btn-secondary btn-sm">🛒 Grocery</a>
          <button
            className="btn btn-primary"
            onClick={() => handleGenerate(false)}
            disabled={generating || !!plan}
          >
            {generating
              ? <><span className="spinner" />Generating<span className={styles.genDots}><span>.</span><span>.</span><span>.</span></span></>
              : plan ? "✓ Plan Ready" : "✨ Generate Plan"}
          </button>
        </div>
      </div>

      <div className="page-content">
        {error && <div className={styles.errorBanner}>⚠️ {error}</div>}

        {loading ? (
          <div className={styles.loadingGrid}>
            {DAYS.map((d) => <div key={d} className={styles.loadingCard} />)}
          </div>
        ) : !plan ? (
          <div className="empty-state animate-fade-in-up">
            <div className="empty-state-icon">🥗</div>
            <h3>No meal plan yet</h3>
            <p>Generate your personalized weekly meal plan with full recipes, macros, and a grocery list.</p>
            {!profile && (
              <p style={{ color: "var(--orange)", fontSize: 12 }}>
                ⚠️ Set up your profile first to get personalized recommendations.
              </p>
            )}
            <div style={{ display: "flex", gap: 10, marginTop: 8 }}>
              {!profile && <a href="/diet/setup" className="btn btn-secondary">Set Up Profile</a>}
              <button className="btn btn-primary" onClick={() => handleGenerate(false)} disabled={generating || !profile}>
                {generating ? <><span className="spinner" />Generating…</> : "✨ Generate This Week's Plan"}
              </button>
            </div>
          </div>
        ) : viewMode === "week" ? (
          <>
            {/* Weekly macro summary */}
            {weeklyMacros && targets && (
              <div className={styles.weekSummary}>
                <div className={styles.weekSummaryHeader}>
                  <span className="card-title">Weekly Overview</span>
                  <div className="macro-pills">
                    <span className="macro-pill kcal">{weeklyMacros.total_calories?.toLocaleString()} kcal total</span>
                    <span className="macro-pill kcal">{weeklyMacros.avg_daily_calories} kcal/day avg</span>
                    {plan.estimatedCost && (
                      <span className="macro-pill" style={{ background: "rgba(52,211,153,0.1)", color: "var(--accent)" }}>
                        ~${plan.estimatedCost.toFixed(0)} est. grocery
                      </span>
                    )}
                  </div>
                </div>
                <div className={styles.macroBarsGrid}>
                  <MacroBar label="Protein" value={weeklyMacros.total_protein / 7} target={targets.protein_g} color="var(--macro-protein)" />
                  <MacroBar label="Carbs" value={weeklyMacros.total_carbs / 7} target={targets.carbs_g} color="var(--macro-carbs)" />
                  <MacroBar label="Fat" value={weeklyMacros.total_fat / 7} target={targets.fat_g} color="var(--macro-fat)" />
                  <MacroBar label="Fiber" value={weeklyMacros.total_fiber / 7} target={targets.fiber_g} color="var(--accent)" />
                </div>
              </div>
            )}

            {/* Meal grid */}
            <div className={styles.weekGrid}>
              {DAYS.map((day) => (
                <div key={day} className={`${styles.dayColumn}${day === todayDay ? ` ${styles.dayColumnToday}` : ""}`}>
                  <div className={styles.dayHeader}>
                    <span className={styles.dayName}>
                      {day}{day === todayDay && <span className={styles.todayBadge}>Today</span>}
                    </span>
                    <span className={styles.dayCalories}>{Math.round(dailyTotals[day])} kcal</span>
                  </div>
                  <div className={styles.dayMeals}>
                    {MEAL_ORDER.map((type) => {
                      const meal = mealsByDay[day]?.[type];
                      return (
                        <div
                          key={type}
                          className={`${styles.mealCard} ${meal ? styles.mealCardFilled : styles.mealCardEmpty}`}
                          onClick={() => meal && setSelectedMeal(meal)}
                        >
                          <div className={styles.mealCardIcon}>{MEAL_ICONS[type]}</div>
                          <div className={styles.mealCardBody}>
                            <div className={styles.mealType}>{MEAL_LABELS[type]}</div>
                            {meal ? (
                              <>
                                <div className={styles.mealName}>{meal.name}</div>
                                <MacroPills macros={meal.macros} compact />
                              </>
                            ) : (
                              <div className={styles.mealEmpty}>—</div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          /* ─── Daily View ─────────────────────────────────────────── */
          <div className="animate-fade-in-up">
            {/* Day selector */}
            <div className={styles.daySelectorRow}>
              {DAYS.map((day) => (
                <button
                  key={day}
                  className={`${styles.daySelectorBtn}${selectedDay === day ? ` ${styles.daySelectorBtnActive}` : ""}${day === todayDay ? ` ${styles.daySelectorBtnToday}` : ""}`}
                  onClick={() => setSelectedDay(day)}
                >
                  <span className={styles.daySelectorLabel}>{day}</span>
                  <span className={styles.daySelectorCal}>{Math.round(dailyTotals[day])} kcal</span>
                </button>
              ))}
            </div>

            {/* Day heading */}
            <div className={styles.dayViewHeading}>
              <h2>{DAY_LABELS[selectedDay]}{selectedDay === todayDay && <span className={styles.todayBadge} style={{ fontSize: 12 }}>Today</span>}</h2>
              {targets && (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <MacroBar label="Protein" value={dayMacros.protein} target={targets.protein_g} color="var(--macro-protein)" />
                </div>
              )}
            </div>

            {/* Day macros bar */}
            {targets && (
              <div className={styles.weekSummary} style={{ marginBottom: 20 }}>
                <div className={styles.weekSummaryHeader}>
                  <span className="card-title">Today&apos;s Macros</span>
                  <span className="macro-pill kcal">{Math.round(dayMacros.calories)} / {targets.calories} kcal</span>
                </div>
                <div className={styles.macroBarsGrid}>
                  <MacroBar label="Protein" value={dayMacros.protein} target={targets.protein_g} color="var(--macro-protein)" />
                  <MacroBar label="Carbs" value={dayMacros.carbs} target={targets.carbs_g} color="var(--macro-carbs)" />
                  <MacroBar label="Fat" value={dayMacros.fat} target={targets.fat_g} color="var(--macro-fat)" />
                  <MacroBar label="Fiber" value={dayMacros.fiber} target={targets.fiber_g} color="var(--accent)" />
                </div>
              </div>
            )}

            {/* Meal cards - large daily view */}
            <div className={styles.dayMealsList}>
              {MEAL_ORDER.map((type) => {
                const meal = dayMeals[type];
                return <DayMealCard key={type} type={type} meal={meal ?? null} />;
              })}
            </div>
          </div>
        )}
      </div>

      {/* Recipe drawer (weekly view) */}
      {selectedMeal && (
        <div className={styles.drawer} onClick={() => setSelectedMeal(null)}>
          <div className={styles.drawerPanel} onClick={(e) => e.stopPropagation()}>
            <div className={styles.drawerHeader}>
              <div>
                <div className={styles.drawerTag}>{MEAL_ICONS[selectedMeal.mealType]} {MEAL_LABELS[selectedMeal.mealType]}</div>
                <h2 style={{ marginTop: 6 }}>{selectedMeal.name}</h2>
                <div style={{ marginTop: 8 }}><MacroPills macros={selectedMeal.macros} /></div>
              </div>
              <button className="btn btn-ghost btn-sm" onClick={() => setSelectedMeal(null)}>✕</button>
            </div>
            <div className={styles.drawerBody}>
              <RecipePanel
                meal={selectedMeal}
                recipe={drawerRecipe.recipe}
                status={drawerRecipe.status}
                error={drawerRecipe.error}
                onGenerate={() => drawerRecipe.generate(selectedMeal.id)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
