import path from 'node:path';
import express from 'express';
import cors from 'cors';
import { answerFromDocuments, indexDocuments } from './rag.js';
import {Request, Response} from 'express';  

const app = express();
app.use(cors());
app.use(express.json());

const docsDir = path.resolve(process.cwd(), 'docs');
let docIndex = await indexDocuments(docsDir);

app.post('/api/reindex', async (_req: Request, res: Response) => {
  docIndex = await indexDocuments(docsDir);
  res.json({ indexed_chunks: docIndex.length });
});

app.post('/api/ask', async (req: Request, res: Response) => {
  const { prompt, ageGroup } = req.body as { prompt?: string; ageGroup?: string };
  if (!prompt || !prompt.trim()) {
    return res.status(400).json({ error: 'Prompt is required.' });
  }

  const result = await answerFromDocuments(docIndex, prompt.trim(), ageGroup);
  res.json(result);
});

app.listen(4000, () => {
  console.log(`RAG server running on http://localhost:4000 (${docIndex.length} chunks indexed)`);
});