import { describe, it, expect } from 'vitest';
import type { BallEvent } from '@krikbuzz/shared';
import { templateCommentary, generateCommentaryLine } from './commentary.js';
import { keywordIntent, runMatchQuery, isFactChecked } from './ask.js';
import type { LlmClient } from './llm/index.js';

function makeBall(overrides: Partial<BallEvent> = {}): BallEvent {
  return {
    matchId: 'demo',
    seq: 1,
    cycle: 1,
    innings: 1,
    over: 2,
    ballInOver: 3,
    batter: 'Arjun Kulkarni',
    nonStriker: 'Rohan Deshmukh',
    bowler: 'Ishaan Sen',
    runs: 0,
    extras: { runs: 0 },
    isLegal: true,
    isWicket: false,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

describe('commentary', () => {
  it('produces template commentary for every ball outcome', () => {
    expect(templateCommentary(makeBall({ runs: 0 }))).toContain('Dot ball');
    expect(templateCommentary(makeBall({ runs: 1 }))).toContain('1 run');
    expect(templateCommentary(makeBall({ runs: 4 }))).toContain('FOUR');
    expect(templateCommentary(makeBall({ runs: 6 }))).toContain('SIX');
    expect(templateCommentary(makeBall({ extras: { type: 'wd', runs: 1 }, isLegal: false }))).toContain('Wide');
    expect(templateCommentary(makeBall({ extras: { type: 'nb', runs: 1 }, runs: 1, isLegal: false }))).toContain('No-ball');
    expect(templateCommentary(makeBall({ isWicket: true, wicketKind: 'caught' }))).toContain('WICKET');
  });

  it('falls back to template when LLM fails', async () => {
    const broken: LlmClient = {
      isConfigured: true,
      provider: 'gemini',
      model: 'mock',
      generateText: async () => {
        throw new Error('quota exceeded');
      },
    };
    const line = await generateCommentaryLine(makeBall({ runs: 4 }), broken);
    expect(line).toContain('FOUR');
  });
});

describe('Ask the match', () => {
  it('maps questions to fixed intents and unknown otherwise', () => {
    expect(keywordIntent('Who is the top scorer?')).toBe('top_scorer');
    expect(keywordIntent('Show bowler figures')).toBe('bowler_figures');
    expect(keywordIntent('What is the score?')).toBe('score');
    expect(keywordIntent('Current run rate please')).toBe('run_rate');
    expect(keywordIntent('What happened last over?')).toBe('last_over');
    expect(keywordIntent('How many boundaries?')).toBe('boundaries');
    expect(keywordIntent('How many wickets fell?')).toBe('wickets');
    expect(keywordIntent('Current partnership?')).toBe('partnership');
    expect(keywordIntent('Who won the 1983 World Cup?')).toBe('unknown');
  });

  it('rejects rephrased answers containing hallucinated numbers or unrelated players', () => {
    const balls = [
      makeBall({ seq: 1, batter: 'Arjun Kulkarni', nonStriker: 'Rohan Deshmukh', runs: 6 }),
      makeBall({ seq: 2, batter: 'Arjun Kulkarni', nonStriker: 'Rohan Deshmukh', runs: 4 }),
    ];
    const fact = runMatchQuery('top_scorer', balls, {
      battingTeam: 'DEC',
      bowlingTeam: 'MAL',
      innings: 1,
    })!;

    // Good rephrase using only facts
    expect(isFactChecked('Arjun Kulkarni leads with 10 runs from 2 balls.', fact, fact.allowedPlayers)).toBe(true);
    // Bad: hallucinated number 15
    expect(isFactChecked('Arjun Kulkarni leads with 15 runs from 2 balls.', fact, fact.allowedPlayers)).toBe(false);
    // Bad: mentions Rohan Deshmukh who is not in the top_scorer fact
    expect(isFactChecked('Rohan Deshmukh leads with 10 runs from 2 balls.', fact, fact.allowedPlayers)).toBe(false);
  });
});
