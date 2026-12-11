import path from 'node:path';
import fs from 'node:fs';
import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { answerFromDocuments, indexDocuments } from './rag.js';

interface IndexedChunk {
  condition?: string;
}

interface VectorIndex {
  chunks?: IndexedChunk[];
}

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
    console.log('Received request body:', req.body);
    const body = req.body as { prompt?: string; ageGroup?: string } | undefined;
    const prompt = body?.prompt?.trim();
    console.log('Received prompt:', prompt);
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

app.get('/api/conditions', (_req: Request, res: Response) => {
  const conditions = [
    'Acute Coronary Syndrome',
    'Cardiac Arrhythmias',
    'Cardiomyopathies',
    'Chronic Stable Angina (Angina Pectoris)',
    'Congenital Heart Disease',
    'Coronary Artery Disease',
    'Deep Venous Thrombosis',
    'Heart Failure',
    'Hyperlipidaemia',
    'Hypertension',
    'Infective Endocarditis',
    'Myocarditis',
    'Pericarditis',
    'Peripheral Vascular Disease',
    'Pulmonary Oedema',
    'Rheumatic Fever',
    'Rheumatic Heart Disease',
    'Dizziness',
    'Headaches',
    'Migraine',
    'Meningitis',
    'Parkinsonism',
    'Seizures/Epilepsies',
    'Stroke',
    'Syncope (Fainting)',
    'The Paralysed Patient',
    'The Unconscious Patient',
    'Acute Necrotizing Ulcerative Gingivitis',
    'Acute Peri-apical Abscess',
    'Alveolar Osteitis (Dry Socket)',
    'Ankylosis',
    'Cellulitis',
    'Dental Caries',
    'Developmental Defects',
    'Gingival Abscess',
    'Juvenile Periodontitis',
    'Neoplasms of the salivary gland',
    'Oral Thrush (Candidiasis)',
    'Osteoarthritis',
    'Pericoronitis',
    'Periodontitis',
    'Plaque-Induced Gingivitis',
    'Pulpitis',
    'Recurrent Aphthous Stomatitis (RAS)',
    'Rheumatoid Arthritis',
    'Salivary Gland Diseases',
    'Sublingual Sialadenitis',
    'Temporomandibular Joint Disorders',
    'Trauma',
    'Xerostomia (Dry Mouth)',
    'Acute Otitis Media',
    'Adenoid Diseases',
    'Chronic Otitis Media',
    'Epistaxis',
    'Foreign Bodies in the Airways',
    'Foreign Bodies in the Ear',
    'Foreign Bodies in the Nose and Rhinoliths',
    'Foreign Body Impaction',
    'Mastoiditis',
    'Nasal Allergy',
    'Otitis Externa',
    'Peritonsillar Abscess (Quinsy)',
    'Pharyngitis (Sore Throat)',
    'Sinusitis',
    'Tonsillitis',
    'Vertigo',
    'Wax in the Ear',
    'Cushings Syndrome',
    'Diabetes Mellitus',
    'Diabetic Foot Problems',
    'Diabetes in Pregnancy',
    'Obesity',
    'Hypothyroidism (Myxoedema)',
    'Thyrotoxicosis',
  ];

  res.json({ conditions });
});

const port = Number(process.env.PORT) || 4000;
app.listen(port, () => {
  console.log(`PROJECT_ID: ${process.env.PROJECT_ID ?? 'unset'}`);
  console.log(`RAG server running on http://localhost:${port} (${docIndex.length} chunks indexed)`);
});