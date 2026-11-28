import * as React from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowDown, ArrowUp, GripVertical, Send } from 'lucide-react';
import {
  Button,
  Card,
  CardContent,
  CompactGoalRow,
  InfoPopover,
  StatusBadge,
} from '@/components/ui';
import type { ConstituentAuthorRecord } from '@/lib/scoring';

export interface VotableGoalItem {
  id: string;
  title: string;
  authors: ConstituentAuthorRecord[];
}

interface SortableBallotItemProps {
  id: string;
  title: string;
  rankIndex: number;
  points: number;
  totalCount: number;
  disabled: boolean;
  onMove: (fromIndex: number, toIndex: number) => void;
}

function SortableBallotItem({
  id,
  title,
  rankIndex,
  points,
  totalCount,
  disabled,
  onMove,
}: SortableBallotItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled,
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-2.5 rounded-xl border bg-surface p-3 ${
        isDragging ? 'border-action-primary opacity-70 shadow-md' : 'border-border-subtle'
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        disabled={disabled}
        className="inline-flex size-11 shrink-0 touch-none cursor-grab items-center justify-center rounded text-ink-secondary hover:bg-panel active:cursor-grabbing"
        aria-label="גרור לשינוי סדר"
      >
        <GripVertical className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
      </button>

      <div className="flex w-12 shrink-0 flex-col items-center rounded-lg bg-action-primary px-2 py-1 text-center text-on-canopy">
        <span className="text-xs font-semibold">מקום {rankIndex + 1}</span>
        <span className="text-xs opacity-90">{points} נק׳</span>
      </div>

      <div className="min-w-0 flex-1 break-words text-[16px] font-medium leading-snug text-ink-primary">
        {title}
      </div>

      <div className="flex shrink-0 flex-col gap-1">
        <button
          type="button"
          disabled={disabled || rankIndex === 0}
          onClick={() => onMove(rankIndex, rankIndex - 1)}
          className="flex size-11 items-center justify-center rounded border border-border-subtle text-ink-secondary hover:bg-page disabled:opacity-30"
          aria-label="העלה מקום בדירוג"
        >
          <ArrowUp className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          disabled={disabled || rankIndex === totalCount - 1}
          onClick={() => onMove(rankIndex, rankIndex + 1)}
          className="flex size-11 items-center justify-center rounded border border-border-subtle text-ink-secondary hover:bg-page disabled:opacity-30"
          aria-label="הורד מקום בדירוג"
        >
          <ArrowDown className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export interface MobileVotingPanelProps {
  goals: VotableGoalItem[];
  requiredVotesCount: number;
  selectedGoalIds: string[];
  onChangeSelectedGoalIds: (ids: string[]) => void;
  onSubmitBallot: (rankedIds: string[]) => Promise<void>;
  votingLocked: boolean;
  submitting: boolean;
  error: string | null;
  hasUnsavedChanges: boolean;
  alreadySubmitted: boolean;
  actingParticipantName: string;
}

export function MobileVotingPanel({
  goals,
  requiredVotesCount,
  selectedGoalIds,
  onChangeSelectedGoalIds,
  onSubmitBallot,
  votingLocked,
  submitting,
  error,
  hasUnsavedChanges,
  alreadySubmitted,
  actingParticipantName,
}: MobileVotingPanelProps) {
  const [subStep, setSubStep] = React.useState<'select' | 'reorder'>('select');
  const [selectionMessage, setSelectionMessage] = React.useState('');
  const editingDisabled = votingLocked || submitting;

  const effectiveRequired = Math.min(requiredVotesCount, goals.length);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function toggleGoalCheckbox(goalId: string) {
    if (editingDisabled) return;
    setSelectionMessage('');
    const idx = selectedGoalIds.indexOf(goalId);
    if (idx !== -1) {
      onChangeSelectedGoalIds(selectedGoalIds.filter((id) => id !== goalId));
      return;
    }
    if (selectedGoalIds.length >= effectiveRequired) {
      setSelectionMessage('כדי לבחור יעד נוסף, צריך לבטל קודם אחת מהבחירות.');
      return;
    }
    onChangeSelectedGoalIds([...selectedGoalIds, goalId]);
  }

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (editingDisabled || !over || active.id === over.id) return;
    const oldIndex = selectedGoalIds.indexOf(String(active.id));
    const newIndex = selectedGoalIds.indexOf(String(over.id));
    if (oldIndex !== -1 && newIndex !== -1) {
      onChangeSelectedGoalIds(arrayMove(selectedGoalIds, oldIndex, newIndex));
    }
  }

  function handleMoveManual(fromIndex: number, toIndex: number) {
    if (editingDisabled || toIndex < 0 || toIndex >= selectedGoalIds.length) return;
    onChangeSelectedGoalIds(arrayMove(selectedGoalIds, fromIndex, toIndex));
  }

  async function handleSubmit() {
    if (effectiveRequired === 0 || selectedGoalIds.length !== effectiveRequired || editingDisabled) return;
    await onSubmitBallot(selectedGoalIds);
  }

  const goalById = new Map(goals.map((g) => [g.id, g]));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <StatusBadge tone={alreadySubmitted && !hasUnsavedChanges ? 'success' : 'primary'}>
            {alreadySubmitted && !hasUnsavedChanges
              ? `הצבעה נשמרה עבור ${actingParticipantName}`
              : `נבחרו ${selectedGoalIds.length} מתוך ${effectiveRequired}`}
          </StatusBadge>
          {votingLocked ? <StatusBadge tone="warning">ההצבעה נעולה</StatusBadge> : null}
        </div>

        <InfoPopover label="הוראות הצבעה" title="איך מצביעים?">
          <p>
            סמנו תחילה {effectiveRequired} יעדים בצ׳קבוקס הממוספר, ולאחר מכן עברו ללשונית סידור
            הדירוג וגררו לפי סדר העדיפות (מקום 1 מעניק {effectiveRequired} נקודות, האחרון נקודה
            אחת).
          </p>
        </InfoPopover>
      </div>

      {alreadySubmitted && hasUnsavedChanges ? (
        <p role="status" className="text-sm text-warning-ink">השינויים בדירוג טרם נשלחו.</p>
      ) : null}
      {effectiveRequired === 0 ? <p className="text-sm text-ink-secondary">עדיין אין יעדים להצבעה.</p> : null}
      <p className="text-sm text-ink-secondary">הדירוג יופיע עם שם המצביע בתוצאות השולחן.</p>

      <Tabs.Root
        value={subStep}
        onValueChange={(v) => setSubStep(v as 'select' | 'reorder')}
        dir="rtl"
      >
        <Tabs.List className="grid w-full grid-cols-2 rounded-xl border border-border-subtle bg-panel p-1">
          <Tabs.Trigger
            value="select"
            className="rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition data-[state=active]:bg-action-soft data-[state=active]:text-action-primary data-[state=active]:ring-1 data-[state=active]:ring-action-border"
          >
            1. בחירת יעדים ({selectedGoalIds.length}/{effectiveRequired})
          </Tabs.Trigger>
          <Tabs.Trigger
            value="reorder"
            className="rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition data-[state=active]:bg-action-soft data-[state=active]:text-action-primary data-[state=active]:ring-1 data-[state=active]:ring-action-border"
          >
            2. סידור דירוג ושליחה
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="select" className="mt-3 space-y-2.5">
          <div role="status" className="text-sm text-ink-secondary">{selectionMessage}</div>
          {goals.map((g) => {
            const rankIdx = selectedGoalIds.indexOf(g.id);
            const isSelected = rankIdx !== -1;
            const rankNum = rankIdx + 1;
            const points = effectiveRequired - rankIdx;

            return (
              <CompactGoalRow
                key={g.id}
                title={g.title}
                primaryMetric={`${g.authors.length} מציעים`}
                leadingControl={
                  <button
                    type="button"
                    disabled={editingDisabled}
                    onClick={() => toggleGoalCheckbox(g.id)}
                    className={`flex size-11 flex-col items-center justify-center rounded-lg border-2 text-xs font-semibold transition ${
                      isSelected
                        ? 'border-action-primary bg-action-primary text-on-canopy'
                        : 'border-border-control bg-surface text-transparent hover:border-action-primary'
                    }`}
                    aria-pressed={isSelected}
                    aria-label={isSelected ? `בטל בחירת ${g.title}` : `בחר את ${g.title}`}
                  >
                    {isSelected ? (
                      <>
                        <span className="leading-none">{rankNum}</span>
                        <span className="text-[13px] font-normal leading-none opacity-90">
                          {points}
                        </span>
                      </>
                    ) : (
                      '.'
                    )}
                  </button>
                }
              >
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-ink-primary">
                    הניסוחים האישיים והמציעים:
                  </div>
                  {g.authors.map((a, idx) => (
                    <div
                      key={`${a.participantId}-${idx}`}
                      className="rounded-lg border border-border-subtle bg-surface px-3 py-2 text-sm text-ink-primary"
                    >
                      <span className="font-medium text-action-primary">{a.name}: </span>
                      <span>{a.originalContent}</span>
                    </div>
                  ))}
                </div>
              </CompactGoalRow>
            );
          })}
          {effectiveRequired > 0 && selectedGoalIds.length === effectiveRequired ? (
            <Button className="w-full" onClick={() => setSubStep('reorder')}>
              <span>נבחרו {effectiveRequired} יעדים – המשך לסידור הדירוג</span>
            </Button>
          ) : null}

        </Tabs.Content>

        <Tabs.Content value="reorder" className="mt-3 space-y-3">
          {selectedGoalIds.length === 0 ? (
            <Card>
              <CardContent className="p-4 text-center text-sm text-ink-secondary">
                סמן יעדים בלשונית הראשונה כדי לסדר את הדירוג שלהם כאן.
              </CardContent>
            </Card>
          ) : (
            <>
              <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
              >
                <SortableContext items={selectedGoalIds} strategy={verticalListSortingStrategy}>
                  <div className="space-y-2">
                    {selectedGoalIds.map((id, idx) => {
                      const goal = goalById.get(id);
                      if (!goal) return null;
                      return (
                        <SortableBallotItem
                          key={id}
                          id={id}
                          title={goal.title}
                          rankIndex={idx}
                          points={effectiveRequired - idx}
                          totalCount={selectedGoalIds.length}
                          disabled={editingDisabled}
                          onMove={handleMoveManual}
                        />
                      );
                    })}
                  </div>
                </SortableContext>
              </DndContext>

              {error ? <p role="alert" className="text-sm text-danger-ink">{error}</p> : null}
              <div className="sticky bottom-0 z-10 flex flex-wrap gap-2 border-t border-border-subtle bg-surface pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <Button variant="outline" onClick={() => setSubStep('select')}>
                  חזור לבחירה
                </Button>
                <Button
                  className="flex-1"
                  loading={submitting}
                  disabled={editingDisabled || selectedGoalIds.length !== effectiveRequired || (alreadySubmitted && !hasUnsavedChanges)}
                  onClick={() => {
                    void handleSubmit();
                  }}
                >
                  <Send className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden="true" />
                  <span>
                    {selectedGoalIds.length === effectiveRequired
                      ? `שלח הצבעה (${actingParticipantName})`
                      : `בחר עוד ${effectiveRequired - selectedGoalIds.length} יעדים`}
                  </span>
                </Button>
              </div>
            </>
          )}
        </Tabs.Content>
      </Tabs.Root>
    </div>
  );
}
