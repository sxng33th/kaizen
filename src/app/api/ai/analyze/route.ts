import { NextRequest, NextResponse } from "next/server";
import { hybridSearch } from "@/lib/search/index";
import { prisma } from "@/lib/db/client";
import { generate } from "@/lib/ai/client";
import fs from "fs/promises";
import path from "path";
import { writeInsightJournal } from "@/lib/journal/writer";
import { indexJournalFile } from "@/lib/search/index";

const JOURNAL_BASE = path.resolve(process.cwd(), "data/journal");

// POST /api/ai/analyze — ask a question grounded in your journal data
export async function POST(req: NextRequest) {
  try {
    const { query } = await req.json();

    if (!query || typeof query !== "string") {
      return NextResponse.json({ error: "query is required" }, { status: 400 });
    }

    // 1. Search journal for relevant context
    const results = await hybridSearch(query, { limit: 6 });

    // 2. Load full content of top results
    const contextDocs: string[] = [];
    for (const result of results.slice(0, 5)) {
      try {
        const filePath = path.join(JOURNAL_BASE, result.docPath);
        const content = await fs.readFile(filePath, "utf-8");
        contextDocs.push(`[Document: ${result.docPath}]\n${content.slice(0, 2000)}`);
      } catch {
        contextDocs.push(`[Document: ${result.docPath}]\n${result.snippet}`);
      }
    }

    // 3. Load user profile
    const profile = await prisma.userProfile.findUnique({ where: { id: "local" } });

    // 4. Build grounded analysis prompt
    const systemPrompt = `You are a personal health and nutrition analyst with access to the user's diet data.
Analyze the provided documents and answer the user's question with specific, data-driven insights.
Be concise, actionable, and reference specific data from the documents.
If you don't have enough data to answer confidently, say so.`;

    const userPrompt = `User Question: ${query}

${profile ? `User Profile: ${profile.name}, ${profile.age}y, Goal: ${profile.goal}, Weight: ${profile.weight}kg` : ""}

Relevant Journal Documents:
${contextDocs.length > 0 ? contextDocs.join("\n\n---\n\n") : "No relevant documents found yet. The user may not have generated any plans."}

Provide a thoughtful analysis. Be specific and actionable.`;

    const analysis = await generate(userPrompt, {
      systemPrompt,
      temperature: 0.6,
    });

    // 5. Write insight to journal and index it
    const journalPath = await writeInsightJournal(
      `Analysis: ${query.slice(0, 50)}`,
      analysis,
      ["analysis", "query-driven"]
    );
    await indexJournalFile(journalPath, "insight", { query });

    return NextResponse.json({
      analysis,
      sources: results.map((r) => ({
        path: r.docPath,
        type: r.docType,
        score: r.score,
        snippet: r.snippet,
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 }
    );
  }
}
