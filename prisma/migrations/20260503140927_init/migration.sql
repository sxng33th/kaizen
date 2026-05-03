-- CreateTable
CREATE TABLE "UserProfile" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'local',
    "name" TEXT NOT NULL DEFAULT 'User',
    "age" INTEGER NOT NULL DEFAULT 25,
    "sex" TEXT NOT NULL DEFAULT 'male',
    "weight" REAL NOT NULL DEFAULT 70,
    "height" REAL NOT NULL DEFAULT 175,
    "activityLevel" TEXT NOT NULL DEFAULT 'moderate',
    "goal" TEXT NOT NULL DEFAULT 'maintain',
    "restrictions" TEXT NOT NULL DEFAULT '[]',
    "tdee" REAL NOT NULL DEFAULT 2000,
    "targetMacros" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Recipe" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "servings" INTEGER NOT NULL DEFAULT 1,
    "prepTime" INTEGER NOT NULL DEFAULT 0,
    "cookTime" INTEGER NOT NULL DEFAULT 0,
    "ingredients" TEXT NOT NULL DEFAULT '[]',
    "steps" TEXT NOT NULL DEFAULT '[]',
    "macros" TEXT NOT NULL DEFAULT '{}',
    "micros" TEXT NOT NULL DEFAULT '{}',
    "tags" TEXT NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL DEFAULT 'ai-generated',
    "journalPath" TEXT,
    "embedding" BLOB,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MealPlan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "weekLabel" TEXT NOT NULL,
    "weekStart" DATETIME NOT NULL,
    "groceryList" TEXT NOT NULL DEFAULT '[]',
    "weeklyMacros" TEXT NOT NULL DEFAULT '{}',
    "aiModel" TEXT,
    "promptVersion" TEXT,
    "journalPath" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "MealEntry" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "planId" TEXT NOT NULL,
    "recipeId" TEXT,
    "day" TEXT NOT NULL,
    "mealType" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "calories" REAL NOT NULL,
    "macros" TEXT NOT NULL DEFAULT '{}',
    CONSTRAINT "MealEntry_planId_fkey" FOREIGN KEY ("planId") REFERENCES "MealPlan" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "MealEntry_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "FoodLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" DATETIME NOT NULL,
    "mealType" TEXT NOT NULL,
    "recipeId" TEXT,
    "freeform" TEXT,
    "calories" REAL,
    "macros" TEXT,
    "micros" TEXT,
    "mood" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "FoodLog_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SearchIndex" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "docPath" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" BLOB NOT NULL,
    "docType" TEXT NOT NULL,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "MealPlan_weekLabel_key" ON "MealPlan"("weekLabel");

-- CreateIndex
CREATE UNIQUE INDEX "SearchIndex_docPath_key" ON "SearchIndex"("docPath");
