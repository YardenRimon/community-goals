import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useScopedDraft } from '@/lib/useScopedDraft';

const parse = (raw: string): string => JSON.parse(raw);

describe('scoped drafts', () => {
  beforeEach(() => localStorage.clear());

  it('isolates two participants and a different operator on the same table', () => {
    localStorage.setItem('draft-goal-table-1', 'טיוטה ישנה ללא בעלים');
    const { result, rerender, unmount } = renderHook(({ scope }) => useScopedDraft(scope, parse), {
      initialProps: { scope: 'v2:operator-a:table-1:participant-a' },
    });

    act(() => result.current[1]('טיוטה של א׳'));
    rerender({ scope: 'v2:operator-a:table-1:participant-b' });
    expect(result.current[0]).toBeNull();
    act(() => result.current[1]('טיוטה של ב׳'));

    rerender({ scope: 'v2:operator-b:table-1:participant-a' });
    expect(result.current[0]).toBeNull();
    rerender({ scope: 'v2:operator-a:table-1:participant-a' });
    expect(result.current[0]).toBe('טיוטה של א׳');
    act(() => result.current[1](null));
    unmount();

    const restored = renderHook(() => useScopedDraft('v2:operator-a:table-1:participant-b', parse));
    expect(restored.result.current[0]).toBe('טיוטה של ב׳');
    expect(localStorage.getItem('v2:operator-a:table-1:participant-a')).toBeNull();
  });
});
