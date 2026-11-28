import * as XLSX from 'xlsx';
import type { ComputedInterGroupGoal, RankedGroupGoal } from '@/lib/scoring';

export interface ExportTableResultBundle {
  tableNumber: number;
  tableName: string;
  rankedGoals: RankedGroupGoal[];
  maxPointsPerVote: number;
}

export interface ExportVoteTransparencyRow {
  tableName: string;
  goalTitle: string;
  voterName: string;
  rankPosition: number;
  points: number;
}

export interface ExportVisiblePersonalGoalRow {
  tableName: string;
  unifiedGoalTitle: string;
  authorName: string;
  content: string;
  boxState: string;
}

export function exportEventResultsToExcel(params: {
  eventTitle: string;
  organizationName: string;
  eventDate: string;
  interGroupGoals: ComputedInterGroupGoal[];
  tableResults: ExportTableResultBundle[];
  voteTransparency: ExportVoteTransparencyRow[];
  visiblePersonalGoals: ExportVisiblePersonalGoalRow[];
}): void {
  const wb = XLSX.utils.book_new();
  wb.Workbook = { Views: [{ RTL: true }] };

  // גיליון 1: יעדים אחודים סופיים (שלב 4)
  const sheet1Rows = params.interGroupGoals.map((ig, index) => ({
    'מספר סידורי': index + 1,
    'כותרת היעד האחוד': ig.title,
    'שולחנות תומכים': `${ig.supportingTablesCount} מתוך ${ig.totalEventTablesCount}`,
    'תמיכה מנורמלת (%)': `${ig.normalizedSupportPct}%`,
    'סך נקודות גולמי': ig.rawPointsSum,
    'סך מצביעים': ig.rawVotersSum,
    'שמות השולחנות': ig.tableNames.join(', '),
    'מציעים מקוריים': ig.allAuthors.join(', '),
    'יעדים קבוצתיים מרכיבים': ig.constituents
      .map((c) => `${c.tableName} (${c.pointsEarned} נק׳): ${c.title}`)
      .join(' | '),
  }));
  const ws1 = XLSX.utils.json_to_sheet(
    sheet1Rows.length > 0
      ? sheet1Rows
      : [{ 'הודעה': 'טרם נשמרו יעדים אחודים בין-קבוצתיים בשלב 4' }],
  );
  ws1['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, ws1, 'יעדים אחודים סופיים');

  // גיליון 2: תוצאות השולחנות (שלב 3)
  const sheet2Rows: Record<string, string | number>[] = [];
  for (const bundle of params.tableResults) {
    for (const g of bundle.rankedGoals) {
      const row: Record<string, string | number> = {
        'שולחן': bundle.tableName,
        'דירוג בשולחן': g.rank,
        'עולה לשלב 4': g.advancesToStage4 ? 'כן' : 'לא',
        'כותרת היעד': g.title,
        'סך נקודות': g.totalPoints,
        'מצביעים': g.votersCount,
        'חוזק היעד':
          g.strengthLevel === 'strong'
            ? 'חזק'
            : g.strengthLevel === 'medium'
              ? 'בינוני'
              : 'נמוך',
        'מציעים': g.authors.map((a) => a.name).join(', '),
      };
      for (let pt = bundle.maxPointsPerVote; pt >= 1; pt -= 1) {
        row[`ציון ${pt}`] = g.distribution[pt] ?? 0;
      }
      sheet2Rows.push(row);
    }
  }
  const ws2 = XLSX.utils.json_to_sheet(
    sheet2Rows.length > 0 ? sheet2Rows : [{ 'הודעה': 'אין נתוני הצבעה קבוצתיים' }],
  );
  ws2['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, ws2, 'תוצאות השולחנות');

  // גיליון 3: שקיפות שמית - הצבעות
  const sheet3Rows = params.voteTransparency.map((v) => ({
    'שולחן': v.tableName,
    'שם המצביע': v.voterName,
    'יעד שנבחר': v.goalTitle,
    'מיקום בדירוג': v.rankPosition,
    'נקודות': v.points,
  }));
  const ws3 = XLSX.utils.json_to_sheet(
    sheet3Rows.length > 0 ? sheet3Rows : [{ 'הודעה': 'טרם נרשמו הצבעות' }],
  );
  ws3['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, ws3, 'שקיפות שמית - הצבעות');

  // גיליון 4: ניסוחים מקוריים גלויים (יעדים פרטיים לעולם לא מיוצאים)
  const sheet4Rows = params.visiblePersonalGoals.map((pg) => ({
    'שולחן': pg.tableName,
    'יעד אחוד משויך': pg.unifiedGoalTitle,
    'מציע היעד': pg.authorName,
    'ניסוח מקורי': pg.content,
    'מצב': pg.boxState === 'unified' ? 'מאוחד' : 'בהצעה לאיחוד',
  }));
  const ws4 = XLSX.utils.json_to_sheet(
    sheet4Rows.length > 0 ? sheet4Rows : [{ 'הודעה': 'אין ניסוחים גלויים' }],
  );
  ws4['!views'] = [{ rightToLeft: true }];
  XLSX.utils.book_append_sheet(wb, ws4, 'ניסוחים מקוריים גלויים');

  const safeTitle = params.eventTitle.replace(/[/\\?%*:|"<>]/g, '-').trim() || 'אירוע';
  XLSX.writeFile(wb, `תוצאות_${safeTitle}_${params.eventDate}.xlsx`);
}
