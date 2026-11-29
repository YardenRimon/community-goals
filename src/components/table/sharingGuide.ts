interface SharingState {
  hasProposal: boolean;
  needsWriting: boolean;
  readyToVote: boolean;
  isFacilitator: boolean;
  openRound: boolean;
  presenterName: string | null;
  actingTurn: boolean;
  actingForAnother: boolean;
  presenterNeedsHelp: boolean;
  canShareGoal: boolean;
}

/** The same live round needs different instructions on the presenter's and facilitator's phones. */
export function getSharingGuide(state: SharingState) {
  if (state.hasProposal) {
    return {
      title: 'מנסחים יעד משותף',
      instruction: state.isFacilitator
        ? 'בודקים למי יש יעד דומה ובוחרים יחד את הנוסח שיישמר להצבעה.'
        : 'יש לך יעד דומה? אפשר לצרף אותו להצעה הפתוחה.',
    };
  }
  if (state.readyToVote) {
    return {
      title: 'היעדים מוכנים להצבעה',
      instruction: state.isFacilitator
        ? 'כל היעדים שותפו. אפשר להזמין את השולחן לדרג אותם.'
        : 'ההצבעה תיפתח כשהמנחה יעביר את השולחן לשלב הבא.',
    };
  }
  if (state.needsWriting) {
    return {
      title: 'עדיין אין יעדים לשיתוף',
      instruction: state.isFacilitator ? 'חוזרים לכתיבה כדי להוסיף יעד ראשון.' : 'ממתינים שהמנחה יפתח שוב את שלב הכתיבה.',
    };
  }
  if (!state.presenterName) {
    return { title: 'ממתינים להצטרפות לשולחן', instruction: 'אפשר להצטרף באמצעות קוד השולחן.' };
  }
  const shareInstruction = 'בוחרים יעד אחד מהרשימה ומשתפים אותו עם השולחן.';
  if (state.openRound) {
    return {
      title: 'סבב פתוח לכולם',
      instruction: state.canShareGoal ? shareInstruction : 'כל משתתף יכול לשתף יעד מהטלפון שלו.',
    };
  }
  if (state.actingTurn && !state.actingForAnother) {
    return state.canShareGoal
      ? { title: 'בוחרים יעד לשיתוף', instruction: shareInstruction }
      : { title: 'התור שלך הסתיים', instruction: 'אפשר להעביר את התור למשתתף הבא.' };
  }
  const title = `התור של ${state.presenterName}`;
  if (state.actingTurn) {
    return { title, instruction: state.canShareGoal ? shareInstruction : 'אפשר להעביר את התור למשתתף הבא.' };
  }
  if (state.isFacilitator) {
    return {
      title,
      instruction: state.presenterNeedsHelp
        ? 'אפשר להציג יעד בשם המשתתף או להעביר את התור.'
        : 'מזמינים את המשתתף לשתף יעד אחד מהטלפון.',
    };
  }
  return { title, instruction: 'היעד יופיע כאן ברגע שישותף.' };
}
