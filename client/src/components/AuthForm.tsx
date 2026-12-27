import { useState, FormEvent } from 'react';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'fan' | 'admin';
}

interface AuthFormProps {
  onAuth: (token: string, user: AuthUser) => void;
}

export function AuthForm({ onAuth }: AuthFormProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/signup';
      const body = mode === 'login' ? { email, password } : { email, password, name };
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error ?? 'Could not sign in.');
        return;
      }
      onAuth(data.token, data.user);
    } catch {
      setError('Unable to reach server.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 bg-[#FFFFFF] border border-[#17201C]/20 p-3">
      <div className="flex border border-[#17201C]">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
          }}
          className={`flex-1 min-h-[38px] text-xs font-semibold ${
            mode === 'login' ? 'bg-[#0F4C3A] text-[#FFFFFF]' : 'bg-[#FFFFFF] text-[#17201C]'
          }`}
        >
          Sign in
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup');
            setError(null);
          }}
          className={`flex-1 min-h-[38px] text-xs font-semibold border-l border-[#17201C] ${
            mode === 'signup' ? 'bg-[#0F4C3A] text-[#FFFFFF]' : 'bg-[#FFFFFF] text-[#17201C]'
          }`}
        >
          Create fan account
        </button>
      </div>

      {mode === 'signup' && (
        <div>
          <label className="block text-xs font-semibold mb-1" htmlFor="auth-name">
            Name
          </label>
          <input
            id="auth-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full min-h-[44px] px-3 border border-[#17201C] bg-[#FFFFFF] text-sm focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
            placeholder="Your name"
          />
        </div>
      )}

      <div>
        <label className="block text-xs font-semibold mb-1" htmlFor="auth-email">
          Email
        </label>
        <input
          id="auth-email"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full min-h-[44px] px-3 border border-[#17201C] bg-[#FFFFFF] text-sm focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
          placeholder="fan@example.com"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1" htmlFor="auth-password">
          Password
        </label>
        <input
          id="auth-password"
          type="password"
          required
          minLength={6}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full min-h-[44px] px-3 border border-[#17201C] bg-[#FFFFFF] text-sm focus-visible:outline-2 focus-visible:outline-[#0F4C3A]"
          placeholder="At least 6 characters"
        />
      </div>

      {error && (
        <p role="alert" className="text-xs font-semibold text-[#A3262A]">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={submitting}
        className="w-full min-h-[44px] bg-[#0F4C3A] text-[#FFFFFF] font-semibold text-sm border border-[#17201C] disabled:opacity-60"
      >
        {submitting ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Join match'}
      </button>
    </form>
  );
}
