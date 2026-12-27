import { useState, FormEvent } from 'react';

interface AskPanelProps {
  matchId: string;
}

interface QaEntry {
  question: string;
  answer: string;
}

const SUGGESTIONS = [
  'What is the score?',
  'Who is the top scorer?',
  'Current run rate?',
  'Show bowler figures',
];

export function AskPanel({ matchId }: AskPanelProps) {
  const [question, setQuestion] = useState('');
  const [entries, setEntries] = useState<QaEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitQuestion(q: string) {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? 'Could not answer that question.');
        return;
      }
      setEntries((prev) => [{ question: trimmed, answer: data.answer }, ...prev]);
      setQuestion('');
    } catch {
      setError('Unable to reach server.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void submitQuestion(question);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-[#17201C]/75 leading-snug">
        Ask about the live match. Answers are computed directly from the ball log.
      </p>

      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void submitQuestion(s)}
            className="px-3 py-1.5 text-xs md:text-[13px] font-medium border border-[#17201C]/80 bg-[#EDEFEC] text-[#17201C] min-h-[36px]"
          >
            {s}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex gap-2">
          <input
            type="text"
            maxLength={240}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about score, wickets, partnership"
            className="flex-1 min-h-[44px] px-3 border border-[#17201C] bg-[#FFFFFF] text-sm focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="px-5 min-h-[44px] bg-[#0F4C3A] text-[#FFFFFF] text-sm font-semibold border border-[#17201C] disabled:opacity-60"
          >
            {loading ? '...' : 'Ask'}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-xs font-semibold text-[#A3262A]">
            {error}
          </p>
        )}
      </form>

      <div className="divide-y divide-[#EDEFEC] border-t border-[#17201C]/15">
        {entries.length === 0 ? (
          <p className="py-4 text-xs text-[#17201C]/70">No questions asked yet.</p>
        ) : (
          entries.map((item, idx) => (
            <div key={idx} className="py-3 text-sm">
              <div className="text-xs font-semibold text-[#17201C]/75">{item.question}</div>
              <p className="mt-1 font-medium text-[#17201C]">{item.answer}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
