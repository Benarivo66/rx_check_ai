import { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import './App.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

export default function App() {
  const [conditions, setConditions] = useState([]);
  const [selectedCondition, setSelectedCondition] = useState('');
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [citations, setCitations] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`${API_URL}/api/conditions`)
      .then((res) => res.json())
      .then((data) => setConditions(data.conditions || []))
      .catch(() => setConditions([]));
  }, []);

  const handleConditionChange = (e) => {
    const value = e.target.value;
    setSelectedCondition(value);
    if (value) {
      setPrompt(`What is the standard treatment and drug regimen for ${value}?`);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;

    setLoading(true);
    setError('');
    setAnswer('');
    setCitations([]);

    try {
      const res = await fetch(`${API_URL}/api/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: prompt.trim() }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed');

      setAnswer(data.answer || 'No response returned.');
      setCitations(data.citations || []);
    } catch (err) {
      setError(err.message || 'Unable to reach server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="container">
      <header className="header">
        <h1>RxCheck AI — Nigeria STG Reference</h1>
        <p className="subtitle">
          Built for healthcare professionals seeking rapid guideline verification and patients or
          caregivers looking to cross-check prescriptions against the Nigeria Standard Treatment
          Guidelines without long delays.
        </p>
      </header>

      <div className="disclaimer" role="note">
        <strong>Disclaimer:</strong> For informational purposes only. This tool references the
        Nigeria Standard Treatment Guidelines (Chapters 1–5) and is <strong>not</strong> a medical
        diagnosis or prescription. Always consult a qualified healthcare professional before
        starting, stopping, or changing any medication.
      </div>

      <form onSubmit={handleSubmit} className="form">
        <label htmlFor="condition-select">Covered Conditions (Chapters 1–5)</label>
        <select
          id="condition-select"
          value={selectedCondition}
          onChange={handleConditionChange}
        >
          <option value="">-- Select a condition (optional) --</option>
          {conditions.map((cond) => (
            <option key={cond} value={cond}>
              {cond}
            </option>
          ))}
        </select>

        <label htmlFor="prompt-input">Your Question or Prescription Check</label>
        <textarea
          id="prompt-input"
          rows={4}
          placeholder="e.g., What is the recommended drug treatment and monitoring for Hyperlipidaemia?"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />

        <button type="submit" disabled={loading || !prompt.trim()}>
          {loading ? 'Checking Guidelines...' : 'Check Guidelines'}
        </button>
      </form>

      {error && <div className="error">{error}</div>}

      {answer && (
        <section className="response-box">
          <h2>Guideline Reference</h2>
          <div className="answer-text">
            <ReactMarkdown>{answer}</ReactMarkdown>
          </div>

          {citations.length > 0 && (
            <div className="citations">
              <strong>Sources:</strong>
              <ul>
                {citations.map((c, idx) => (
                  <li key={idx}>
                    {c.id} {c.condition ? `(${c.condition})` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}
    </main>
  );
}