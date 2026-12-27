import { useState, FormEvent } from 'react';
import type { ChatMessage } from '../hooks/useMatchSocket';
import { AuthForm, type AuthUser } from './AuthForm';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  token: string | null;
  user: AuthUser | null;
  onAuth: (token: string, user: AuthUser) => void;
  isWide?: boolean;
}

export function ChatPanel({ matchId, messages, token, user, onAuth, isWide = false }: ChatPanelProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!token || !text.trim()) return;
    setError(null);
    setSending(true);
    try {
      const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: text.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? 'Message could not be sent.');
        return;
      }
      setText('');
    } catch {
      setError('Unable to reach server.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto divide-y divide-[#EDEFEC] border border-[#17201C]/15 bg-[#FFFFFF] min-h-[200px]">
        {messages.length === 0 ? (
          <p className="p-4 text-xs text-[#17201C]/70 text-center">
            No messages yet. Start the match chat.
          </p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={isWide ? 'px-4 py-3 text-[15px]' : 'px-3 py-2 text-sm'}>
              <div className={isWide ? 'text-xs font-bold text-[#0F4C3A]' : 'text-xs font-semibold text-[#0F4C3A]'}>
                {m.userName}
              </div>
              <p className={isWide ? 'mt-1 leading-relaxed break-words' : 'mt-0.5 leading-snug break-words'}>
                {m.text}
              </p>
            </div>
          ))
        )}
      </div>

      <div className="mt-3">
        {!user ? (
          <AuthForm onAuth={onAuth} />
        ) : (
          <form onSubmit={handleSend} className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={280}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Say something about the match..."
                className="flex-1 min-h-[44px] px-3 border border-[#17201C] bg-[#FFFFFF] text-sm focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                className="px-4 min-h-[44px] bg-[#0F4C3A] text-[#FFFFFF] text-sm font-semibold border border-[#17201C] disabled:opacity-60"
              >
                Send
              </button>
            </div>
            {error && (
              <p role="alert" className="text-xs font-semibold text-[#A3262A]">
                {error}
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
