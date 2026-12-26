import type {
  BallRecord,
  BattingStat,
  BowlingStat,
  ExtrasBreakdown,
  FallOfWicket,
  InningsScoreboard,
  OverSummary,
  PredictionBucket,
} from '../types/cricket.ts';

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const rem = legalBalls % 6;
  return `${completedOvers}.${rem}`;
}

export function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

export function runsToBucket(runs: number): PredictionBucket {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

export function scorePrediction(
  predicted: PredictionBucket,
  actualRuns: number,
): { actualBucket: PredictionBucket; points: number; outcome: 'exact' | 'adjacent' | 'miss' } {
  const actualBucket = runsToBucket(actualRuns);
  if (predicted === actualBucket) {
    return { actualBucket, points: 10, outcome: 'exact' };
  }
  const order: PredictionBucket[] = ['0-5', '6-10', '11+'];
  const diff = Math.abs(order.indexOf(predicted) - order.indexOf(actualBucket));
  if (diff === 1) {
    return { actualBucket, points: 3, outcome: 'adjacent' };
  }
  return { actualBucket, points: 0, outcome: 'miss' };
}

export interface InningsMetaInput {
  inningsNumber: number;
  battingTeam: string;
  bowlingTeam: string;
  target: number | null;
  status: 'in_progress' | 'completed';
}

export function computeInningsScoreboard(
  meta: InningsMetaInput,
  inningsBalls: BallRecord[],
  oversLimit: number,
  rosterBattingOrder: string[] = [],
): InningsScoreboard {
  const ordered = [...inningsBalls].sort((a, b) => a.seq - b.seq);

  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras: ExtrasBreakdown = {
    total: 0,
    wides: 0,
    noBalls: 0,
    byes: 0,
    legByes: 0,
  };

  const batterMap = new Map<
    string,
    {
      name: string;
      runs: number;
      balls: number;
      fours: number;
      sixes: number;
      isOut: boolean;
      dismissal: string;
      orderSeen: number;
    }
  >();
  let batterSeenCounter = 0;

  const ensureBatter = (name: string) => {
    let b = batterMap.get(name);
    if (!b) {
      b = {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        isOut: false,
        dismissal: 'not out',
        orderSeen: batterSeenCounter++,
      };
      batterMap.set(name, b);
    }
    return b;
  };

  const bowlerMap = new Map<
    string,
    {
      name: string;
      legalBalls: number;
      runsConceded: number;
      wickets: number;
      wides: number;
      noBalls: number;
      maidens: number;
    }
  >();

  const ensureBowler = (name: string) => {
    let bw = bowlerMap.get(name);
    if (!bw) {
      bw = {
        name,
        legalBalls: 0,
        runsConceded: 0,
        wickets: 0,
        wides: 0,
        noBalls: 0,
        maidens: 0,
      };
      bowlerMap.set(name, bw);
    }
    return bw;
  };

  const fallOfWickets: FallOfWicket[] = [];
  const overMap = new Map<
    number,
    {
      overNumber: number;
      runs: number;
      wickets: number;
      legalBalls: number;
      bowlerName: string;
      events: string[];
      bowlerRuns: number;
      endCumulative: number;
    }
  >();

  let lastStriker = rosterBattingOrder[0] ?? '';
  let lastNonStriker = rosterBattingOrder[1] ?? '';
  let lastBowler = '';

  for (const ball of ordered) {
    runs += ball.totalRuns;
    if (ball.legalBall) {
      legalBalls += 1;
    }

    // Extras breakdown
    if (ball.extras > 0) {
      extras.total += ball.extras;
      if (ball.extraType === 'wide') extras.wides += ball.extras;
      else if (ball.extraType === 'noball') extras.noBalls += ball.extras;
      else if (ball.extraType === 'bye') extras.byes += ball.extras;
      else if (ball.extraType === 'legbye') extras.legByes += ball.extras;
    }

    // Batting stats
    const striker = ensureBatter(ball.batterName);
    ensureBatter(ball.nonStrikerName);
    striker.runs += ball.runsOffBat;
    if (ball.extraType !== 'wide') {
      striker.balls += 1;
    }
    if (ball.isFour) striker.fours += 1;
    if (ball.isSix) striker.sixes += 1;

    // Bowling stats
    const bowler = ensureBowler(ball.bowlerName);
    if (ball.legalBall) bowler.legalBalls += 1;
    if (ball.extraType === 'wide') {
      bowler.wides += ball.extras;
      bowler.runsConceded += ball.extras;
    } else if (ball.extraType === 'noball') {
      bowler.noBalls += 1;
      bowler.runsConceded += ball.runsOffBat + ball.extras;
    } else if (ball.extraType === 'bye' || ball.extraType === 'legbye') {
      // Byes and leg-byes are not charged against the bowler.
    } else {
      bowler.runsConceded += ball.runsOffBat;
    }

    // Over tracking
    let ov = overMap.get(ball.overNumber);
    if (!ov) {
      ov = {
        overNumber: ball.overNumber,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        bowlerName: ball.bowlerName,
        events: [],
        bowlerRuns: 0,
        endCumulative: 0,
      };
      overMap.set(ball.overNumber, ov);
    }
    ov.runs += ball.totalRuns;
    if (ball.legalBall) ov.legalBalls += 1;
    if (ball.extraType !== 'bye' && ball.extraType !== 'legbye') {
      ov.bowlerRuns += ball.totalRuns;
    }
    ov.events.push(ball.eventLabel);
    ov.endCumulative = runs;

    // Wickets
    if (ball.isWicket) {
      wickets += 1;
      ov.wickets += 1;
      const outName = ball.dismissedPlayer || ball.batterName;
      const outBatter = ensureBatter(outName);
      outBatter.isOut = true;
      const wType = ball.wicketType || 'caught';
      outBatter.dismissal =
        wType === 'bowled'
          ? `b ${ball.bowlerName}`
          : wType === 'lbw'
            ? `lbw b ${ball.bowlerName}`
            : wType === 'run out'
              ? 'run out'
              : wType === 'stumped'
                ? `st wk b ${ball.bowlerName}`
                : `c fielder b ${ball.bowlerName}`;

      if (wType !== 'run out') {
        bowler.wickets += 1;
      }

      fallOfWickets.push({
        wicketNumber: wickets,
        runs,
        overs: formatOvers(legalBalls),
        player: outName,
        bowler: ball.bowlerName,
        wicketType: wType,
      });
    }

    lastStriker = ball.batterName;
    lastNonStriker = ball.nonStrikerName;
    lastBowler = ball.bowlerName;
  }

  // Maidens from completed overs
  for (const ov of overMap.values()) {
    if (ov.legalBalls === 6 && ov.bowlerRuns === 0) {
      const bw = bowlerMap.get(ov.bowlerName);
      if (bw) bw.maidens += 1;
    }
  }

  const batting: BattingStat[] = Array.from(batterMap.values())
    .sort((a, b) => a.orderSeen - b.orderSeen)
    .map((b) => ({
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      strikeRate: b.balls > 0 ? round2((b.runs / b.balls) * 100) : 0,
      isOut: b.isOut,
      dismissal: b.dismissal,
      isOnStrike: !b.isOut && b.name === lastStriker && meta.status === 'in_progress',
      isNonStriker: !b.isOut && b.name === lastNonStriker && meta.status === 'in_progress',
    }));

  // Determine active crease pair if last ball was a wicket or over ended
  const lastBall = ordered[ordered.length - 1];
  let activeStrikerName = lastStriker;
  let activeNonStrikerName = lastNonStriker;
  if (lastBall && meta.status === 'in_progress') {
    let s = lastBall.batterName;
    let ns = lastBall.nonStrikerName;
    if (lastBall.isWicket) {
      const outName = lastBall.dismissedPlayer || lastBall.batterName;
      const usedSet = new Set(batterMap.keys());
      const nextBat = rosterBattingOrder.find((n) => !usedSet.has(n));
      if (outName === s) {
        s = nextBat || s;
      } else if (outName === ns) {
        ns = nextBat || ns;
      }
    } else if (lastBall.runsOffBat % 2 === 1) {
      [s, ns] = [ns, s];
    }
    if (lastBall.legalBall && lastBall.ballInOver === 6) {
      [s, ns] = [ns, s];
    }
    activeStrikerName = s;
    activeNonStrikerName = ns;
  }

  const finalBatting = batting.map((b) => ({
    ...b,
    isOnStrike: meta.status === 'in_progress' && !b.isOut && b.name === activeStrikerName,
    isNonStriker: meta.status === 'in_progress' && !b.isOut && b.name === activeNonStrikerName,
  }));

  const strikerStat =
    finalBatting.find((b) => b.isOnStrike) ??
    (meta.status === 'in_progress' && activeStrikerName
      ? {
          name: activeStrikerName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          strikeRate: 0,
          isOut: false,
          dismissal: 'not out',
          isOnStrike: true,
          isNonStriker: false,
        }
      : null);

  const nonStrikerStat =
    finalBatting.find((b) => b.isNonStriker) ??
    (meta.status === 'in_progress' && activeNonStrikerName && activeNonStrikerName !== activeStrikerName
      ? {
          name: activeNonStrikerName,
          runs: 0,
          balls: 0,
          fours: 0,
          sixes: 0,
          strikeRate: 0,
          isOut: false,
          dismissal: 'not out',
          isOnStrike: false,
          isNonStriker: true,
        }
      : null);

  const bowling: BowlingStat[] = Array.from(bowlerMap.values()).map((bw) => ({
    name: bw.name,
    legalBalls: bw.legalBalls,
    overs: formatOvers(bw.legalBalls),
    maidens: bw.maidens,
    runsConceded: bw.runsConceded,
    wickets: bw.wickets,
    economy: bw.legalBalls > 0 ? round2((bw.runsConceded / bw.legalBalls) * 6) : 0,
    wides: bw.wides,
    noBalls: bw.noBalls,
    isCurrentBowler: meta.status === 'in_progress' && bw.name === lastBowler,
  }));

  const runRate = legalBalls > 0 ? round2((runs / legalBalls) * 6) : 0;

  let requiredRunRate: number | null = null;
  if (meta.target !== null) {
    const remainingRuns = Math.max(0, meta.target - runs);
    const remainingBalls = Math.max(0, oversLimit * 6 - legalBalls);
    if (remainingRuns === 0) requiredRunRate = 0;
    else if (remainingBalls > 0) requiredRunRate = round2((remainingRuns / remainingBalls) * 6);
    else requiredRunRate = null;
  }

  const overSummaries: OverSummary[] = Array.from(overMap.values())
    .sort((a, b) => a.overNumber - b.overNumber)
    .map((ov) => ({
      inningsNumber: meta.inningsNumber,
      overNumber: ov.overNumber,
      displayOver: ov.overNumber + 1,
      runs: ov.runs,
      wickets: ov.wickets,
      legalBalls: ov.legalBalls,
      completed: ov.legalBalls >= 6,
      cumulativeRuns: ov.endCumulative,
      runRate: round2((ov.endCumulative / Math.max(1, ov.overNumber * 6 + ov.legalBalls)) * 6),
      events: ov.events,
      bowlerName: ov.bowlerName,
    }));

  const currentOverNumber = ordered.length > 0 ? Math.floor(legalBalls / 6) : 0;
  const currentOverBalls =
    meta.status === 'in_progress'
      ? ordered.filter((b) => b.overNumber === currentOverNumber)
      : [];

  return {
    inningsNumber: meta.inningsNumber,
    battingTeam: meta.battingTeam,
    bowlingTeam: meta.bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    target: meta.target,
    requiredRunRate,
    extras,
    batting: finalBatting,
    bowling,
    fallOfWickets,
    overSummaries,
    currentOverBalls,
    striker: strikerStat,
    nonStriker: nonStrikerStat,
    currentBowler: bowling.find((bw) => bw.isCurrentBowler) ?? bowling[bowling.length - 1] ?? null,
    status: meta.status,
  };
}
