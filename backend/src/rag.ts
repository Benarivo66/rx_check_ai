import fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';
import { PDFParse } from 'pdf-parse';

const apiKey = process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY;
if (!apiKey) {
  throw new Error('Missing GEMINI_API_KEY (or OPENAI_API_KEY) in environment.');
}

const openai = new OpenAI({
  apiKey,
  baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
});

const EMBEDDING_MODEL = 'gemini-embedding-001';
const CHAT_MODEL = 'gemini-3-flash';

export interface DocChunk {
  id: string;
  source: string;
  condition: string;
  text: string;
  embedding: number[];
}

export interface Citation {
  id: string;
  source: string;
  condition: string;
  score: number;
  excerpt: string;
}

export interface ClinicalAnswer {
  answer: string;
  expandedQuery: string;
  citations: Citation[];
}

/**
 * Extracts pages 28–143 (Chapters 1–5) from the Nigeria Standard Treatment Guidelines PDF.
 */
export async function extractPdfChapters(
  pdfPath: string,
  startPage = 28,
  endPage = 143
): Promise<string> {
  const buffer = fs.readFileSync(pdfPath);
  const parser = new PDFParse({ data: buffer });

  try {
    const pages: number[] = [];
    for (let p = startPage; p <= endPage; p++) {
      pages.push(p);
    }
    const result = await parser.getText({ partial: pages });
    return cleanExtractedText(result.text);
  } finally {
    await parser.destroy();
  }
}

function cleanExtractedText(raw: string): string {
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/Standard Treatment Guidelines\s*\d*/gi, '')
    .replace(/^\s*\d+\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Splits guideline text into condition-scoped chunks using a look-ahead heuristic
 * where a Condition Heading immediately precedes an "Introduction" anchor.
 */
export function chunkClinicalGuidelines(
  source: string,
  rawText: string,
  maxChars = 1800,
  overlapChars = 200
): Array<{ id: string; source: string; condition: string; text: string }> {
  const lines = rawText.split('\n').map((l) => l.trim());
  const sections: Array<{ condition: string; body: string }> = [];

  let currentCondition = 'General Guidelines';
  let buffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line) continue;

    // Look ahead for the next non-empty line
    let nextLine = '';
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j];
      if (candidate) {
        nextLine = candidate;
        break;
      }
    }

    const isHeadingCandidate =
      line.length >= 3 &&
      line.length <= 90 &&
      !/[.:;]$/.test(line) &&
      !/^(introduction|clinical features|investigations|treatment|non-drug|drug treatment|differential diagnosis|complications|prevention)/i.test(
        line
      );

    const nextIsIntroduction = /^introduction\b/i.test(nextLine);

    if (isHeadingCandidate && nextIsIntroduction) {
      if (buffer.length > 0) {
        sections.push({
          condition: currentCondition,
          body: buffer.join('\n').trim(),
        });
        buffer = [];
      }
      currentCondition = line;
      continue;
    }

    buffer.push(line);
  }

  if (buffer.length > 0) {
    sections.push({
      condition: currentCondition,
      body: buffer.join('\n').trim(),
    });
  }

  const chunks: Array<{ id: string; source: string; condition: string; text: string }> = [];
  let counter = 0;

  for (const section of sections) {
    const fullText = `Condition: ${section.condition}\n${section.body}`;
    if (fullText.length <= maxChars) {
      chunks.push({
        id: `${source}#${counter++}`,
        source,
        condition: section.condition,
        text: fullText,
      });
      continue;
    }

    let start = 0;
    while (start < fullText.length) {
      const slice = fullText.slice(start, start + maxChars);
      chunks.push({
        id: `${source}#${counter++}`,
        source,
        condition: section.condition,
        text: slice,
      });
      if (start + maxChars >= fullText.length) break;
      start += maxChars - overlapChars;
    }
  }

  return chunks;
}

async function embedInBatches(texts: string[], batchSize = 32): Promise<number[][]> {
  const allEmbeddings: number[][] = [];

  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const response = await openai.embeddings.create({
      model: EMBEDDING_MODEL,
      input: batch,
    });

    for (const item of response.data) {
      allEmbeddings.push(item.embedding);
    }
  }

  return allEmbeddings;
}

export async function indexDocuments(
  docsDir: string,
  cachePath = path.join(docsDir, 'index.json'),
  forceReindex = false
): Promise<DocChunk[]> {
  if (!forceReindex && fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as DocChunk[];
    if (Array.isArray(cached) && cached.length > 0) return cached;
  }

  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
    return [];
  }

  const files = fs
    .readdirSync(docsDir)
    .filter((f: string) => f.endsWith('.pdf') || f.endsWith('.txt') || f.endsWith('.md'));

  const chunksToEmbed: Array<{
    id: string;
    source: string;
    condition: string;
    text: string;
  }> = [];

  for (const file of files) {
    const fullPath = path.join(docsDir, file);
    const rawText = file.endsWith('.pdf')
      ? await extractPdfChapters(fullPath)
      : fs.readFileSync(fullPath, 'utf8');

    if (file.endsWith('.pdf')) {
      const mdOut = path.join(docsDir, `${path.parse(file).name}_ch1_5.md`);
      fs.writeFileSync(mdOut, rawText, 'utf8');
    }

    const parts = chunkClinicalGuidelines(file, rawText);
    chunksToEmbed.push(...parts);
  }

  if (chunksToEmbed.length === 0) return [];

  const embeddings = await embedInBatches(chunksToEmbed.map((c) => c.text));

  const indexed: DocChunk[] = chunksToEmbed.map((c, idx) => {
    const embedding = embeddings[idx];
    if (!embedding) throw new Error(`Missing embedding for ${c.id}`);
    return { ...c, embedding };
  });

  fs.writeFileSync(cachePath, JSON.stringify(indexed, null, 2), 'utf8');
  return indexed;
}

function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < len; i++) {
    const valA = a[i] ?? 0;
    const valB = b[i] ?? 0;
    dot += valA * valB;
    normA += valA * valA;
    normB += valB * valB;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function expandClinicalQuery(prompt: string, ageGroup?: string): Promise<string> {
  const ageContext = ageGroup ? `Patient age group: ${ageGroup}.` : '';
  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0.2,
    messages: [
      {
        role: 'system',
        content:
          'Expand the clinical question with relevant Nigerian Standard Treatment Guidelines medical synonyms, drug classes, and first-line/second-line terms into a concise single-paragraph search query.',
      },
      {
        role: 'user',
        content: `${prompt}\n${ageContext}`.trim(),
      },
    ],
  });

  return completion.choices[0]?.message?.content?.trim() || prompt;
}

export async function answerFromDocuments(
  docIndex: DocChunk[],
  prompt: string,
  ageGroup?: string,
  topK = 5
): Promise<ClinicalAnswer> {
  if (docIndex.length === 0) {
    return {
      answer: 'No indexed guideline documents were found in the docs folder.',
      expandedQuery: prompt,
      citations: [],
    };
  }

  const expandedQuery = await expandClinicalQuery(prompt, ageGroup);

  const queryEmbedRes = await openai.embeddings.create({
    model: EMBEDDING_MODEL,
    input: expandedQuery,
  });

  const queryVector = queryEmbedRes.data[0]?.embedding;
  if (!queryVector) {
    throw new Error('Failed to generate query embedding.');
  }

  const ranked = docIndex
    .map((chunk) => ({
      chunk,
      score: cosineSimilarity(queryVector, chunk.embedding),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  const contextBlock = ranked
    .map(
      ({ chunk }, i) =>
        `[Source ${i + 1} | ID: ${chunk.id} | Condition: ${chunk.condition}]\n${chunk.text}`
    )
    .join('\n\n---\n\n');

  const ageInstruction = ageGroup
    ? `Tailor dosing and regimen details specifically for age group: ${ageGroup}.`
    : 'Include both adult and pediatric dosing when specified in the context.';

  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0.1,
    messages: [
      {
        role: 'system',
        content: [
          'You are a clinical decision-support assistant for Nigerian clinicians grounded strictly in the Nigeria Standard Treatment Guidelines (STG).',
          'Answer using ONLY the provided guideline excerpts. Clearly separate Non-Drug Treatment and Drug Treatment (including exact dosages, routes, frequencies, and durations when present).',
          'Cite sources inline as [Source 1], [Source 2], etc. If the provided excerpts do not cover the condition or regimen, explicitly state that it is not found in Chapters 1–5 of the guidelines.',
          ageInstruction,
        ].join(' '),
      },
      {
        role: 'user',
        content: `Guideline Excerpts:\n${contextBlock}\n\nClinical Question:\n${prompt}`,
      },
    ],
  });

  const answer =
    completion.choices[0]?.message?.content?.trim() ||
    'Unable to generate a response from the guideline context.';

  const citations: Citation[] = ranked.map(({ chunk, score }) => ({
    id: chunk.id,
    source: chunk.source,
    condition: chunk.condition,
    score: Number(score.toFixed(4)),
    excerpt: chunk.text.slice(0, 220).replace(/\s+/g, ' ').trim() + '...',
  }));

  return {
    answer,
    expandedQuery,
    citations,
  };
}