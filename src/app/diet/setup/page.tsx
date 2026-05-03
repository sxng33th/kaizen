"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import styles from "./page.module.css";
import { calculateTDEE, calculateMacroTargets, type ActivityLevel, type Goal, type Sex } from "@/lib/modules/diet/nutrition";

const RESTRICTIONS = [
  "Vegetarian", "Vegan", "Gluten-Free", "Dairy-Free", "Keto", "Paleo",
  "Halal", "Kosher", "Nut-Free", "Low-FODMAP",
];

const GOALS = [
  { value: "lose_weight",   label: "Lose Weight",    icon: "📉", desc: "500 kcal deficit" },
  { value: "maintain",      label: "Maintain",        icon: "⚖️",  desc: "At TDEE" },
  { value: "build_muscle",  label: "Build Muscle",    icon: "💪", desc: "250 kcal surplus" },
  { value: "eat_healthier", label: "Eat Healthier",   icon: "🥦", desc: "Optimize macros" },
];

const ACTIVITY = [
  { value: "sedentary",   label: "Sedentary",    desc: "Desk job, no exercise" },
  { value: "light",       label: "Light",         desc: "1–3 days/week" },
  { value: "moderate",    label: "Moderate",      desc: "3–5 days/week" },
  { value: "active",      label: "Active",        desc: "6–7 days/week" },
  { value: "very_active", label: "Very Active",   desc: "Physical job + training" },
];

const REGIONS = [
  "International", "Indian", "South Indian", "Mediterranean", "Japanese",
  "Mexican", "American", "Italian", "Middle Eastern", "Thai", "Chinese",
  "Korean", "French", "Greek", "African",
];

const BUDGET_MODES = [
  { value: "budget",  label: "Budget",  icon: "💰", desc: "Affordable pantry staples, batch cooking, minimal waste" },
  { value: "medium",  label: "Medium",  icon: "⚖️",  desc: "Balanced quality & cost, fresh produce + lean proteins" },
  { value: "premium", label: "Premium", icon: "🌟", desc: "High-quality ingredients, specialty items, variety" },
];

export default function SetupPage() {
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [favInput, setFavInput] = useState("");
  const favInputRef = useRef<HTMLInputElement>(null);
  const isFirstLoad = useRef(true);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [form, setForm] = useState({
    name: "Sangeeth",
    age: 25,
    sex: "male" as Sex,
    weight: 70,
    height: 175,
    activityLevel: "moderate" as ActivityLevel,
    goal: "maintain" as Goal,
    restrictions: [] as string[],
    region: "International",
    budgetMode: "medium",
    favMeals: [] as string[],
  });

  const tdee = calculateTDEE(form.weight, form.height, form.age, form.sex, form.activityLevel);
  const targets = calculateMacroTargets(form.weight, tdee, form.goal);

  // ─── Auto-save ───────────────────────────────────────────────────────────────
  const save = useCallback(async (data: typeof form) => {
    setSaveStatus("saving");
    try {
      await fetch("/api/diet/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      setSaveStatus("saved");
      setTimeout(() => setSaveStatus("idle"), 2000);
    } catch {
      setSaveStatus("idle");
    }
  }, []);

  // Trigger auto-save whenever form changes (skip initial load)
  useEffect(() => {
    if (isFirstLoad.current) return;
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    debounceTimer.current = setTimeout(() => save(form), 800);
    return () => { if (debounceTimer.current) clearTimeout(debounceTimer.current); };
  }, [form, save]);

  // Load existing profile on mount — sets isFirstLoad = false after hydration
  useEffect(() => {
    fetch("/api/diet/profile").then(async (r) => {
      if (r.ok) {
        const data = await r.json();
        setForm({
          name: data.name,
          age: data.age,
          sex: data.sex,
          weight: data.weight,
          height: data.height,
          activityLevel: data.activityLevel,
          goal: data.goal,
          restrictions: data.restrictions ?? [],
          region: data.region ?? "International",
          budgetMode: data.budgetMode ?? "medium",
          favMeals: data.favMeals ?? [],
        });
      }
      // Mark hydration complete — future changes trigger auto-save
      requestAnimationFrame(() => { isFirstLoad.current = false; });
    });
  }, []);

  // Instant save for discrete selections (chips, cards)
  const setAndSave = (key: string, value: unknown) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (!isFirstLoad.current) {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        save(next);
      }
      return next;
    });
  };

  const toggleRestriction = (r: string) => {
    setForm((prev) => {
      const next = {
        ...prev,
        restrictions: prev.restrictions.includes(r)
          ? prev.restrictions.filter((x) => x !== r)
          : [...prev.restrictions, r],
      };
      if (!isFirstLoad.current) {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        save(next);
      }
      return next;
    });
  };

  const addFavMeal = () => {
    const val = favInput.trim();
    if (val && !form.favMeals.includes(val)) {
      setForm((prev) => {
        const next = { ...prev, favMeals: [...prev.favMeals, val] };
        if (!isFirstLoad.current) {
          if (debounceTimer.current) clearTimeout(debounceTimer.current);
          save(next);
        }
        return next;
      });
    }
    setFavInput("");
    favInputRef.current?.focus();
  };

  const removeFavMeal = (meal: string) => {
    setForm((prev) => {
      const next = { ...prev, favMeals: prev.favMeals.filter((m) => m !== meal) };
      if (!isFirstLoad.current) {
        if (debounceTimer.current) clearTimeout(debounceTimer.current);
        save(next);
      }
      return next;
    });
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-title-block">
          <h1>👤 Profile Setup</h1>
          <p className="page-subtitle">Changes save automatically</p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          {saveStatus === "saving" && (
            <span style={{ fontSize: 12, color: "var(--text-muted)", display: "flex", alignItems: "center", gap: 6 }}>
              <span className="spinner" style={{ width: 12, height: 12 }} />Saving…
            </span>
          )}
          {saveStatus === "saved" && (
            <span style={{ fontSize: 12, color: "var(--accent)", fontWeight: 600 }}>✓ Saved</span>
          )}
          <a href="/diet" className="btn btn-secondary btn-sm">← Back to Diet</a>
        </div>
      </div>

      <div className="page-content">
        <div className={styles.setupGrid}>
          {/* Left: Form */}
          <div className={styles.formCol}>
            {/* Basic Info */}
            <div className="card animate-fade-in-up">
              <div className="card-header">
                <span className="card-title">Basic Information</span>
              </div>
              <div className={styles.formSection}>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">Your Name</label>
                    <input id="profile-name" className="form-input" value={form.name}
                      onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="Name" />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Age</label>
                    <input id="profile-age" type="number" className="form-input" value={form.age}
                      onChange={(e) => setForm((p) => ({ ...p, age: parseInt(e.target.value) }))} min={14} max={100} />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label">Biological Sex</label>
                  <div className="chip-group">
                    {["male", "female"].map((s) => (
                      <button key={s} className={`chip${form.sex === s ? " selected" : ""}`}
                        onClick={() => setAndSave("sex", s)}>
                        {s === "male" ? "♂ Male" : "♀ Female"}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label">Weight (kg)</label>
                    <input id="profile-weight" type="number" className="form-input" value={form.weight}
                      onChange={(e) => setForm((p) => ({ ...p, weight: parseFloat(e.target.value) }))} min={30} max={300} step={0.5} />
                  </div>
                  <div className="form-group">
                    <label className="form-label">Height (cm)</label>
                    <input id="profile-height" type="number" className="form-input" value={form.height}
                      onChange={(e) => setForm((p) => ({ ...p, height: parseFloat(e.target.value) }))} min={100} max={250} />
                  </div>
                </div>
              </div>
            </div>

            {/* Activity */}
            <div className="card animate-fade-in-up" style={{ animationDelay: "0.05s" }}>
              <div className="card-header">
                <span className="card-title">Activity Level</span>
              </div>
              <div className={styles.activityGrid}>
                {ACTIVITY.map((a) => (
                  <button key={a.value}
                    className={`${styles.activityCard}${form.activityLevel === a.value ? ` ${styles.activityCardActive}` : ""}`}
                    onClick={() => setAndSave("activityLevel", a.value)}>
                    <div className={styles.activityLabel}>{a.label}</div>
                    <div className={styles.activityDesc}>{a.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Goal */}
            <div className="card animate-fade-in-up" style={{ animationDelay: "0.1s" }}>
              <div className="card-header">
                <span className="card-title">Goal</span>
              </div>
              <div className={styles.goalGrid}>
                {GOALS.map((g) => (
                  <button key={g.value}
                    className={`${styles.goalCard}${form.goal === g.value ? ` ${styles.goalCardActive}` : ""}`}
                    onClick={() => setAndSave("goal", g.value)}>
                    <div className={styles.goalIcon}>{g.icon}</div>
                    <div className={styles.goalLabel}>{g.label}</div>
                    <div className={styles.goalDesc}>{g.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Region */}
            <div className="card animate-fade-in-up" style={{ animationDelay: "0.12s" }}>
              <div className="card-header">
                <span className="card-title">🌍 Cuisine Region</span>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Influences recipe style and ingredients
                </span>
              </div>
              <div className="chip-group" style={{ flexWrap: "wrap" }}>
                {REGIONS.map((r) => (
                  <button key={r} className={`chip${form.region === r ? " selected" : ""}`}
                    onClick={() => setAndSave("region", r)}>
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Budget Mode */}
            <div className="card animate-fade-in-up" style={{ animationDelay: "0.14s" }}>
              <div className="card-header">
                <span className="card-title">💳 Diet Budget</span>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Affects ingredient selection and complexity
                </span>
              </div>
              <div className={styles.goalGrid}>
                {BUDGET_MODES.map((b) => (
                  <button key={b.value}
                    className={`${styles.goalCard}${form.budgetMode === b.value ? ` ${styles.goalCardActive}` : ""}`}
                    onClick={() => setAndSave("budgetMode", b.value)}>
                    <div className={styles.goalIcon}>{b.icon}</div>
                    <div className={styles.goalLabel}>{b.label}</div>
                    <div className={styles.goalDesc}>{b.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Restrictions */}
            <div className="card animate-fade-in-up" style={{ animationDelay: "0.15s" }}>
              <div className="card-header">
                <span className="card-title">Dietary Restrictions</span>
              </div>
              <div className="chip-group">
                {RESTRICTIONS.map((r) => (
                  <button key={r} className={`chip${form.restrictions.includes(r) ? " selected" : ""}`}
                    onClick={() => toggleRestriction(r)}>
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Favourite Meals */}
            <div className="card animate-fade-in-up" style={{ animationDelay: "0.17s" }}>
              <div className="card-header">
                <span className="card-title">❤️ Favourite Meals</span>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  AI will try to include these in your plan
                </span>
              </div>
              <div className="form-group" style={{ marginBottom: 12 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <input
                    ref={favInputRef}
                    className="form-input"
                    value={favInput}
                    onChange={(e) => setFavInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addFavMeal()}
                    placeholder="e.g. Dosa, Grilled Salmon… (press Enter)"
                    style={{ flex: 1 }}
                  />
                  <button className="btn btn-secondary btn-sm" onClick={addFavMeal}
                    disabled={!favInput.trim()}>+ Add</button>
                </div>
              </div>
              {form.favMeals.length > 0 && (
                <div className="chip-group" style={{ flexWrap: "wrap" }}>
                  {form.favMeals.map((meal) => (
                    <span key={meal} className="chip selected" style={{ cursor: "default", gap: 6 }}>
                      {meal}
                      <button
                        onClick={() => removeFavMeal(meal)}
                        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, color: "inherit", lineHeight: 1 }}
                      >×</button>
                    </span>
                  ))}
                </div>
              )}
              {form.favMeals.length === 0 && (
                <p style={{ fontSize: 12, color: "var(--text-muted)", margin: 0 }}>
                  No favourites yet. Add meals you love and they&apos;ll appear in your weekly plan.
                </p>
              )}
            </div>

          </div>

          {/* Right: Live preview */}
          <div className={styles.previewCol}>
            <div className={styles.previewSticky}>
              <div className="card">
                <div className="card-header">
                  <span className="card-title">📊 Live Calculation</span>
                </div>

                <div className={styles.tdeeDisplay}>
                  <div className={styles.tdeeLabel}>Daily Energy (TDEE)</div>
                  <div className={styles.tdeeValue}>{tdee.toLocaleString()}</div>
                  <div className={styles.tdeeUnit}>kcal / day</div>
                </div>

                <div className="divider" />

                <div className={styles.macroTargets}>
                  {[
                    { label: "Protein", value: targets.protein_g, color: "var(--macro-protein)" },
                    { label: "Carbohydrates", value: targets.carbs_g, color: "var(--macro-carbs)" },
                    { label: "Fat", value: targets.fat_g, color: "var(--macro-fat)" },
                    { label: "Fiber", value: targets.fiber_g, color: "var(--accent)" },
                  ].map(({ label, value, color }) => (
                    <div key={label} className={styles.macroTarget}>
                      <div className={styles.macroTargetDot} style={{ background: color }} />
                      <div className={styles.macroTargetInfo}>
                        <div className={styles.macroTargetLabel}>{label}</div>
                        <div className={styles.macroTargetValue}>{value}g</div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="divider" />

                {/* Region/Budget summary */}
                <div style={{ fontSize: 12, color: "var(--text-muted)", lineHeight: 1.8 }}>
                  <div>🌍 <strong style={{ color: "var(--text-secondary)" }}>{form.region}</strong> cuisine</div>
                  <div>
                    {form.budgetMode === "budget" ? "💰" : form.budgetMode === "premium" ? "🌟" : "⚖️"}{" "}
                    <strong style={{ color: "var(--text-secondary)" }}>
                      {form.budgetMode.charAt(0).toUpperCase() + form.budgetMode.slice(1)}
                    </strong> budget mode
                  </div>
                  {form.favMeals.length > 0 && (
                    <div>❤️ <strong style={{ color: "var(--text-secondary)" }}>{form.favMeals.length}</strong> favourite meal{form.favMeals.length !== 1 ? "s" : ""}</div>
                  )}
                </div>

                <div className="divider" />

                <div className={styles.formulaNote}>
                  <div style={{ fontWeight: 600, color: "var(--text-secondary)", marginBottom: 6 }}>
                    Mifflin-St Jeor Formula
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)", lineHeight: 1.7 }}>
                    BMR = {form.sex === "male" ? "(10 × W) + (6.25 × H) − (5 × A) + 5" : "(10 × W) + (6.25 × H) − (5 × A) − 161"}
                    <br />
                    TDEE = BMR × {form.activityLevel === "sedentary" ? "1.2" : form.activityLevel === "light" ? "1.375" : form.activityLevel === "moderate" ? "1.55" : form.activityLevel === "active" ? "1.725" : "1.9"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
