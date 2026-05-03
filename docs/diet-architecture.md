# Kaizen Diet Module — Architecture & Source of Truth

> **This document is the authoritative reference for the Kaizen AI diet planner.**
> Before making any changes to the AI pipeline, schemas, prompts, or database layer,
> read the relevant section here first. Most bugs recur because this contract was violated.

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [AI Provider Layer](#2-ai-provider-layer)
3. [Two-Step Generation Pipeline](#3-two-step-generation-pipeline)
4. [Schema Contracts](#4-schema-contracts)
5. [Known Model Failure Modes & Mitigations](#5-known-model-failure-modes--mitigations)
6. [Database Layer](#6-database-layer)
7. [API Layer](#7-api-layer)
8. [Profile Fields](#8-profile-fields)
9. [Frontend Data Contract](#9-frontend-data-contract)
10. [Environment Variables](#10-environment-variables)
11. [Change Guidelines](#11-change-guidelines)

---

## 1. System Overview

```
User ──► POST /api/diet/plan
           │
           ├─► Load UserProfile (SQLite)
           │
           ├─► generateMealPlan()        ← lib/modules/diet/planner.ts
           │     │
           │     └─ Step 1 ONLY: Structure prompt → AI → PLAN_STRUCTURE_SCHEMA
           │                (28 meals + grocery list + weekly_summary)
           │                NO recipes — they are generated on-demand (see below)
           │
           ├─► Validate with Zod schemas  ← lib/ai/schemas/diet.ts
           │     (with repair loop if needed ← lib/ai/engine.ts)
           │
           ├─► Save to SQLite (Prisma)    ← prisma/schema.prisma
           │     MealPlan + MealEntry[] (recipeId = null for all new entries)
           │
           └─► Write markdown journal (async, non-blocking)
                 + index to SearchIndex

User opens a meal card (daily/weekly view)
           │
           └─► POST /api/diet/recipe { mealEntryId }
                 │
                 ├─ If recipeId already set → return cached Recipe from DB
                 │
                 └─ Generate one detailed recipe (AI call)
                       Uses: meal name, macros, region, restrictions,
                             + weekly grocery_list as ingredient context
                       Saves Recipe, links MealEntry.recipeId
                       Writes recipe journal (async)
```

---

## 2. AI Provider Layer

**File:** `src/lib/ai/client.ts`

### Priority Order

1. **Gemini** (`gemini-2.0-flash`) — primary, used if `GEMINI_API_KEY` is set
2. **OpenRouter fallback chain** — triggered on any 429/quota error from Gemini

### Fallback Chain

Controlled by `OPENROUTER_FALLBACK_MODELS` env var (comma-separated).
Default chain (as of 2026-05-03):
```
openai/gpt-oss-20b:free
openai/gpt-oss-120b:free
qwen/qwen3-next-80b-a3b-instruct:free
minimax/minimax-m2.5:free
poolside/laguna-m.1:free
meta-llama/llama-3.3-70b-instruct:free
```

For paid/reliable: set `OPENROUTER_FALLBACK_MODELS=google/gemini-2.0-flash-001`

### Key Limits
- `max_tokens` default: **4096** (recipes, repair calls)
- `max_tokens` Step 1: **8192** (28-meal structure is ~11-12k chars ≈ 3000 tokens)
- Timeout: **60 seconds** per OpenRouter request (AbortController)
- Embeddings: **Gemini only** — OpenRouter does not support embeddings

### Non-quota errors
Non-quota Gemini errors (e.g. invalid model, content policy) are **NOT** retried via OpenRouter — they are thrown immediately.

---

## 3. Generation Pipeline

**File:** `src/lib/modules/diet/planner.ts`  
**Recipe file:** `src/app/api/diet/recipe/route.ts`

### Step 1 — Structure (one call, at plan-generation time)

Generates the full week skeleton: 28 meals with names/macros + grocery list + weekly summary.  
**No recipes are generated at this stage.**

**Input vars:** `week`, `name`, `age`, `sex`, `weight`, `height`, `goal`, `region`, `budgetMode`, `budgetHint`, `restrictions`, `favMeals`, `calories`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`

**Validated by:** `PLAN_STRUCTURE_SCHEMA` (inline Zod in planner.ts — **not** `MealPlanAISchema`)

**Key schema behaviour:**
- `meals[*].macros.calories` is **optional** — if the model omits it (common in repair), a `.transform()` fills it from the top-level `meal.calories`
- `meals[*].macros.*` fields default to `0` — partial outputs still pass
- `weekly_summary.*` fields default to `0`
- `grocery_list` items accept either objects or bare strings (string → coerced to object)

**max_tokens: 8192** — 28 meals + grocery list ≈ 11-12k chars ≈ 3000 tokens. The 4096 default causes truncation. See §5.2.

### Step 2 — Recipes (on-demand, per meal, separate API call)

**Triggered by:** User opening a meal card in the daily or weekly view.  
**Endpoint:** `POST /api/diet/recipe { mealEntryId }`

**Why separate from plan generation:**
- Generating all 28 recipes upfront was slow (~2-3 min) and often caused truncation errors
- On-demand means each recipe gets a focused, high-context, detailed prompt
- Users only need recipes for meals they're actually going to cook

**Context passed to the recipe prompt:**
- `mealName`, `region`, macro targets (`calories`, `protein`, `carbs`, `fat`)
- `restrictions` from `UserProfile`
- `availableIngredients` — the full weekly `grocery_list` as a comma-separated hint string (so recipes prefer ingredients already on the shopping list)

**Caching:** Once generated, the `Recipe` row is saved and `MealEntry.recipeId` is linked. Subsequent opens return the cached recipe instantly without another AI call.

**max_tokens: 2048** — One recipe is well within this budget.

> ⚠️ **Prisma relation name:** In `MealEntry`, the relation to `MealPlan` is named `plan` (not `mealPlan`). Use `include: { plan: { select: { groceryList: true } } }`. Using `mealPlan` causes a TypeScript error.

---


## 4. Schema Contracts

**File:** `src/lib/ai/schemas/diet.ts`

This file is the **canonical type source**. All Zod schemas export TypeScript types.

### Schema Hierarchy

```
MealPlanAISchema             ← Full AI output (Step 1 + 2 merged result)
  ├── MealEntrySchema[]      ← One per meal (28 total)
  │     ├── day: DayEnum     ← "Mon"|"Tue"|...|"Sun"
  │     ├── mealType: Enum   ← "breakfast"|"lunch"|"dinner"|"snack"
  │     ├── MacrosSchema     ← calories/protein/carbs/fat/fiber (all default 0)
  │     └── RecipeSchema     ← see below
  ├── GroceryItemSchema[]    ← ingredient/amount/unit/category/checked/estimatedPrice?
  └── WeeklySummarySchema    ← total_calories/avg_daily_calories/etc. (all default 0)

RecipeSchema
  ├── ingredients: IngredientSchema[]  ← name/amount/unit (min 1)
  ├── steps: string[]                  ← min 1
  ├── macros: MacrosSchema
  ├── micros: MicrosSchema             ← Record<string, number>, default {}
  └── tags: string[]                   ← default []
```

### Day Normalization

`MealEntrySchema.day` accepts long-form names and normalizes them:
```
"Monday" → "Mon"   "monday" → "Mon"   "mon" → "Mon"
```
Handled by `normalizeDay()` via `DAY_MAP`.

### Meal Type Normalization

```
"morning" → "breakfast"   "supper" → "dinner"   "evening" → "dinner"
```
Handled by `normalizeMealType()` via `MEAL_MAP`.

### GroceryItem Categories

Valid values (enforced by Zod enum):
```
produce | protein | dairy | grains | pantry | frozen | other
```
Invalid categories are coerced to `"other"` via `.transform()`.

### PLAN_STRUCTURE_SCHEMA vs MealPlanAISchema

> ⚠️ **Critical distinction:**
>
> - `PLAN_STRUCTURE_SCHEMA` (inline in `planner.ts`) validates **Step 1 output only** — no recipes, no normalizers
> - `MealPlanAISchema` (in `schemas/diet.ts`) validates the **final merged plan** — with recipes and normalizers
>
> Do **not** swap these schemas. The planner does NOT run the final output through `MealPlanAISchema`.

---

## 5. Known Model Failure Modes & Mitigations

These are recurring bugs that have been explicitly fixed. Do not regress them.

### 5.1 — Repair strips `macros.calories`

**Symptom:** `Invalid input: expected number, received undefined` at `meals[*].macros.calories`

**Cause:** The repair model sees `calories` at both the meal level and inside `macros` and "de-duplicates" by removing `macros.calories`.

**Mitigation:** `macros.calories` is **optional** in `PLAN_STRUCTURE_SCHEMA`. A `.transform()` fills it:
```ts
macros: { ...meal.macros, calories: meal.macros.calories ?? meal.calories }
```
The repair prompt now also explicitly states: `"macros" object MUST include the "calories" field (do not remove it)`.

**Do not make `macros.calories` required again.**

### 5.2 — Step 1 truncation (`Unterminated string in JSON`)

**Symptom:** `Repair error: Unterminated string in JSON at position ~11000`. The raw output looks valid in the first 500 chars but the full response was cut off mid-string.

**Cause:** The 28-meal structure + grocery list is ~11-12k characters of JSON (~3000 output tokens). The old default `max_tokens: 4096` was too close to the limit, causing Gemini to cut the response mid-string.

**Cascade effect:** Repair gets the first 3000 chars of the truncated JSON and also hits its token limit → second "Unterminated string" → full failure.

**Mitigation:** Step 1 (`runPrompt` in planner.ts) explicitly passes `{ max_tokens: 8192 }`. The repair call also inherits this budget via `options.max_tokens ?? 8192`.

**Do not revert this.** Any prompt that returns >4096 tokens of JSON must pass explicit `max_tokens`.

### 5.3 — Recipe validation fails → empty ingredients

**Symptom:** Recipes in DB have `ingredients: []` and `steps: ["Recipe generation failed."]`

**Cause:** `RECIPE_TEMPLATE` prompt had no concrete JSON example, so the model output arbitrary structure.

**Mitigation:** `RECIPE_TEMPLATE.system` contains a full JSON example (`RECIPE_EXAMPLE`). Keep this example in the prompt. Do not remove it.

### 5.4 — Grocery list is empty

**Symptom:** Grocery page shows nothing. DB `groceryList` column stores `[]`.

**Cause:** Step 1 prompt wasn't asking for grocery items as objects. Model returned strings or nothing.

**Mitigation:** `STRUCTURE_EXAMPLE` in `planner.ts` explicitly shows grocery items as objects with `estimatedPrice`. `STRUCTURE_TEMPLATE.system` rules include `estimatedPrice` requirement. The schema union accepts strings as fallback (coerces to object).

### 5.5 — Frontend crash on JSON fields

**Symptom:** Clicking a meal crashes the page with `JSON.parse` errors.

**Cause:** SQLite stores macros/ingredients/steps/etc. as JSON strings. These were being sent raw to the frontend.

**Mitigation:** `GET /api/diet/plan` calls `safeParseJson()` on all JSON columns before returning. **Never** return raw SQLite string fields to the frontend.

### 5.6 — Repair cannot fix token-truncated payloads

**Cause:** The repair prompt in `engine.ts` only sends the first **3000 chars** of the failed output to the repair model.

**Effect:** If the original failure was caused by token truncation (not schema mismatch), the repair model gets an incomplete picture and produces an equally truncated — or completely different — JSON. Repair **cannot compensate** for truncation.

**Rule:** Always increase `max_tokens` on the original call rather than relying on repair to fix truncation. Repair is only reliable for schema-structure problems (wrong field names, wrong enum values).

### 5.7 — Token budget reference

| Call | `max_tokens` | Reason |
|------|-------------|--------|
| Step 1 (structure) | **8192** | 28 meals + grocery list ≈ 3000 output tokens; 4096 is too tight |
| Step 2 (recipe, on-demand) | 2048 | One recipe at a time, well within budget |
| Repair | `options.max_tokens ?? 8192` | Inherits from original call |

### 5.8 — `Unknown argument` Prisma error after schema change

**Symptom:** `Invalid prisma.mealPlan.create() invocation — Unknown argument 'estimatedCost'`  
(or any field that was recently added to `schema.prisma`)

**Cause:** Prisma has two separate artefacts:
1. `prisma/schema.prisma` — the source of truth for the schema
2. `node_modules/.prisma/client/` — the **compiled TypeScript client** generated from the schema

When you add a field to `schema.prisma` and run `npx prisma db push`, the SQLite table is updated correctly. But if you **forget to run `npx prisma generate`**, the compiled client still has the old type definitions. The dev server starts with the stale client and throws `Unknown argument` at runtime even though the column exists in the DB.

**`db push` does not auto-regenerate the client — they are separate commands.**

**Mitigation:** After any schema change, always run both:
```bash
npx prisma db push && npx prisma generate
```
Then restart the dev server so Turbopack picks up the new client.

**Verification:** If you suspect a stale client, check:
```bash
grep "fieldName" node_modules/.prisma/client/index.d.ts
```
If the field is missing from this file, the client is stale — run `prisma generate`.

---

## 6. Database Layer

**File:** `prisma/schema.prisma`
**Database:** SQLite at `data/kaizen.db`

### JSON Storage Convention

SQLite does not have a native JSON column type. All structured data is stored as `String` and serialized/deserialized in code:

| Model | Field | Stored as | Parsed to |
|-------|-------|-----------|-----------|
| `UserProfile` | `restrictions` | JSON string | `string[]` |
| `UserProfile` | `favMeals` | JSON string | `string[]` |
| `UserProfile` | `targetMacros` | JSON string | `TargetMacros` |
| `MealPlan` | `groceryList` | JSON string | `GroceryItem[]` |
| `MealPlan` | `weeklyMacros` | JSON string | `WeeklySummary` |
| `MealEntry` | `macros` | JSON string | `Macros` |
| `Recipe` | `ingredients` | JSON string | `Ingredient[]` |
| `Recipe` | `steps` | JSON string | `string[]` |
| `Recipe` | `macros` | JSON string | `Macros` |
| `Recipe` | `micros` | JSON string | `Record<string, number>` |
| `Recipe` | `tags` | JSON string | `string[]` |

> ⚠️ **Rule:** Always `JSON.stringify()` before writing. Always `JSON.parse()` (or `safeParseJson()`) after reading. The API layer (`/api/diet/plan`) is responsible for parsing — not the frontend.

### UserProfile Fields

| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `id` | String | `"local"` | Always `"local"` (single-user) |
| `name` | String | `"User"` | |
| `age` | Int | 25 | |
| `sex` | String | `"male"` | `"male"` or `"female"` |
| `weight` | Float | 70 | kg |
| `height` | Float | 175 | cm |
| `activityLevel` | String | `"moderate"` | sedentary/light/moderate/active/very_active |
| `goal` | String | `"maintain"` | lose_weight/maintain/build_muscle/eat_healthier |
| `restrictions` | String | `"[]"` | JSON array |
| `region` | String | `"International"` | Cuisine region, injected into AI prompt |
| `budgetMode` | String | `"medium"` | budget/medium/premium |
| `favMeals` | String | `"[]"` | JSON array, AI tries to include these |
| `tdee` | Float | 2000 | Auto-calculated via Mifflin-St Jeor |
| `targetMacros` | String | `"{}"` | JSON: {calories, protein_g, carbs_g, fat_g, fiber_g} |

### MealPlan Fields

| Field | Notes |
|-------|-------|
| `weekLabel` | ISO week: `"2026-W19"`, unique constraint |
| `groceryList` | JSON array of `GroceryItem` with optional `estimatedPrice` |
| `weeklyMacros` | JSON `WeeklySummary` object |
| `estimatedCost` | Nullable float — sum of all `estimatedPrice` values in groceryList |
| `budgetMode` | Copied from profile at generation time |

---

## 7. API Layer

### `POST /api/diet/plan`

```json
{ "week": "2026-W19", "force": false }
```

- `week` defaults to current ISO week
- Returns `409` if plan exists and `force` is not `true`
- Returns `400` if no `UserProfile` exists
- On success: returns `{ success: true, weekLabel, planId }`
- Journal writing is async and non-blocking

### `GET /api/diet/plan?week=2026-W19`

Returns the full plan with all JSON fields pre-parsed (not raw strings).
Includes: `meals[]` (with `recipe` if generated, else `null`), `groceryList[]`, `weeklyMacros`, `estimatedCost`, `budgetMode`.

### `POST /api/diet/recipe`

```json
{ "mealEntryId": "clx..." }
```

- Checks if `MealEntry.recipeId` is already set → returns cached recipe immediately (`cached: true`)
- Otherwise generates a detailed single recipe via AI and saves it to the DB
- Links `MealEntry.recipeId` to the new `Recipe` row
- Recipe prompt includes the weekly grocery list as ingredient context
- Returns `{ recipe, recipeId }` on success

### `GET /api/diet/recipe?mealEntryId=xxx`

Returns the existing recipe for a meal entry if already generated, or `{ recipe: null }` if not.

### `POST /api/diet/profile`

Accepts all `UserProfile` fields including `region`, `budgetMode`, `favMeals`.
Recalculates `tdee` and `targetMacros` on every save.

### `GET /api/diet/profile`

Returns profile with `restrictions`, `favMeals`, and `targetMacros` pre-parsed from JSON.

---

## 8. Profile Fields

All profile fields flow into the AI planner prompt via `generateMealPlan()`:

| Field | How it affects generation |
|-------|--------------------------|
| `region` | Sets cuisine style (e.g. "Indian" → dal, roti, sabzi) |
| `budgetMode` | Injects ingredient quality hint: `"budget"` → lentils/eggs, `"premium"` → specialty cuts |
| `favMeals` | Comma-separated list AI "tries to include when possible" |
| `restrictions` | Dietary constraints (vegan, gluten-free, etc.) |
| `goal` | Drives macro targets via `calculateMacroTargets()` |
| `weight`, `tdee` | Calorie base for macro calculations |

---

## 9. Frontend Data Contract

The frontend (`/diet/page.tsx`, `/diet/grocery/page.tsx`) expects **parsed objects**, never raw JSON strings.

### MealEntry shape (after API parsing)

```typescript
interface MealEntry {
  id: string;
  day: "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";
  mealType: "breakfast" | "lunch" | "dinner" | "snack";
  name: string;
  calories: number;
  macros: { calories: number; protein: number; carbs: number; fat: number; fiber: number };
  recipe: {
    name: string;
    description?: string;
    servings: number;
    prepTime: number;
    cookTime: number;
    ingredients: Array<{ name: string; amount: string; unit: string }>;
    steps: string[];
    macros: Macros;
    tags: string[];
  } | null;
}
```

### GroceryItem shape

```typescript
interface GroceryItem {
  ingredient: string;
  amount: string;
  unit: string;
  category: "produce" | "protein" | "dairy" | "grains" | "pantry" | "frozen" | "other";
  checked: boolean;
  estimatedPrice?: number;  // USD, may be absent for older plans
}
```

---

## 10. Environment Variables

| Variable | Required | Purpose |
|----------|----------|---------|
| `GEMINI_API_KEY` | Yes (if no OpenRouter) | Primary AI provider |
| `OPENROUTER_API_KEY` | Yes (if Gemini quota hits) | Fallback chain |
| `OPENROUTER_FALLBACK_MODELS` | No | Override fallback model list (comma-separated) |

**Recommended `.env.local` for production:**
```env
GEMINI_API_KEY=your-key
OPENROUTER_API_KEY=your-key
OPENROUTER_FALLBACK_MODELS=google/gemini-2.0-flash-001
```

---

## 11. Change Guidelines

Follow these rules before modifying anything in this pipeline:

### Adding a new column to a Prisma model

> ⚠️ **Always run BOTH commands — not just one:**
> ```bash
> npx prisma db push && npx prisma generate
> ```
> - `db push` — updates the SQLite database schema
> - `generate` — regenerates `node_modules/.prisma/client/` with new TypeScript types
>
> **Skipping `prisma generate`** causes `Unknown argument 'fieldName'` errors at runtime even though the column exists in the DB. Then restart the dev server.

### Adding a new profile field

1. Add column to `prisma/schema.prisma` with a safe default
2. Run `npx prisma db push && npx prisma generate`, then restart the dev server
3. Add field to `POST /api/diet/profile` body destructuring and upsert
4. Add field to `GET /api/diet/profile` response (parse JSON if needed)
5. Add field to setup page form state and UI
6. If it affects generation: add to `generateMealPlan()` vars and inject into prompt template

### Changing a Zod schema

1. Check which schemas use the type: `PLAN_STRUCTURE_SCHEMA` or `MealPlanAISchema`/`RecipeSchema`
2. If adding a required field, also add it to the prompt example (system prompt) so the model knows to output it
3. If removing a field, check the DB save code in `route.ts` — it likely reads that field
4. Add `.optional()` + `.default()` rather than hard-required for any new AI-output field — models are inconsistent

### Modifying the repair loop (`engine.ts`)

- The repair prompt only receives the first 3000 chars of failed output — it **cannot repair token-truncated payloads** (see §5.6)
- If the error is `Unterminated string in JSON`, the fix is always **higher `max_tokens`** on the original call, not repair improvements
- The repair model runs at `temperature: 0.1` and inherits `max_tokens` from the original call
- Repair prompt explicitly states: `"macros" object MUST include the "calories" field` — do not remove this line
- Repair prompt must list all field-name constraints explicitly (day values, mealType values, grocery object shape)

### Token budgets — do not reduce these

| Call | Setting | File | Why |
|------|---------|------|-----|
| Step 1 | `max_tokens: 8192` | `planner.ts` | 28-meal JSON is ~3000 tokens |
| Repair | `options.max_tokens ?? 8192` | `engine.ts` | Must match original to avoid cascade truncation |

### Modifying AI prompts (`planner.ts`)

- The system prompt **must** include a concrete JSON example — abstract descriptions alone are insufficient
- Any new field added to `STRUCTURE_EXAMPLE` or `RECIPE_EXAMPLE` must also be added to the Zod schema
- Budget mode hint (`budgetHint`) translates the enum to a natural-language description for the model
- The structure prompt targets `PLAN_STRUCTURE_SCHEMA`, not `MealPlanAISchema`

### Testing generation

```bash
# Trigger a new plan generation (delete existing first or use force)
curl -X POST http://localhost:3000/api/diet/plan \
  -H "Content-Type: application/json" \
  -d '{"week":"2026-W19","force":true}'

# Check what's actually in the DB
node -e "
const db = require('better-sqlite3')('./data/kaizen.db');
const plan = db.prepare('SELECT groceryList, weeklyMacros, estimatedCost FROM MealPlan ORDER BY createdAt DESC LIMIT 1').get();
console.log(JSON.stringify(plan, null, 2));
"
```
