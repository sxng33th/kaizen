import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { calculateTDEE, calculateMacroTargets, type ActivityLevel, type Goal, type Sex } from "@/lib/modules/diet/nutrition";

// GET /api/diet/profile
export async function GET() {
  const profile = await prisma.userProfile.findUnique({ where: { id: "local" } });
  if (!profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 404 });
  }
  return NextResponse.json({
    ...profile,
    restrictions: JSON.parse(profile.restrictions),
    favMeals: JSON.parse(profile.favMeals ?? "[]"),
    targetMacros: JSON.parse(profile.targetMacros),
  });
}

// POST /api/diet/profile — create or update profile
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, age, sex, weight, height, activityLevel, goal, restrictions, region, budgetMode, favMeals } = body;

    const tdee = calculateTDEE(weight, height, age, sex as Sex, activityLevel as ActivityLevel);
    const targetMacros = calculateMacroTargets(weight, tdee, goal as Goal);

    const profile = await prisma.userProfile.upsert({
      where: { id: "local" },
      create: {
        id: "local", name, age, sex, weight, height, activityLevel, goal,
        restrictions: JSON.stringify(restrictions ?? []),
        region: region ?? "International",
        budgetMode: budgetMode ?? "medium",
        favMeals: JSON.stringify(favMeals ?? []),
        tdee, targetMacros: JSON.stringify(targetMacros),
      },
      update: {
        name, age, sex, weight, height, activityLevel, goal,
        restrictions: JSON.stringify(restrictions ?? []),
        region: region ?? "International",
        budgetMode: budgetMode ?? "medium",
        favMeals: JSON.stringify(favMeals ?? []),
        tdee, targetMacros: JSON.stringify(targetMacros),
      },
    });

    return NextResponse.json({
      ...profile,
      restrictions: JSON.parse(profile.restrictions),
      favMeals: JSON.parse(profile.favMeals ?? "[]"),
      targetMacros: JSON.parse(profile.targetMacros),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}

// GET /api/diet/profile/tdee-preview?weight=70&height=175&age=25&sex=male&activityLevel=moderate&goal=maintain
export async function PUT(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const weight = parseFloat(q.get("weight") ?? "70");
  const height = parseFloat(q.get("height") ?? "175");
  const age = parseInt(q.get("age") ?? "25");
  const sex = (q.get("sex") ?? "male") as Sex;
  const activityLevel = (q.get("activityLevel") ?? "moderate") as ActivityLevel;
  const goal = (q.get("goal") ?? "maintain") as Goal;

  const tdee = calculateTDEE(weight, height, age, sex, activityLevel);
  const targets = calculateMacroTargets(weight, tdee, goal);

  return NextResponse.json({ tdee, targets });
}
