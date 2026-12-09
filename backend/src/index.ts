import path from 'node:path';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { answerFromDocuments, indexDocuments } from './rag.js';

const app = express();
app.use(cors());
app.use(express.json());

const docsDir = path.resolve(process.cwd(), 'docs');
let docIndex = await indexDocuments(docsDir);

app.post('/api/reindex', async (req: Request, res: Response) => {
  try {
    const body = req.body as { force?: boolean } | undefined;
    const force = body?.force ?? true;
    docIndex = await indexDocuments(docsDir, undefined, force);
    res.json({ indexed_chunks: docIndex.length });
  } catch (err) {
    console.error('Reindex error:', err);
    res.status(500).json({ error: 'Failed to reindex documents.' });
  }
});

app.post('/api/ask', async (req: Request, res: Response) => {
  try {
    const body = req.body as { prompt?: string; ageGroup?: string } | undefined;
    const prompt = body?.prompt?.trim();
    const ageGroup = body?.ageGroup?.trim();

    if (!prompt) {
      return res.status(400).json({ error: 'Prompt is required.' });
    }

    const result = await answerFromDocuments(docIndex, prompt, ageGroup);
    return res.json(result);
  } catch (err) {
    console.error('Ask error:', err);
    return res.status(500).json({ error: 'Failed to process clinical query.' });
  }
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`PROJECT_ID: ${process.env.PROJECT_ID ?? 'unset'}`);
  console.log(`RAG server running on http://localhost:${port} (${docIndex.length} chunks indexed)`);
});