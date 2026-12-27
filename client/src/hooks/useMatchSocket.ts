import { useEffect, useRef, useState, useCallback } from 'react';
import type { BallEvent, MatchInfo } from '../lib/scorecard';

export type ConnectionState = 'loading' | 'live' | 'reconnecting' | 'error';

export interface ChatMessage {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

const RECENT_WINDOW = 250; // Keep recent balls in memory for fast live view
const MAX_BACKOFF_MS = 15_000;

interface UseMatchSocketResult {
  matches: MatchInfo[];
  match: MatchInfo | null;
  balls: BallEvent[];
  chatMessages: ChatMessage[];
  lastSeq: number;
  connectionState: ConnectionState;
  errorMessage: string | null;
  announcement: string;
  retryNow: () => void;
}

export function useMatchSocket(matchId: string): UseMatchSocketResult {
  const [matches, setMatches] = useState<MatchInfo[]>([]);
  const [balls, setBalls] = useState<BallEvent[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [lastSeq, setLastSeq] = useState(0);
  const [connectionState, setConnectionState] = useState<ConnectionState>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [reconnectTick, setReconnectTick] = useState(0);

  const lastSeqRef = useRef(0);
  const seenSeqsRef = useRef<Set<number>>(new Set());
  const gapFetchInFlightRef = useRef(false);
  const retryAttemptRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const mergeBalls = useCallback((incoming: BallEvent[]) => {
    if (incoming.length === 0) return;

    const fresh: BallEvent[] = [];
    for (const ball of incoming) {
      if (seenSeqsRef.current.has(ball.seq)) continue;
      seenSeqsRef.current.add(ball.seq);
      fresh.push(ball);
    }
    if (fresh.length === 0) return;

    fresh.sort((a, b) => a.seq - b.seq);
    const newest = fresh[fresh.length - 1];

    if (newest.seq > lastSeqRef.current) {
      lastSeqRef.current = newest.seq;
      setLastSeq(newest.seq);
    }

    // Polite screen-reader announcements only for wickets or completed overs
    if (newest.isWicket) {
      setAnnouncement(`Wicket: ${newest.batter} out (${newest.wicketKind ?? 'wicket'}) on ${newest.over}.${newest.ballInOver}.`);
    } else if (newest.isLegal && newest.ballInOver === 6) {
      setAnnouncement(`End of over ${newest.over}.`);
    }

    setBalls((prev) => {
      const combined = [...prev, ...fresh].sort((a, b) => a.seq - b.seq);
      return combined.length > RECENT_WINDOW ? combined.slice(-RECENT_WINDOW) : combined;
    });
  }, []);

  const fetchGap = useCallback(
    async (since: number) => {
      if (gapFetchInFlightRef.current) return;
      gapFetchInFlightRef.current = true;
      try {
        const res = await fetch(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${since}`);
        if (!res.ok) return;
        const data = (await res.json()) as { balls: BallEvent[] };
        mergeBalls(data.balls);
      } catch {
        // Reconnect loop will handle recovery
      } finally {
        gapFetchInFlightRef.current = false;
      }
    },
    [matchId, mergeBalls]
  );

  const retryNow = useCallback(() => {
    retryAttemptRef.current = 0;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    setReconnectTick((t) => t + 1);
  }, []);

  // Load match metadata on mount & when switching match
  useEffect(() => {
    let cancelled = false;
    setBalls([]);
    setLastSeq(0);
    lastSeqRef.current = 0;
    seenSeqsRef.current = new Set();
    setConnectionState('loading');
    setErrorMessage(null);

    async function loadMatches() {
      try {
        const res = await fetch('/api/matches');
        if (!res.ok) throw new Error(`Failed to load matches (${res.status})`);
        const data = (await res.json()) as { matches: MatchInfo[] };
        if (cancelled) return;
        setMatches(data.matches);
        const target = data.matches.find((m) => m.id === matchId);
        if (!target) {
          setConnectionState('error');
          setErrorMessage(`Match "${matchId}" was not found.`);
          return;
        }
        // Only fetch recent window on initial load
        const initialSince = Math.max(0, target.lastSeq - RECENT_WINDOW);
        const ballsRes = await fetch(`/api/matches/${encodeURIComponent(matchId)}/balls?since=${initialSince}`);
        if (!ballsRes.ok) throw new Error(`Failed to load recent balls (${ballsRes.status})`);
        const ballsData = (await ballsRes.json()) as { balls: BallEvent[] };
        if (cancelled) return;
        mergeBalls(ballsData.balls);

        const chatRes = await fetch(`/api/matches/${encodeURIComponent(matchId)}/chat`);
        if (chatRes.ok && !cancelled) {
          const chatData = (await chatRes.json()) as { messages: ChatMessage[] };
          setChatMessages(chatData.messages);
        }
      } catch (err) {
        if (cancelled) return;
        setConnectionState('error');
        setErrorMessage(err instanceof Error ? err.message : 'Unable to reach match server.');
      }
    }

    void loadMatches();
    return () => {
      cancelled = true;
    };
  }, [matchId, mergeBalls, reconnectTick]);

  // WebSocket subscription with replay, gap detection, and exponential backoff + jitter
  useEffect(() => {
    let closedByEffect = false;

    function connect() {
      if (closedByEffect) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const since = lastSeqRef.current;
      const wsUrl = `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (closedByEffect) return;
        retryAttemptRef.current = 0;
        setConnectionState('live');
        setErrorMessage(null);
      };

      ws.onmessage = (event) => {
        if (closedByEffect) return;
        try {
          const msg = JSON.parse(event.data) as
            | { type: 'ball'; seq: number; ball: BallEvent }
            | { type: 'commentary'; matchId: string; seq: number; text: string }
            | { type: 'chat'; message: ChatMessage };

          if (msg.type === 'ball' && msg.ball) {
            const incomingSeq = msg.seq ?? msg.ball.seq;
            if (incomingSeq <= lastSeqRef.current || seenSeqsRef.current.has(incomingSeq)) {
              return; // Duplicate
            }
            if (lastSeqRef.current > 0 && incomingSeq > lastSeqRef.current + 1) {
              // Gap detected: merge this ball and backfill missing range via REST
              mergeBalls([msg.ball]);
              void fetchGap(lastSeqRef.current - 1);
              return;
            }
            mergeBalls([msg.ball]);
          } else if (msg.type === 'commentary') {
            setBalls((prev) =>
              prev.map((b) => (b.seq === msg.seq ? { ...b, commentary: msg.text } : b))
            );
          } else if (msg.type === 'chat' && msg.message) {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              const next = [...prev, msg.message];
              return next.length > 100 ? next.slice(-100) : next;
            });
          }
        } catch {
          // Ignore malformed payloads
        }
      };

      ws.onclose = () => {
        if (closedByEffect) return;
        setConnectionState((prev) => (prev === 'error' ? 'error' : 'reconnecting'));
        const attempt = retryAttemptRef.current;
        retryAttemptRef.current += 1;
        const base = Math.min(MAX_BACKOFF_MS, 500 * Math.pow(2, attempt));
        const jitter = Math.floor(Math.random() * 400);
        reconnectTimerRef.current = window.setTimeout(connect, base + jitter);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    return () => {
      closedByEffect = true;
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [matchId, fetchGap, mergeBalls, reconnectTick]);

  const match = matches.find((m) => m.id === matchId) ?? null;

  return {
    matches,
    match,
    balls,
    chatMessages,
    lastSeq,
    connectionState,
    errorMessage,
    announcement,
    retryNow,
  };
}
