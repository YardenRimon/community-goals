import { describe, expect, it } from 'vitest';
import { buildJoinUrl, generateEventCode, generateTableCodes } from '@/lib/codes';
import { computeInterGroupMetrics, rankGroupGoals } from '@/lib/scoring';

describe('Scoring, Normalization & Access Code Helpers', () => {
  it('breaks ties strictly by totalPoints -> votersCount -> 7s -> 6s and flags boundary ties', () => {
    const goals = Array.from({ length: 11 }, (_, idx) => {
      if (idx === 9) {
        return {
          id: 'g-10',
          tableId: 't1',
          title: 'יעד עשירי',
          advancesToStage4: false,
          authors: [],
          votes: [
            { voterParticipantId: 'v1', voterName: 'א', points: 6 },
            { voterParticipantId: 'v2', voterName: 'ב', points: 4 },
          ],
        };
      }
      if (idx === 10) {
        return {
          id: 'g-11',
          tableId: 't1',
          title: 'יעד אחד-עשר בתיקו',
          advancesToStage4: false,
          authors: [],
          votes: [
            { voterParticipantId: 'v1', voterName: 'א', points: 6 },
            { voterParticipantId: 'v2', voterName: 'ב', points: 4 },
          ],
        };
      }
      return {
        id: `g-${idx + 1}`,
        tableId: 't1',
        title: `יעד ${idx + 1}`,
        advancesToStage4: false,
        authors: [],
        votes: [
          { voterParticipantId: 'v1', voterName: 'א', points: 7 },
          { voterParticipantId: 'v2', voterName: 'ב', points: 7 },
        ],
      };
    });

    const result = rankGroupGoals(goals, { maxPointsPerVote: 7, advancingLimit: 10 });
    expect(result.hasTieAtCutoff).toBe(true);
    expect(result.goals[9].isAtTieBoundary).toBe(true);
    expect(result.goals[10].isAtTieBoundary).toBe(true);
    expect(result.goals[9].autoAdvances).toBe(true);
    expect(result.goals[10].autoAdvances).toBe(false);
  });

  it('normalizes Stage 4 support percentage fairly across unequal table sizes', () => {
    const interGoals = [
      { id: 'ig-1', title: 'יעד מוביל משותף', manualSortOrder: null, notes: null },
      { id: 'ig-2', title: 'יעד מקבוצה אחת', manualSortOrder: null, notes: null },
    ];

    const linkedGroupGoals = [
      {
        id: 'gg-1',
        tableId: 't1',
        tableNumber: 1,
        tableName: 'שולחן 1',
        title: 'ניסוח שולחן 1',
        interGroupUnifiedGoalId: 'ig-1',
        pointsEarned: 35,
        votersCount: 5,
        tableVotersTotal: 6, // Max = 6 * 7 = 42
        tableMaxPointsPerGoal: 7,
        authors: ['דני'],
      },
      {
        id: 'gg-2',
        tableId: 't2',
        tableNumber: 2,
        tableName: 'שולחן 2',
        title: 'ניסוח שולחן 2',
        interGroupUnifiedGoalId: 'ig-1',
        pointsEarned: 56,
        votersCount: 8,
        tableVotersTotal: 10, // Max = 10 * 7 = 70
        tableMaxPointsPerGoal: 7,
        authors: ['רותי'],
      },
      {
        id: 'gg-3',
        tableId: 't2',
        tableNumber: 2,
        tableName: 'שולחן 2',
        title: 'יעד רק משולחן 2',
        interGroupUnifiedGoalId: 'ig-2',
        pointsEarned: 49,
        votersCount: 7,
        tableVotersTotal: 10,
        tableMaxPointsPerGoal: 7,
        authors: ['מיכל'],
      },
    ];

    const computed = computeInterGroupMetrics(interGoals, linkedGroupGoals, 4);
    expect(computed[0].id).toBe('ig-1');
    expect(computed[0].supportingTablesCount).toBe(2);
    expect(computed[0].totalEventTablesCount).toBe(4);
    // (35 + 56) / (42 + 70) = 91 / 112 = 81%
    expect(computed[0].normalizedSupportPct).toBe(81);
    expect(computed[1].normalizedSupportPct).toBe(70);
  });

  it('generates clean access codes and HashRouter join URLs', () => {
    const evCode = generateEventCode('EV');
    const mgrCode = generateEventCode('MGR');
    const tblCodes = generateTableCodes(3);

    expect(evCode).toMatch(/^EV-[A-Z2-9]{4}$/);
    expect(mgrCode).toMatch(/^MGR-[A-Z2-9]{4}$/);
    expect(tblCodes.participantJoinCode).toMatch(/^T3-[A-Z2-9]{3}$/);
    expect(tblCodes.facilitatorJoinCode).toMatch(/^F3-[A-Z2-9]{3}$/);

    const url = buildJoinUrl({ token: 'abc123' });
    expect(url).toContain('#/join?token=abc123');
  });
});
