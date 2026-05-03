/**
 * TDEE & Macro Target Calculator
 * Uses Mifflin-St Jeor equation for BMR, then multiplies by activity factor.
 */

export type Sex = "male" | "female";
export type ActivityLevel =
  | "sedentary"    // little or no exercise
  | "light"        // 1-3 days/week
  | "moderate"     // 3-5 days/week
  | "active"       // 6-7 days/week
  | "very_active"; // physical job + training

export type Goal =
  | "lose_weight"    // -500 kcal deficit
  | "maintain"       // at TDEE
  | "build_muscle"   // +250 kcal surplus
  | "eat_healthier"; // at TDEE, optimize macros

const ACTIVITY_MULTIPLIERS: Record<ActivityLevel, number> = {
  sedentary:   1.2,
  light:       1.375,
  moderate:    1.55,
  active:      1.725,
  very_active: 1.9,
};

/**
 * Mifflin-St Jeor BMR formula.
 * @param weight - kg
 * @param height - cm
 * @param age - years
 * @param sex - male | female
 */
export function calculateBMR(
  weight: number,
  height: number,
  age: number,
  sex: Sex
): number {
  const base = 10 * weight + 6.25 * height - 5 * age;
  return sex === "male" ? base + 5 : base - 161;
}

/**
 * Calculate TDEE (Total Daily Energy Expenditure).
 */
export function calculateTDEE(
  weight: number,
  height: number,
  age: number,
  sex: Sex,
  activityLevel: ActivityLevel
): number {
  const bmr = calculateBMR(weight, height, age, sex);
  return Math.round(bmr * ACTIVITY_MULTIPLIERS[activityLevel]);
}

export interface MacroTargets {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  fiber_g: number;
}

/**
 * Calculate weekly macro targets based on goal.
 *
 * Protein: 2.0g per kg body weight (muscle building) / 1.6g (others)
 * Fat: 25-30% of calories
 * Carbs: remainder
 * Fiber: 14g per 1000 kcal
 */
export function calculateMacroTargets(
  weight: number,
  tdee: number,
  goal: Goal
): MacroTargets {
  let targetCalories = tdee;

  if (goal === "lose_weight") targetCalories = tdee - 500;
  if (goal === "build_muscle") targetCalories = tdee + 250;

  const proteinMultiplier = goal === "build_muscle" ? 2.2 : 1.8;
  const protein_g = Math.round(weight * proteinMultiplier);
  const fat_g = Math.round((targetCalories * 0.27) / 9);
  const proteinCals = protein_g * 4;
  const fatCals = fat_g * 9;
  const carbCals = targetCalories - proteinCals - fatCals;
  const carbs_g = Math.round(Math.max(carbCals, 0) / 4);
  const fiber_g = Math.round((targetCalories / 1000) * 14);

  return {
    calories: targetCalories,
    protein_g,
    carbs_g,
    fat_g,
    fiber_g,
  };
}

export function getActivityLabel(level: ActivityLevel): string {
  const labels: Record<ActivityLevel, string> = {
    sedentary: "Sedentary (desk job, no exercise)",
    light: "Light (1–3 days/week)",
    moderate: "Moderate (3–5 days/week)",
    active: "Active (6–7 days/week)",
    very_active: "Very Active (physical job + training)",
  };
  return labels[level];
}

export function getGoalLabel(goal: Goal): string {
  const labels: Record<Goal, string> = {
    lose_weight: "Lose Weight",
    maintain: "Maintain Weight",
    build_muscle: "Build Muscle",
    eat_healthier: "Eat Healthier",
  };
  return labels[goal];
}
