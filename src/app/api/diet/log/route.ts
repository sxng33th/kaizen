import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";

// GET /api/diet/log?date=2026-05-03
export async function GET(req: NextRequest) {
  const dateStr = req.nextUrl.searchParams.get("date");
  const date = dateStr ? new Date(dateStr) : new Date();

  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);

  const logs = await prisma.foodLog.findMany({
    where: { date: { gte: start, lte: end } },
    include: { recipe: true },
    orderBy: { createdAt: "asc" },
  });

  return NextResponse.json(logs.map((log) => ({
    ...log,
    macros: log.macros ? JSON.parse(log.macros) : null,
    micros: log.micros ? JSON.parse(log.micros) : null,
  })));
}

// POST /api/diet/log — log a meal
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { date, mealType, recipeId, freeform, calories, macros, micros, mood, notes } = body;

    const log = await prisma.foodLog.create({
      data: {
        date: new Date(date ?? new Date()),
        mealType,
        recipeId: recipeId ?? undefined,
        freeform: freeform ?? undefined,
        calories: calories ?? undefined,
        macros: macros ? JSON.stringify(macros) : undefined,
        micros: micros ? JSON.stringify(micros) : undefined,
        mood: mood ?? undefined,
        notes: notes ?? undefined,
      },
    });

    return NextResponse.json(log);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

// DELETE /api/diet/log?id=xxx
export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });

  await prisma.foodLog.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
