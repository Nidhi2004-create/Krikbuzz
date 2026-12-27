import { describe, it, expect } from 'vitest';
import { SlidingWindowLimiter, isBlockedLocally, moderateMessage } from './chat.js';
import type { LlmClient } from './llm/index.js';

describe('SlidingWindowLimiter', () => {
  it('allows 5 messages in 10 seconds and blocks the 6th', () => {
    const limiter = new SlidingWindowLimiter(5, 10_000);
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(limiter.allow('u1', t0 + i * 500).allowed).toBe(true);
    }
    const sixth = limiter.allow('u1', t0 + 3000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterMs).toBeGreaterThan(0);

    // Different user is unaffected
    expect(limiter.allow('u2', t0 + 3000).allowed).toBe(true);

    // After oldest expires, u1 can send again
    expect(limiter.allow('u1', t0 + 10_001).allowed).toBe(true);
  });
});

describe('chat moderation', () => {
  it('blocks English and Hindi/Hinglish abuse locally', () => {
    expect(isBlockedLocally('What a shot!')).toBe(false);
    expect(isBlockedLocally('Bumrah bowling fire today')).toBe(false);
    expect(isBlockedLocally('you are an idiot')).toBe(true);
    expect(isBlockedLocally('kya bakwas hai bc')).toBe(true);
    expect(isBlockedLocally('sh!t umpiring')).toBe(true);
    expect(isBlockedLocally('chutiya shot')).toBe(true);
  });

  it('falls back to local filter when LLM throws or times out', async () => {
    const brokenLlm: LlmClient = {
      isConfigured: true,
      provider: 'gemini',
      model: 'mock',
      generateText: async () => {
        throw new Error('timeout');
      },
    };
    expect((await moderateMessage('nice six!', brokenLlm)).blocked).toBe(false);
    expect((await moderateMessage('what a fuck up', brokenLlm)).blocked).toBe(true);
  });

  it('blocks messages flagged by LLM', async () => {
    const blockingLlm: LlmClient = {
      isConfigured: true,
      provider: 'gemini',
      model: 'mock',
      generateText: async () => 'BLOCK',
    };
    expect((await moderateMessage('subtle harassment', blockingLlm)).blocked).toBe(true);
  });
});
