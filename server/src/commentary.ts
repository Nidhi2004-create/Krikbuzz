import type { BallEvent, WsCommentaryMessage } from '@krikbuzz/shared';
import { col, logger } from './db.js';
import type { LlmClient } from './llm/index.js';

export function templateCommentary(ball: BallEvent): string {
  const overLabel = `${ball.over - 1}.${ball.ballInOver}`;
  if (ball.isWicket) {
    return `${overLabel} WICKET! ${ball.bowler} dismisses ${ball.batter} (${ball.wicketKind ?? 'out'}).`;
  }
  if (ball.extras?.type === 'wd') {
    return `${overLabel} Wide from ${ball.bowler} to ${ball.batter}, 1 extra added.`;
  }
  if (ball.extras?.type === 'nb') {
    const total = ball.runs + ball.extras.runs;
    return `${overLabel} No-ball from ${ball.bowler}, ${total} run${total === 1 ? '' : 's'} added.`;
  }
  if (ball.runs === 6) {
    return `${overLabel} SIX! ${ball.batter} clears the rope off ${ball.bowler}.`;
  }
  if (ball.runs === 4) {
    return `${overLabel} FOUR! ${ball.batter} finds the boundary off ${ball.bowler}.`;
  }
  if (ball.runs === 0) {
    return `${overLabel} Dot ball. ${ball.bowler} keeps ${ball.batter} quiet.`;
  }
  return `${overLabel} ${ball.batter} takes ${ball.runs} run${ball.runs === 1 ? '' : 's'} off ${ball.bowler}.`;
}

export async function generateCommentaryLine(ball: BallEvent, llm: LlmClient): Promise<string> {
  if (!llm.isConfigured) {
    return templateCommentary(ball);
  }
  const ballSummary = JSON.stringify({
    over: `${ball.over - 1}.${ball.ballInOver}`,
    batter: ball.batter,
    bowler: ball.bowler,
    runs: ball.runs,
    extra: ball.extras?.type ?? null,
    extraRuns: ball.extras?.runs ?? 0,
    isWicket: ball.isWicket,
    wicketKind: ball.wicketKind ?? null,
  });

  try {
    const line = await llm.generateText({
      system:
        'Write exactly one crisp cricket commentary sentence using ONLY the provided ball JSON fields. Do not invent fielders, stadiums, speeds, or prior match events. Max 20 words.',
      prompt: ballSummary,
      timeoutMs: 2000,
      maxTokens: 45,
    });
    return line.replace(/\s+/g, ' ').trim() || templateCommentary(ball);
  } catch (err) {
    logger.warn({ err, seq: ball.seq }, 'Commentary LLM failed; using template line');
    return templateCommentary(ball);
  }
}

export class CommentaryQueue {
  private queue: BallEvent[] = [];
  private processing = false;

  constructor(
    private llm: LlmClient,
    private onCommentary: (msg: WsCommentaryMessage) => void
  ) {}

  enqueue(ball: BallEvent): void {
    this.queue.push(ball);
    if (!this.processing) {
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    this.processing = true;
    try {
      while (this.queue.length > 0) {
        const ball = this.queue.shift()!;
        const text = await generateCommentaryLine(ball, this.llm);
        try {
          await col('balls').updateOne(
            { matchId: ball.matchId, seq: ball.seq },
            { $set: { commentary: text } }
          );
        } catch (err) {
          logger.warn({ err, seq: ball.seq }, 'Failed to persist commentary line');
        }
        this.onCommentary({
          type: 'commentary',
          matchId: ball.matchId,
          seq: ball.seq,
          text,
        });
      }
    } finally {
      this.processing = false;
    }
  }
}
