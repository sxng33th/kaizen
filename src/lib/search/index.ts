import { embed } from "@/lib/ai/client";
import { prisma } from "@/lib/db/client";
import fs from "fs/promises";
import path from "path";

const JOURNAL_BASE = path.resolve(process.cwd(), "data/journal");

/**
 * Convert a float32 array to a Buffer for SQLite BLOB storage.
 */
export function encodeEmbedding(values: number[]): Buffer {
  const buf = Buffer.allocUnsafe(values.length * 4);
  for (let i = 0; i < values.length; i++) {
    buf.writeFloatLE(values[i], i * 4);
  }
  return buf;
}

/**
 * Decode a Buffer back to a float32 array.
 */
export function decodeEmbedding(buf: Buffer): number[] {
  const values: number[] = [];
  for (let i = 0; i < buf.length; i += 4) {
    values.push(buf.readFloatLE(i));
  }
  return values;
}

/**
 * Cosine similarity between two vectors.
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Index a journal markdown file into the SearchIndex table.
 * Generates a Gemini embedding and stores it as a BLOB.
 */
export async function indexJournalFile(
  relativePath: string,
  docType: "meal-plan" | "recipe" | "insight" | "log",
  metadata: Record<string, unknown> = {}
): Promise<void> {
  const filePath = path.join(JOURNAL_BASE, relativePath);
  const content = await fs.readFile(filePath, "utf-8");

  // Extract frontmatter + content for embedding
  const textForEmbedding = content
    .replace(/^---[\s\S]*?---\n/, "") // strip frontmatter
    .replace(/#{1,6} /g, "")         // strip markdown headers
    .replace(/\[[ x]\] /g, "")       // strip checkboxes
    .replace(/\|[-:]+\|/g, "")       // strip table separators
    .trim();

  const embedding = await embed(textForEmbedding.slice(0, 8000)); // Gemini limit
  const embeddingBlob = encodeEmbedding(embedding);

  await prisma.searchIndex.upsert({
    where: { docPath: relativePath },
    create: {
      docPath: relativePath,
      content: textForEmbedding,
      embedding: embeddingBlob as never,
      docType,
      metadata: JSON.stringify(metadata),
    },
    update: {
      content: textForEmbedding,
      embedding: embeddingBlob as never,
      metadata: JSON.stringify(metadata),
      updatedAt: new Date(),
    },
  });
}

export interface SearchResult {
  docPath: string;
  docType: string;
  metadata: Record<string, unknown>;
  score: number;
  snippet: string;
}

/**
 * Hybrid search: vector similarity + keyword scoring with RRF fusion.
 */
export async function hybridSearch(
  query: string,
  options: {
    limit?: number;
    docType?: string;
  } = {}
): Promise<SearchResult[]> {
  const { limit = 8, docType } = options;

  // 1. Embed the query
  const queryEmbedding = await embed(query);

  // 2. Fetch all indexed documents (SQLite is local, this is fine for personal scale)
  const where = docType ? { docType } : {};
  const docs = await prisma.searchIndex.findMany({ where });

  if (docs.length === 0) return [];

  // 3. Compute vector similarity scores
  const vectorScores = docs.map((doc) => ({
    doc,
    vectorScore: cosineSimilarity(queryEmbedding, decodeEmbedding(doc.embedding as Buffer)),
  }));

  // 4. BM25-style keyword score (simple TF-based scoring)
  const queryTerms = query.toLowerCase().split(/\s+/).filter(Boolean);
  const keywordScores = docs.map((doc) => {
    const text = doc.content.toLowerCase();
    const termFreq = queryTerms.reduce((score, term) => {
      const matches = (text.match(new RegExp(term, "g")) ?? []).length;
      return score + Math.log(1 + matches);
    }, 0);
    return { doc, keywordScore: termFreq / Math.max(text.length / 1000, 1) };
  });

  // 5. RRF fusion
  const vectorRanked = [...vectorScores].sort((a, b) => b.vectorScore - a.vectorScore);
  const keywordRanked = [...keywordScores].sort((a, b) => b.keywordScore - a.keywordScore);

  const K = 60;
  const rrfScores = new Map<string, number>();

  vectorRanked.forEach((item, rank) => {
    const current = rrfScores.get(item.doc.docPath) ?? 0;
    rrfScores.set(item.doc.docPath, current + 1 / (K + rank + 1));
  });
  keywordRanked.forEach((item, rank) => {
    const current = rrfScores.get(item.doc.docPath) ?? 0;
    rrfScores.set(item.doc.docPath, current + 1 / (K + rank + 1));
  });

  // 6. Sort by RRF score and take top-N
  const docMap = new Map(docs.map((d) => [d.docPath, d]));
  const results = [...rrfScores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([docPath, score]) => {
      const doc = docMap.get(docPath)!;
      const snippet = doc.content.slice(0, 300).replace(/\n/g, " ").trim() + "…";
      return {
        docPath,
        docType: doc.docType,
        metadata: JSON.parse(doc.metadata),
        score,
        snippet,
      };
    });

  return results;
}
