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
const CHAT_MODEL = 'gemini-3.5-flash-lite'; // or 'gemini-3-flash-preview'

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
    .replace(/--\s*\d+\s+of\s+\d+\s*--/gi, '\n')
    .replace(/Standard Treatment Guidelines\s*\d*/gi, '')
    .replace(/^\s*\d+\s*$/gm, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isLikelyConditionHeading(line: string, nextLine: string): boolean {
  const cleaned = line.trim();
  if (cleaned.length < 3 || cleaned.length > 100) return false;
  if (/^(chapter\s+\d+|introduction|clinical features|investigations|treatment|non-drug|drug treatment|differential diagnosis|complications|prevention|referral|note)\b/i.test(cleaned)) {
    return false;
  }
  if (/^--\s*\d+\s+of\s+\d+\s*--$/i.test(cleaned)) return false;
  if (/[;]$/.test(cleaned)) return false;

  const endsWithPeriod = /\.$/.test(cleaned);
  const nextIsSectionHeader = /^(introduction|clinical features|investigations|treatment|non-drug|drug treatment)\b/i.test(
    nextLine.trim()
  );

  // Heading before a standard subheading, or short non-sentence title line
  if (nextIsSectionHeader && !endsWithPeriod) return true;
  if (!endsWithPeriod && cleaned.length <= 65 && !/\b(mg|ml|mcg|g|tablet|tab|capsule|cap|injection|inj|syrup|daily|twice|thrice|hours|days|weeks)\b/i.test(cleaned)) {
    const words = cleaned.split(/\s+/);
    const capitalizedWords = words.filter((w) => /^[A-Z]/.test(w)).length;
    if (words.length >= 1 && words.length <= 8 && capitalizedWords / words.length >= 0.6) {
      return true;
    }
  }

  return false;
}

export function chunkClinicalGuidelines(
  source: string,
  rawText: string,
  maxChars = 1600,
  overlapChars = 250
): Array<{ id: string; source: string; condition: string; text: string }> {
  const lines = rawText.split('\n').map((l) => l.trim());
  const sections: Array<{ condition: string; body: string }> = [];

  let currentCondition = 'General Guidelines';
  let buffer: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (!line) continue;

    let nextLine = '';
    for (let j = i + 1; j < lines.length; j++) {
      const candidate = lines[j]?.trim();
      if (candidate) {
        nextLine = candidate;
        break;
      }
    }

    if (isLikelyConditionHeading(line, nextLine)) {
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
    const headerPrefix = `Condition: ${section.condition}\n`;
    const bodyText = section.body;

    if ((headerPrefix + bodyText).length <= maxChars) {
      chunks.push({
        id: `${source}#${counter++}`,
        source,
        condition: section.condition,
        text: `${headerPrefix}${bodyText}`,
      });
      continue;
    }

    const sliceBudget = Math.max(400, maxChars - headerPrefix.length);
    const step = Math.max(100, sliceBudget - overlapChars);

    let start = 0;
    while (start < bodyText.length) {
      const part = bodyText.slice(start, start + sliceBudget).trim();
      if (part) {
        chunks.push({
          id: `${source}#${counter++}`,
          source,
          condition: section.condition,
          text: `${headerPrefix}${part}`,
        });
      }
      if (start + sliceBudget >= bodyText.length) break;
      start += step;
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
    .filter((f: string) => {
      const lower = f.toLowerCase();
      return lower.endsWith('.pdf') || lower.endsWith('.txt') || lower.endsWith('.md');
    });

  const chunksToEmbed: Array<{
    id: string;
    source: string;
    condition: string;
    text: string;
  }> = [];

  for (const file of files) {
    const fullPath = path.join(docsDir, file);
    const rawText = file.toLowerCase().endsWith('.pdf')
      ? await extractPdfChapters(fullPath)
      : fs.readFileSync(fullPath, 'utf8');

    if (file.toLowerCase().endsWith('.pdf')) {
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
  const ageContext = ageGroup ? `Age group: ${ageGroup}.` : '';
  const completion = await openai.chat.completions.create({
    model: CHAT_MODEL,
    temperature: 0,
    messages: [
      {
        role: 'system',
        content: [
          'Rewrite and lightly expand the clinical query for vector search against the Nigeria Standard Treatment Guidelines (STG).',
          'Keep only terms directly relevant to the user question and specified age group.',
          'Include standard clinical synonyms, Nigerian STG terminology, and core first-line/second-line terms only when directly tied to the question.',
          'Do not list unrelated conditions, speculative regimens, or extra drug classes not implied by the question.',
          'Return a single concise sentence with no bullet points or preamble.',
        ].join(' '),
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
  topK = 6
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
          'Always structure your response into two distinct sections using exact headings: "## Non-Drug Treatment" and "## Drug Treatment".',
          'Under "## Drug Treatment", preserve every exact numeric prescription figure, strength, volume, and unit from the excerpts—including mg, g, mcg, mL, IU, %, routes (PO, IV, IM), dosing intervals/frequencies, and durations. Never round away or omit numeric dose/volume figures that appear in the excerpts.',
          'Cite sources inline as [Source 1], [Source 2], etc. If a condition or regimen is not covered in the provided excerpts, state clearly which part is missing while still reporting any relevant non-drug or drug details present in the excerpts.',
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