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

// function isLikelyConditionHeading(line: string, nextLine?: string): boolean {
//   const cleaned = line.trim();
//   if (cleaned.length < 3 || cleaned.length > 100) return false;
//   if (
//     /^(chapter\s+\d+|introduction|clinical features|investigations|treatment|non-drug|drug treatment|differential diagnosis|complications|prevention|referral|note)\b/i.test(
//       cleaned
//     )
//   ) {
//     return false;
//   }
//   if (/^--\s*\d+\s+of\s+\d+\s*--$/i.test(cleaned)) return false;
//   if (/[;]$/.test(cleaned)) return false;

//   const endsWithPeriod = /\.$/.test(cleaned);
//   const nextIsSectionHeader =
//     /^(introduction|clinical features|investigations|treatment|non-drug|drug treatment)\b/i.test(
//       nextLine?.trim() ?? ''
//     );

//   // Heading before a standard subheading, or short non-sentence title line
//   if (nextIsSectionHeader && !endsWithPeriod) return true;
//   if (
//     !endsWithPeriod &&
//     cleaned.length <= 65 &&
//     !/\b(mg|ml|mcg|g|tablet|tab|capsule|cap|injection|inj|syrup|daily|twice|thrice|hours|days|weeks)\b/i.test(
//       cleaned
//     )
//   ) {
//     const words = cleaned.split(/\s+/);
//     const capitalizedWords = words.filter((w) => /^[A-Z]/.test(w)).length;
//     if (words.length >= 1 && words.length <= 8 && capitalizedWords / words.length >= 0.6) {
//       return true;
//     }
//   }

//   return false;
// }

function isLikelyConditionHeading(line: string, nextLine?: string): boolean {
  const cleaned = line.trim();
  if (cleaned.length < 3 || cleaned.length > 65) return false;

  // Reject bullet/OCR markers, lowercase lines, trailing punctuation, equations/tables, or page markers
  if (/^[•¢▪▫●◦*\-+]/.test(cleaned)) return false;
  if (/^[a-z]/.test(cleaned)) return false;
  if (/[.;:!?()=<>]/.test(cleaned)) return false;
  if (/^(chapter\s+\d+|section\s+[a-z0-9]+|--\s*\d+\s+of\s+\d+\s*--)/i.test(cleaned)) {
    return false;
  }

  // Reject STG subheadings, lab tests, symptoms, and treatment/management lines
  if (
    /^(introduction|clinical features|investigations|treatment\b|non-drug|drug treatment|differential diagnoses?|complications|prevention|referral|note\b|notable adverse|contraindications|caution\b|aetiology|classification|symptoms|signs\b|causes\b|diagnoses\b|counselling|antenatal|low\b|high\b|regular\b|others\b|fbg\b|ecg\b|kcc?t\b|lipid\b|urea\b|creatinine\b|echocardiography|electrocardiogra\w*|renal angiography|venography|thrombectomy)/i.test(
      cleaned
    )
  ) {
    return false;
  }

  // Reject dosage/regimen lines
  if (
    /\b(mg|ml|mcg|g|tablet|tab|capsule|cap|injection|inj|syrup|daily|twice|thrice|hours|days|weeks|risk factor|alcohol|diet|fibre|exercise)\b/i.test(
      cleaned
    )
  ) {
    return false;
  }

  const nextCleaned = nextLine?.trim() ?? '';
  // A new STG condition begins with Introduction or Clinical Features (never Investigations)
  const nextStartsConditionBody = /^(introduction|clinical features)\b/i.test(nextCleaned);

  const words = cleaned.split(/\s+/);
  const capitalizedWords = words.filter((w) => /^[A-Z]/.test(w)).length;
  const looksLikeTitle =
    words.length >= 1 && words.length <= 6 && capitalizedWords / words.length >= 0.75;

  if (!looksLikeTitle) return false;

  // Single-word titles (like "Hypertension", "Obesity", "Coma") ONLY count if followed by Introduction/Clinical Features
  if (words.length === 1) {
    return nextStartsConditionBody;
  }

  // Multi-word titles (2-6 words) count if followed by Introduction/Clinical Features or standalone title line
  return nextStartsConditionBody || words.length >= 2;
}

const MAX_CHUNK_CHARS = 1500;
const OVERLAP_CHARS = 200;

export function chunkClinicalGuidelines(markdownText: string, sourceName: string): DocChunk[] {
  const nonEmptyLines = markdownText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const chunks: DocChunk[] = [];
  let currentCondition = 'General Guidelines';
  let buffer = '';

  const flushBuffer = (keepOverlap = false) => {
    const cleaned = buffer.trim();
    if (!cleaned) return;

    chunks.push({
      id: `${sourceName}#${chunks.length}`,
      source: sourceName,
      condition: currentCondition,
      text: `Condition: ${currentCondition}\n${cleaned}`,
      embedding: [],
    });

    buffer = keepOverlap ? cleaned.slice(-OVERLAP_CHARS) : '';
  };

  for (let i = 0; i < nonEmptyLines.length; i++) {
    const line = nonEmptyLines[i]!;
    const nextLine = nonEmptyLines[i + 1];

    // Start a fresh chunk only on major condition headings (not subheadings like "Treatment" or "Clinical Features")
    if (isLikelyConditionHeading(line, nextLine)) {
      flushBuffer(false);
      currentCondition = line.replace(/^#+\s*/, '');
      continue;
    }

    if (buffer.length + line.length + 1 > MAX_CHUNK_CHARS) {
      flushBuffer(true);
    }

    buffer += (buffer ? '\n' : '') + line;
  }

  flushBuffer(false);
  return chunks;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function embedWithCheckpoint(
  chunks: DocChunk[],
  indexPath: string,
  batchSize = 15
): Promise<DocChunk[]> {
  // Reuse any embeddings already saved on disk from an interrupted run
  const cachedByText = new Map<string, number[]>();
  if (fs.existsSync(indexPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as DocChunk[];
      for (const item of existing) {
        if (Array.isArray(item.embedding) && item.embedding.length > 0) {
          cachedByText.set(item.text, item.embedding);
        }
      }
    } catch {
      // Ignore corrupt partial file and re-embed cleanly
    }
  }

  for (const chunk of chunks) {
    const cached = cachedByText.get(chunk.text);
    if (cached) chunk.embedding = cached;
  }

  const pending = chunks.filter((c) => !c.embedding || c.embedding.length === 0);
  console.log(
    `Embeddings status: ${chunks.length - pending.length} cached, ${pending.length} remaining`
  );

  for (let i = 0; i < pending.length; i += batchSize) {
    const batch = pending.slice(i, i + batchSize);

    while (true) {
      try {
        const response = await openai.embeddings.create({
          model: EMBEDDING_MODEL,
          input: batch.map((c) => c.text),
        });

        response.data.forEach((item, idx) => {
          const targetChunk = batch[idx];
          if (targetChunk && item.embedding) {
            targetChunk.embedding = item.embedding;
          }
        });

        // Save progress after every batch
        fs.writeFileSync(indexPath, JSON.stringify(chunks, null, 2));
        console.log(
          `Embedded ${Math.min(i + batch.length, pending.length)} / ${pending.length} remaining`
        );
        break;
      } catch (err: any) {
        if (err?.status === 429) {
          const msg = String(err?.message || '');
          if (msg.includes('PerDay') || msg.includes('daily')) {
            throw new Error(
              'Daily quota hit—progress saved in docs/index.json. Re-run after quota reset or switch API keys.'
            );
          }
          console.warn('Rate limited (429). Waiting 20s before retrying...');
          await sleep(20_000);
          continue;
        }
        throw err;
      }
    }

    // Pace batches to respect Free Tier per-minute rate limits
    if (i + batchSize < pending.length) {
      await sleep(15_000);
    }
  }

  return chunks;
}

export async function indexDocuments(
  docsDir: string,
  cachePath = path.join(docsDir, 'index.json'),
  forceReindex = false
): Promise<DocChunk[]> {
  if (!forceReindex && fs.existsSync(cachePath)) {
    const cached = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as DocChunk[];
    const isComplete =
      Array.isArray(cached) &&
      cached.length > 0 &&
      cached.every((c) => Array.isArray(c.embedding) && c.embedding.length > 0);

    if (isComplete) return cached;
  }

  if (!fs.existsSync(docsDir)) {
    fs.mkdirSync(docsDir, { recursive: true });
    return [];
  }

  const files = fs.readdirSync(docsDir).filter((f: string) => {
    const lower = f.toLowerCase();
    // Skip generated *_ch1_5.md cache files so PDFs are not indexed twice
    if (lower.endsWith('_ch1_5.md')) return false;
    return lower.endsWith('.pdf') || lower.endsWith('.txt') || lower.endsWith('.md');
  });

  const chunksToEmbed: DocChunk[] = [];

  for (const file of files) {
    const fullPath = path.join(docsDir, file);
    const mdOut = path.join(docsDir, `${path.parse(file).name}_ch1_5.md`);

    let rawText: string;
    if (file.toLowerCase().endsWith('.pdf')) {
      // Reuse existing *_ch1_5.md extraction if not forcing reindex, otherwise extract from PDF
      if (!forceReindex && fs.existsSync(mdOut)) {
        rawText = fs.readFileSync(mdOut, 'utf8');
      } else {
        rawText = await extractPdfChapters(fullPath);
        fs.writeFileSync(mdOut, rawText, 'utf8');
      }
    } else {
      rawText = fs.readFileSync(fullPath, 'utf8');
    }

    const parts = chunkClinicalGuidelines(rawText, file);
    for (const part of parts) {
      chunksToEmbed.push({
        ...part,
        embedding: [],
      });
    }
  }

  if (chunksToEmbed.length === 0) return [];

  // If forceReindex is true, clear old index.json so embedWithCheckpoint starts fresh
  if (forceReindex && fs.existsSync(cachePath)) {
    fs.unlinkSync(cachePath);
  }

  const indexed = await embedWithCheckpoint(chunksToEmbed, cachePath);

  const missing = indexed.find((c) => !Array.isArray(c.embedding) || c.embedding.length === 0);
  if (missing) {
    throw new Error(`Missing embedding for ${missing.id}`);
  }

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
        'Always structure your response into two distinct sections using exact bold titles on their own lines: "**Non-Drug Treatment**" and "**Drug Treatment**". Do not use Markdown "#" headings.',
        'Under "**Drug Treatment**", preserve every exact numeric prescription figure, strength, volume, and unit from the excerpts—including mg, g, mcg, mL, IU, %, routes (PO, IV, IM), dosing intervals/frequencies, and durations. Never round away or omit numeric dose/volume figures that appear in the excerpts.',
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