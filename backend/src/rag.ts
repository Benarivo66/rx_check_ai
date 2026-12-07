import * as fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';

const openai = new OpenAI();

interface DocChunk {
  id: string;
  source: string;
  text: string;
  embedding: number[];
}

function chunkText(text: string, chunkSize = 500, overlap = 100): string[] {
  if (chunkSize <= 0) throw new Error('chunkSize must be greater than zero');
  if (overlap < 0 || overlap >= chunkSize) {
    throw new Error('overlap must be non-negative and smaller than chunkSize');
  }

  const cleaned = text.replace(/\s+/g, ' ').trim();
  const chunks: string[] = [];
  for (let i = 0; i < cleaned.length; i += chunkSize - overlap) {
    const slice = cleaned.slice(i, i + chunkSize);
    if (slice.trim()) chunks.push(slice);
    if (i + chunkSize >= cleaned.length) break;
  }
  return chunks;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const aValue = a[i] ?? 0;
    const bValue = b[i] ?? 0;
    dot += aValue * bValue;
    normA += aValue * aValue;
    normB += bValue * bValue;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB) || 1);
}

export async function indexDocuments(docsDir: string): Promise<DocChunk[]> {
  const files = fs
    .readdirSync(docsDir)
    .filter((f: string) => f.endsWith('.txt') || f.endsWith('.md'));

  const chunksToEmbed: Array<{ id: string; source: string; text: string }> = [];

  for (const file of files) {
    const content = fs.readFileSync(path.join(docsDir, file), 'utf8');
    const parts = chunkText(content);
    parts.forEach((text, idx) => {
      chunksToEmbed.push({
        id: `${file}#${idx}`,
        source: file,
        text,
      });
    });
  }

  if (chunksToEmbed.length === 0) return [];

  const embRes = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: chunksToEmbed.map((c) => c.text),
  });

  return chunksToEmbed.map((c, idx) => {
    const embedding = embRes.data[idx]?.embedding;
    if (!embedding) throw new Error(`Missing embedding for ${c.id}`);
    return { ...c, embedding };
  });
}

export async function answerFromDocuments(
  index: DocChunk[],
  question: string,
  ageGroup?: string
) {
  const queryText = ageGroup ? `${question} (Age group: ${ageGroup})` : question;

  const qEmb = await openai.embeddings.create({
    model: 'text-embedding-3-small',
    input: queryText,
  });

  const queryEmbedding = qEmb.data[0]?.embedding;
  if (!queryEmbedding) throw new Error('OpenAI did not return a query embedding');

  const ranked = index
    .map((chunk) => ({
      chunk,
      score: cosineSimilarity(queryEmbedding, chunk.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4);

  const contextBlock = ranked
    .map(
      (item, i) =>
        `[Source ${i + 1}: ${item.chunk.source}]\n${item.chunk.text}`
    )
    .join('\n\n---\n\n');

  const completion = await openai.chat.completions.create({
    model: 'gpt-4o-mini',
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'Answer ONLY using the provided reference document excerpts. Cite the source filename in brackets when stating facts. If the excerpts do not contain enough information to answer accurately, say so clearly and advise consulting a qualified pharmacist or healthcare professional.',
      },
      {
        role: 'user',
        content: `Reference Excerpts:\n${contextBlock}\n\nUser Request:\n${queryText}`,
      },
    ],
  });

  return {
    answer: completion.choices[0]?.message?.content ?? '',
    sources: ranked.map((r) => ({
      source: r.chunk.source,
      score: Number(r.score.toFixed(3)),
    })),
  };
}