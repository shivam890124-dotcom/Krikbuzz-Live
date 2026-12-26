import { GoogleGenAI } from '@google/genai';
import type { AskMatchResponse, BallRecord, InningsScoreboard, MatchRecord } from '../types/cricket.ts';

const GEMINI_MODEL = 'gemini-helium';

let cachedClient: GoogleGenAI | null = null;
let geminiCooldownUntil = 0;
let lastCooldownLogAt = 0;

function isRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('429') ||
    msg.includes('Rate limit exceeded') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota')
  );
}

function handleGeminiError(context: string, error: unknown): void {
  const msg = error instanceof Error ? error.message : String(error);
  if (isRateLimitError(error)) {
    const now = Date.now();
    // Pause outbound Gemini calls for 15 minutes so an automated simulator
    // does not spam requests or logs, while still recovering automatically
    // if the user upgrades their API key or quota resets.
    geminiCooldownUntil = now + 15 * 60 * 1000;
    if (now - lastCooldownLogAt > 15 * 60 * 1000) {
      lastCooldownLogAt = now;
      console.warn(
        `[${context}] Gemini rate limit reached; using verified fallback for 15 minutes.`,
      );
    }
    return;
  }
  console.warn(`[${context}] Gemini unavailable (using fallback):`, msg);
}

function getAiClient(): GoogleGenAI | null {
  if (Date.now() < geminiCooldownUntil) {
    return null;
  }
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey.trim().length < 10) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function generateFallbackCommentary(ball: {
  overNumber: number;
  ballInOver: number;
  batterName: string;
  bowlerName: string;
  runsOffBat: number;
  extras: number;
  extraType: string | null;
  totalRuns: number;
  isWicket: boolean;
  wicketType: string | null;
  dismissedPlayer: string | null;
  eventLabel: string;
  scoreAfter: string;
}): string {
  const overLabel = `${ball.overNumber}.${ball.ballInOver}`;
  const variant = (ball.overNumber * 6 + ball.ballInOver) % 3;

  if (ball.isWicket) {
    const out = ball.dismissedPlayer || ball.batterName;
    const type = ball.wicketType || 'caught';
    const lines = [
      `${overLabel} — WICKET! ${out} dismissed (${type}) off ${ball.bowlerName}. Score: ${ball.scoreAfter}.`,
      `${overLabel} — Breakthrough! ${ball.bowlerName} gets ${out} (${type}). Total moves to ${ball.scoreAfter}.`,
      `${overLabel} — OUT! ${out} has to walk back (${type}) to ${ball.bowlerName}. Score: ${ball.scoreAfter}.`,
    ];
    return lines[variant];
  }
  if (ball.extraType === 'wide') {
    return `${overLabel} — Wide from ${ball.bowlerName}, ${ball.extras} extra added. Score: ${ball.scoreAfter}.`;
  }
  if (ball.extraType === 'noball') {
    return `${overLabel} — No ball from ${ball.bowlerName}! ${ball.runsOffBat} off the bat plus extra (${ball.totalRuns} total). Score: ${ball.scoreAfter}.`;
  }
  if (ball.extraType === 'legbye') {
    return `${overLabel} — Leg bye off ${ball.batterName}'s pads, ${ball.extras} run taken. Score: ${ball.scoreAfter}.`;
  }
  if (ball.extraType === 'bye') {
    return `${overLabel} — Bye sneaked past the keeper, ${ball.extras} run added. Score: ${ball.scoreAfter}.`;
  }
  if (ball.runsOffBat === 6) {
    const lines = [
      `${overLabel} — SIX! ${ball.batterName} launches ${ball.bowlerName} clean over the ropes. Score: ${ball.scoreAfter}.`,
      `${overLabel} — Massive hit! ${ball.batterName} dispatches ${ball.bowlerName} for six. Score: ${ball.scoreAfter}.`,
      `${overLabel} — All the way for six! ${ball.batterName} clears the boundary off ${ball.bowlerName}. Score: ${ball.scoreAfter}.`,
    ];
    return lines[variant];
  }
  if (ball.runsOffBat === 4) {
    const lines = [
      `${overLabel} — FOUR! Crisp stroke by ${ball.batterName} off ${ball.bowlerName} races to the fence. Score: ${ball.scoreAfter}.`,
      `${overLabel} — Boundary! ${ball.batterName} finds the gap off ${ball.bowlerName} for four. Score: ${ball.scoreAfter}.`,
      `${overLabel} — Four runs! Clean timing from ${ball.batterName} against ${ball.bowlerName}. Score: ${ball.scoreAfter}.`,
    ];
    return lines[variant];
  }
  if (ball.runsOffBat === 0) {
    const lines = [
      `${overLabel} — Dot ball. ${ball.bowlerName} keeps ${ball.batterName} quiet at ${ball.scoreAfter}.`,
      `${overLabel} — Tight delivery from ${ball.bowlerName}, no run taken by ${ball.batterName}. Score: ${ball.scoreAfter}.`,
      `${overLabel} — Defended solidly by ${ball.batterName} off ${ball.bowlerName}. Score: ${ball.scoreAfter}.`,
    ];
    return lines[variant];
  }
  if (ball.runsOffBat === 1) {
    const lines = [
      `${overLabel} — Single taken by ${ball.batterName} off ${ball.bowlerName}, rotating the strike. Score: ${ball.scoreAfter}.`,
      `${overLabel} — ${ball.batterName} works ${ball.bowlerName} away for a quick single. Score: ${ball.scoreAfter}.`,
      `${overLabel} — One run added as ${ball.batterName} keeps the scoreboard ticking. Score: ${ball.scoreAfter}.`,
    ];
    return lines[variant];
  }
  return `${overLabel} — ${ball.runsOffBat} runs! Good running from ${ball.batterName} off ${ball.bowlerName}. Score: ${ball.scoreAfter}.`;
}

export async function generateAiCommentary(input: {
  ball: BallRecord;
  scoreAfter: string;
  battingTeam: string;
}): Promise<{ commentary: string; source: 'gemini' | 'fallback' }> {
  const { ball, scoreAfter, battingTeam } = input;
  const fallback = generateFallbackCommentary({
    overNumber: ball.overNumber,
    ballInOver: ball.ballInOver,
    batterName: ball.batterName,
    bowlerName: ball.bowlerName,
    runsOffBat: ball.runsOffBat,
    extras: ball.extras,
    extraType: ball.extraType,
    totalRuns: ball.totalRuns,
    isWicket: ball.isWicket,
    wicketType: ball.wicketType,
    dismissedPlayer: ball.dismissedPlayer,
    eventLabel: ball.eventLabel,
    scoreAfter,
  });

  const ai = getAiClient();
  if (!ai) {
    return { commentary: fallback, source: 'fallback' };
  }

  try {
    const facts = JSON.stringify({
      over: `${ball.overNumber}.${ball.ballInOver}`,
      battingTeam,
      batter: ball.batterName,
      bowler: ball.bowlerName,
      event: ball.eventLabel,
      runsOffBat: ball.runsOffBat,
      extras: ball.extras,
      extraType: ball.extraType,
      totalRunsOnBall: ball.totalRuns,
      isWicket: ball.isWicket,
      wicketType: ball.wicketType,
      dismissedPlayer: ball.dismissedPlayer,
      scoreAfter,
    });

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a crisp TV cricket commentator. Write exactly one short, exciting commentary sentence (max 22 words) describing ONLY the supplied delivery JSON facts. Never invent any player stats, shot distances, speeds, weather, or records not present in the JSON.',
      input: `Delivery data: ${facts}`,
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });

    const text = interaction.output_text?.trim();
    if (text && text.length > 8 && text.length < 240) {
      return { commentary: text.replace(/^["']|["']$/g, ''), source: 'gemini' };
    }
    return { commentary: fallback, source: 'fallback' };
  } catch (error) {
    handleGeminiError('Gemini commentary', error);
    return { commentary: fallback, source: 'fallback' };
  }
}

// Fast local profanity / abuse safety check before calling Gemini.
const BLOCKED_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  { regex: /\b(kill yourself|kys|go die|i will kill|murder you|bomb threat)\b/i, reason: 'Violent threat or self-harm encouragement.' },
  { regex: /\b(fuck|fucking|motherfucker|shithead|asshole|bitch|bastard|dickhead|cunt|slut|whore)\b/i, reason: 'Abusive profanity is not permitted in fan chat.' },
  { regex: /\b(nigger|faggot|retard|spic|chink|kike)\b/i, reason: 'Hate speech or slur detected.' },
  { regex: /\b(scam link|free crypto|click here for money|whatsapp \+\d{8,})\b/i, reason: 'Spam or suspicious promotional content.' },
];

export async function moderateChatMessage(message: string): Promise<{
  allowed: boolean;
  reason: string;
  source: 'gemini' | 'rule_engine';
}> {
  const trimmed = message.trim();
  for (const rule of BLOCKED_PATTERNS) {
    if (rule.regex.test(trimmed)) {
      return { allowed: false, reason: rule.reason, source: 'rule_engine' };
    }
  }

  const ai = getAiClient();
  if (!ai) {
    return { allowed: true, reason: 'Passed local safety checks.', source: 'rule_engine' };
  }

  try {
    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are a strict live sports fan chat moderator. Allow enthusiastic cricket banter, friendly rivalry, excitement, and emojis. Block hate speech, slurs, harassment, violent threats, explicit sexual content, personal attacks, doxxing, or spam. Return JSON only.',
      input: `Moderate this fan chat message: ${JSON.stringify(trimmed)}`,
      generation_config: { thinking_level: 'minimal' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            allowed: { type: 'boolean' },
            reason: { type: 'string' },
          },
          required: ['allowed', 'reason'],
        },
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (!raw) {
      return { allowed: true, reason: 'Approved.', source: 'rule_engine' };
    }
    const parsed = JSON.parse(raw) as { allowed?: boolean; reason?: string };
    return {
      allowed: Boolean(parsed.allowed),
      reason: parsed.reason ? String(parsed.reason).slice(0, 180) : 'Moderated by safety filter.',
      source: 'gemini',
    };
  } catch (error) {
    handleGeminiError('Gemini moderation', error);
    return { allowed: true, reason: 'Passed local safety checks.', source: 'rule_engine' };
  }
}

export async function answerMatchQuestion(input: {
  question: string;
  match: MatchRecord;
  inningsList: InningsScoreboard[];
  activeInnings: InningsScoreboard | null;
}): Promise<AskMatchResponse> {
  const { question, match, inningsList, activeInnings } = input;
  const q = question.trim();
  const qLower = q.toLowerCase();

  // Compute strictly verified facts from DB-derived scoreboard
  const current = activeInnings ?? inningsList[inningsList.length - 1] ?? null;

  const allBatters = inningsList.flatMap((inn) =>
    inn.batting.map((b) => ({ ...b, team: inn.battingTeam, inningsNumber: inn.inningsNumber })),
  );
  const topScorer = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;

  const allBowlers = inningsList.flatMap((inn) =>
    inn.bowling.map((bw) => ({ ...bw, team: inn.bowlingTeam, inningsNumber: inn.inningsNumber })),
  );
  const topBowler =
    [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded)[0] ?? null;

  const completedOvers = current ? current.overSummaries.filter((o) => o.completed) : [];
  const lastOver = completedOvers[completedOvers.length - 1] ?? current?.overSummaries[current.overSummaries.length - 1] ?? null;

  const verifiedFacts: Array<{ label: string; value: string }> = [
    { label: 'Match', value: `${match.teamA} vs ${match.teamB}` },
    { label: 'Venue', value: match.venue },
    { label: 'Status', value: match.status.toUpperCase() },
  ];

  if (current) {
    verifiedFacts.push(
      { label: 'Current Score', value: `${current.battingTeam} ${current.runs}/${current.wickets} (${current.overs} ov)` },
      { label: 'Run Rate', value: current.runRate.toFixed(2) },
      { label: 'Extras', value: `${current.extras.total} (wd ${current.extras.wides}, nb ${current.extras.noBalls}, b ${current.extras.byes}, lb ${current.extras.legByes})` },
    );
    if (current.target !== null) {
      verifiedFacts.push({ label: 'Target', value: String(current.target) });
    }
  }
  if (topScorer && topScorer.runs > 0) {
    verifiedFacts.push({
      label: 'Top Scorer',
      value: `${topScorer.name} (${topScorer.runs} off ${topScorer.balls} balls, ${topScorer.fours}x4, ${topScorer.sixes}x6)`,
    });
  }
  if (topBowler && topBowler.legalBalls > 0) {
    verifiedFacts.push({
      label: 'Leading Bowler',
      value: `${topBowler.name} (${topBowler.wickets}/${topBowler.runsConceded} in ${topBowler.overs} ov)`,
    });
  }
  if (lastOver) {
    verifiedFacts.push({
      label: `Over ${lastOver.displayOver}`,
      value: `${lastOver.runs} runs, ${lastOver.wickets} wkts (${lastOver.events.join(' ')})`,
    });
  }

  // Deterministic refusal check for clearly out-of-scope / unanswerable questions
  const unanswerablePatterns = [
    /\b(weather|rain|temperature|forecast|humidity)\b/i,
    /\b(salary|net worth|age|wife|girlfriend|birthday|height|instagram|contract value)\b/i,
    /\b(who will win|predict the winner|betting odds|fixed match|pitch report tomorrow)\b/i,
    /\b(world cup 19|2011|2019|2023|ipl history|president|stock price|recipe|capital of)\b/i,
  ];
  if (unanswerablePatterns.some((p) => p.test(qLower))) {
    return {
      question: q,
      answer:
        "I can only answer questions using verified live statistics from this match's database. That detail isn't recorded in the current match scorecard or delivery log.",
      grounded: true,
      refused: true,
      source: 'verified_fallback',
      verifiedFacts,
    };
  }

  // Build deterministic grounded fallback answer directly from computed numbers
  const buildFallbackAnswer = (): { answer: string; refused: boolean } => {
    if (!current) {
      return {
        answer: 'No deliveries have been recorded yet for this match.',
        refused: false,
      };
    }
    if (qLower.includes('top scorer') || qLower.includes('most runs') || qLower.includes('highest score')) {
      if (!topScorer || topScorer.runs === 0) {
        return { answer: 'No batter has scored any runs yet in this match.', refused: false };
      }
      return {
        answer: `${topScorer.name} (${topScorer.team}) is the top scorer with ${topScorer.runs} runs off ${topScorer.balls} balls, including ${topScorer.fours} fours and ${topScorer.sixes} sixes (strike rate ${topScorer.strikeRate.toFixed(2)}).`,
        refused: false,
      };
    }
    if (qLower.includes('most wickets') || qLower.includes('top bowler') || qLower.includes('best bowler')) {
      if (!topBowler) {
        return { answer: 'No bowling figures have been recorded yet.', refused: false };
      }
      return {
        answer: `${topBowler.name} (${topBowler.team}) leads the bowling attack with ${topBowler.wickets} wicket${topBowler.wickets === 1 ? '' : 's'} for ${topBowler.runsConceded} runs in ${topBowler.overs} overs (economy ${topBowler.economy.toFixed(2)}).`,
        refused: false,
      };
    }
    if (qLower.includes('last over') || qLower.includes('previous over') || qLower.includes('recent over')) {
      if (!lastOver) {
        return { answer: 'Not enough deliveries have been bowled to summarize an over yet.', refused: false };
      }
      return {
        answer: `In Over ${lastOver.displayOver} bowled by ${lastOver.bowlerName}, ${current.battingTeam} scored ${lastOver.runs} runs and lost ${lastOver.wickets} wicket${lastOver.wickets === 1 ? '' : 's'}. Ball outcomes: ${lastOver.events.join(', ')}.`,
        refused: false,
      };
    }
    if (qLower.includes('wicket')) {
      const totalWkts = inningsList.reduce((acc, i) => acc + i.wickets, 0);
      return {
        answer: `${current.battingTeam} have lost ${current.wickets} wicket${current.wickets === 1 ? '' : 's'} in the current innings (${totalWkts} total wickets fallen in the match).`,
        refused: false,
      };
    }
    if (qLower.includes('extra')) {
      return {
        answer: `${current.battingTeam} have received ${current.extras.total} extras: ${current.extras.wides} wides, ${current.extras.noBalls} no-balls, ${current.extras.byes} byes, and ${current.extras.legByes} leg-byes.`,
        refused: false,
      };
    }
    if (qLower.includes('score') || qLower.includes('rate') || qLower.includes('over')) {
      const targetNote =
        current.target !== null
          ? ` Chasing target ${current.target} (required rate ${current.requiredRunRate?.toFixed(2) ?? 'N/A'}).`
          : '';
      return {
        answer: `${current.battingTeam} are currently ${current.runs}/${current.wickets} after ${current.overs} overs against ${current.bowlingTeam} at a run rate of ${current.runRate.toFixed(2)}.${targetNote}`,
        refused: false,
      };
    }
    return {
      answer: `Based on verified match data: ${current.battingTeam} are ${current.runs}/${current.wickets} (${current.overs} ov, RR ${current.runRate.toFixed(2)}). Top scorer: ${topScorer ? `${topScorer.name} (${topScorer.runs} off ${topScorer.balls})` : 'N/A'}. Leading bowler: ${topBowler ? `${topBowler.name} (${topBowler.wickets}/${topBowler.runsConceded})` : 'N/A'}.`,
      refused: false,
    };
  };

  const ai = getAiClient();
  if (!ai) {
    const fb = buildFallbackAnswer();
    return {
      question: q,
      answer: fb.answer,
      grounded: true,
      refused: fb.refused,
      source: 'verified_fallback',
      verifiedFacts,
    };
  }

  try {
    const payload = {
      match: {
        title: match.title,
        venue: match.venue,
        status: match.status,
        format: match.format,
        oversLimit: match.oversLimit,
        tossInfo: match.tossInfo,
        resultText: match.resultText,
      },
      currentInnings: current
        ? {
            inningsNumber: current.inningsNumber,
            battingTeam: current.battingTeam,
            bowlingTeam: current.bowlingTeam,
            runs: current.runs,
            wickets: current.wickets,
            overs: current.overs,
            legalBalls: current.legalBalls,
            runRate: current.runRate,
            target: current.target,
            requiredRunRate: current.requiredRunRate,
            extras: current.extras,
            striker: current.striker,
            nonStriker: current.nonStriker,
            currentBowler: current.currentBowler,
          }
        : null,
      topScorer: topScorer
        ? {
            name: topScorer.name,
            team: topScorer.team,
            runs: topScorer.runs,
            balls: topScorer.balls,
            fours: topScorer.fours,
            sixes: topScorer.sixes,
            strikeRate: topScorer.strikeRate,
          }
        : null,
      topBowler: topBowler
        ? {
            name: topBowler.name,
            team: topBowler.team,
            wickets: topBowler.wickets,
            runsConceded: topBowler.runsConceded,
            overs: topBowler.overs,
            economy: topBowler.economy,
          }
        : null,
      lastOver,
      battingTable: allBatters.slice(0, 12).map((b) => ({
        name: b.name,
        team: b.team,
        innings: b.inningsNumber,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        isOut: b.isOut,
      })),
      bowlingTable: allBowlers.slice(0, 10).map((bw) => ({
        name: bw.name,
        team: bw.team,
        innings: bw.inningsNumber,
        wickets: bw.wickets,
        runsConceded: bw.runsConceded,
        overs: bw.overs,
        economy: bw.economy,
      })),
    };

    const interaction = await ai.interactions.create({
      model: GEMINI_MODEL,
      system_instruction:
        'You are "Ask the Match", a strictly grounded cricket stats assistant. Answer the user ONLY using the verified JSON statistics provided below. NEVER invent, guess, or extrapolate any number, stat, player history, or outcome not present in the JSON. Keep answers crisp (2-3 sentences max). If the question cannot be answered from the verified JSON, set refused=true and explain briefly that it is not in the live match data.',
      input: `Verified Match Data:\n${JSON.stringify(payload)}\n\nQuestion: ${q}`,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            answer: { type: 'string' },
            refused: { type: 'boolean' },
          },
          required: ['answer', 'refused'],
        },
      },
      store: false,
    });

    const raw = interaction.output_text?.trim();
    if (raw) {
      const parsed = JSON.parse(raw) as { answer?: string; refused?: boolean };
      if (parsed.answer) {
        return {
          question: q,
          answer: parsed.answer,
          grounded: true,
          refused: Boolean(parsed.refused),
          source: 'gemini',
          verifiedFacts,
        };
      }
    }
    const fb = buildFallbackAnswer();
    return {
      question: q,
      answer: fb.answer,
      grounded: true,
      refused: fb.refused,
      source: 'verified_fallback',
      verifiedFacts,
    };
  } catch (error) {
    handleGeminiError('Gemini Ask-the-Match', error);
    const fb = buildFallbackAnswer();
    return {
      question: q,
      answer: fb.answer,
      grounded: true,
      refused: fb.refused,
      source: 'verified_fallback',
      verifiedFacts,
    };
  }
}
