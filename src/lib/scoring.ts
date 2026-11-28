import type { GoalStrengthLevel } from '@/components/ui';

export interface VoteRecord {
  voterParticipantId: string;
  voterName: string;
  points: number;
}

export interface ConstituentAuthorRecord {
  participantId: string;
  name: string;
  originalContent: string;
}

export interface RankableGroupGoal {
  id: string;
  tableId: string;
  title: string;
  advancesToStage4: boolean;
  authors: ConstituentAuthorRecord[];
  votes: VoteRecord[];
}

export interface RankedGroupGoal extends RankableGroupGoal {
  rank: number;
  totalPoints: number;
  votersCount: number;
  distribution: Record<number, number>;
  highVotesCount: number;
  highVotesRatioPct: number;
  strengthScore: number;
  strengthLevel: GoalStrengthLevel;
  autoAdvances: boolean;
  isAtTieBoundary: boolean;
}

export interface GroupRankingResult {
  goals: RankedGroupGoal[];
  hasTieAtCutoff: boolean;
  maxPointsPerVote: number;
}

export function rankGroupGoals(
  goals: RankableGroupGoal[],
  options: {
    maxPointsPerVote: number;
    advancingLimit: number;
  },
): GroupRankingResult {
  const maxPts = Math.max(1, options.maxPointsPerVote);
  const highTierThreshold = Math.max(2, maxPts - 1);

  const enriched = goals.map((goal) => {
    const distribution: Record<number, number> = {};
    for (let pt = maxPts; pt >= 1; pt -= 1) {
      distribution[pt] = 0;
    }

    let totalPoints = 0;
    for (const vote of goal.votes) {
      totalPoints += vote.points;
      if (distribution[vote.points] !== undefined) {
        distribution[vote.points] += 1;
      }
    }

    const votersCount = goal.votes.length;
    let highVotesCount = 0;
    let highPoints = 0;
    for (let pt = maxPts; pt >= highTierThreshold; pt -= 1) {
      const cnt = distribution[pt] ?? 0;
      highVotesCount += cnt;
      highPoints += cnt * pt;
    }

    const highVotesRatio = votersCount > 0 ? highVotesCount / votersCount : 0;
    const highPointsRatio = totalPoints > 0 ? highPoints / totalPoints : 0;
    const strengthScore = Math.round(
      totalPoints * (0.5 * highVotesRatio + 0.5 * highPointsRatio),
    );

    return {
      ...goal,
      totalPoints,
      votersCount,
      distribution,
      highVotesCount,
      highVotesRatioPct: Math.round(highVotesRatio * 100),
      strengthScore,
    };
  });

  enriched.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.votersCount !== a.votersCount) return b.votersCount - a.votersCount;
    for (let pt = maxPts; pt >= 1; pt -= 1) {
      const diff = (b.distribution[pt] ?? 0) - (a.distribution[pt] ?? 0);
      if (diff !== 0) return diff;
    }
    return a.title.localeCompare(b.title, 'he');
  });

  const isTieSignatureEqual = (
    a: (typeof enriched)[number],
    b: (typeof enriched)[number],
  ): boolean => {
    if (a.totalPoints !== b.totalPoints || a.votersCount !== b.votersCount) {
      return false;
    }
    for (let pt = maxPts; pt >= 1; pt -= 1) {
      if ((a.distribution[pt] ?? 0) !== (b.distribution[pt] ?? 0)) {
        return false;
      }
    }
    return true;
  };

  const cutoff = Math.max(1, options.advancingLimit);
  const hasTieAtCutoff =
    enriched.length > cutoff &&
    isTieSignatureEqual(enriched[cutoff - 1], enriched[cutoff]);

  const maxStrength = Math.max(...enriched.map((item) => item.strengthScore), 1);

  const ranked: RankedGroupGoal[] = enriched.map((item, idx) => {
    let strengthLevel: GoalStrengthLevel = 'low';
    if (
      item.highVotesCount >= 2 &&
      (item.highVotesRatioPct >= 45 || item.strengthScore >= maxStrength * 0.55)
    ) {
      strengthLevel = 'strong';
    } else if (item.totalPoints > 0 && (item.highVotesCount >= 1 || item.votersCount >= 2)) {
      strengthLevel = 'medium';
    }

    const boundarySample = enriched[cutoff - 1];
    const isAtTieBoundary =
      hasTieAtCutoff && boundarySample !== undefined && isTieSignatureEqual(item, boundarySample);

    return {
      ...item,
      rank: idx + 1,
      strengthLevel,
      autoAdvances: idx < cutoff,
      isAtTieBoundary,
    };
  });

  return {
    goals: ranked,
    hasTieAtCutoff,
    maxPointsPerVote: maxPts,
  };
}

export interface Stage4GroupGoalInput {
  id: string;
  tableId: string;
  tableNumber: number;
  tableName: string;
  title: string;
  interGroupUnifiedGoalId: string | null;
  pointsEarned: number;
  votersCount: number;
  tableVotersTotal: number;
  tableMaxPointsPerGoal: number;
  authors: string[];
}

export interface InterGroupGoalInput {
  id: string;
  title: string;
  manualSortOrder: number | null;
  notes: string | null;
}

export interface ComputedInterGroupGoal extends InterGroupGoalInput {
  constituents: Stage4GroupGoalInput[];
  supportingTablesCount: number;
  totalEventTablesCount: number;
  rawPointsSum: number;
  rawVotersSum: number;
  normalizedSupportPct: number;
  allAuthors: string[];
  tableNames: string[];
}

export function computeInterGroupMetrics(
  interGoals: InterGroupGoalInput[],
  linkedGroupGoals: Stage4GroupGoalInput[],
  totalEventTablesCount: number,
): ComputedInterGroupGoal[] {
  const computed = interGoals.map((ig) => {
    const constituents = linkedGroupGoals.filter(
      (gg) => gg.interGroupUnifiedGoalId === ig.id,
    );
    const uniqueTables = new Map<string, Stage4GroupGoalInput>();
    for (const item of constituents) {
      if (!uniqueTables.has(item.tableId)) {
        uniqueTables.set(item.tableId, item);
      }
    }

    const rawPointsSum = constituents.reduce((sum, item) => sum + item.pointsEarned, 0);
    const rawVotersSum = constituents.reduce((sum, item) => sum + item.votersCount, 0);

    let maxPossibleAcrossTables = 0;
    for (const tableSample of uniqueTables.values()) {
      maxPossibleAcrossTables +=
        tableSample.tableVotersTotal * tableSample.tableMaxPointsPerGoal;
    }

    const normalizedSupportPct =
      maxPossibleAcrossTables > 0
        ? Math.min(100, Math.round((rawPointsSum / maxPossibleAcrossTables) * 100))
        : 0;

    const allAuthors = Array.from(new Set(constituents.flatMap((c) => c.authors)));
    const tableNames = Array.from(
      new Set(
        constituents
          .slice()
          .sort((a, b) => a.tableNumber - b.tableNumber)
          .map((c) => c.tableName),
      ),
    );

    return {
      ...ig,
      constituents,
      supportingTablesCount: uniqueTables.size,
      totalEventTablesCount,
      rawPointsSum,
      rawVotersSum,
      normalizedSupportPct,
      allAuthors,
      tableNames,
    };
  });

  computed.sort((a, b) => {
    if (a.manualSortOrder !== null && b.manualSortOrder !== null) {
      return a.manualSortOrder - b.manualSortOrder;
    }
    if (a.manualSortOrder !== null) return -1;
    if (b.manualSortOrder !== null) return 1;
    if (b.supportingTablesCount !== a.supportingTablesCount) {
      return b.supportingTablesCount - a.supportingTablesCount;
    }
    if (b.normalizedSupportPct !== a.normalizedSupportPct) {
      return b.normalizedSupportPct - a.normalizedSupportPct;
    }
    return b.rawPointsSum - a.rawPointsSum;
  });

  return computed;
}
