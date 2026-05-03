import path from "path";
import { PrismaClient } from "@prisma/client";
import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";

const dbPath = path.resolve(process.cwd(), "data/kaizen.db");
const dbUrl = `file:${dbPath}`;

declare global {
  // eslint-disable-next-line no-var
  var __prisma: PrismaClient | undefined;
}

function createPrismaClient(): PrismaClient {
  // PrismaBetterSqlite3 takes { url } config, not a Database instance
  const adapter = new PrismaBetterSqlite3({ url: dbUrl });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return new PrismaClient({ adapter } as any);
}

export const prisma: PrismaClient =
  globalThis.__prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalThis.__prisma = prisma;
}

// Re-export model types from generated client
export type { UserProfile, Recipe, MealPlan, MealEntry, FoodLog, SearchIndex } from "@prisma/client";
