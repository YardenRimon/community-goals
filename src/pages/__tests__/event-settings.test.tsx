import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { EventManagePage } from '@/pages/EventManagePage';
import { TooltipProvider } from '@/components/ui';

const fixture = vi.hoisted(() => ({
  event: {
    id: 'event-1',
    organization_id: 'org-1',
    title: 'שם מקורי',
    event_date: '2099-01-01',
    status: 'active',
    stage1_prompt: 'הנחיה ראשונה',
    votes_per_participant: 7,
    advancing_goals_per_group: 10,
    allow_quick_join: true,
    allow_participant_table_switch: false,
  },
  callbacks: new Map<string, () => void>(),
  update: vi.fn(),
  match: vi.fn(),
  user: { id: 'admin-1' },
  profile: { system_role: 'super_admin' },
}));

vi.mock('@/lib/authContext', () => ({
  useAuth: () => ({ user: fixture.user, profile: fixture.profile, loading: false }),
}));

vi.mock('@/lib/supabase', () => {
  function query(data: unknown) {
    const result = Promise.resolve({ data, error: null });
    const builder = {
      select: () => builder,
      eq: () => builder,
      in: () => builder,
      order: () => builder,
      match: (expected: unknown) => { fixture.match(expected); return builder; },
      maybeSingle: () => result,
      then: result.then.bind(result),
    };
    return builder;
  }
  const channel = {
    on: (_event: string, filter: { table: string }, callback: () => void) => {
      fixture.callbacks.set(filter.table, callback);
      return channel;
    },
    subscribe: () => channel,
  };
  return { supabase: {
    rpc: (name: string) => query(name === 'read_events' ? { ...fixture.event } : []),
    from: (name: string) => ({
      ...query(name === 'organizations' ? { name: 'קהילת בדיקה' } : []),
      update: (values: Partial<typeof fixture.event>) => {
        fixture.update(JSON.parse(JSON.stringify(values)));
        return query(null);
      },
    }),
    channel: () => channel,
    removeChannel: vi.fn(),
  } };
});

it('retains a settings draft after realtime refresh and requires a matching server row to report a save', async () => {
  const user = userEvent.setup();
  render(<TooltipProvider><MemoryRouter initialEntries={['/events/event-1/manage']}>
    <Routes><Route path="/events/:eventId/manage" element={<EventManagePage />} /></Routes>
  </MemoryRouter></TooltipProvider>);

  await user.click(await screen.findByRole('tab', { name: /הגדרות/ }));
  const location = screen.getByRole('navigation', { name: 'מיקום במערכת' });
  expect(location).toHaveTextContent('שם מקורי');
  expect(location.querySelector('[aria-current="page"]')).toHaveTextContent('הגדרות האירוע');
  const title = screen.getByRole('textbox', { name: 'שם האירוע' });
  await user.clear(title);
  await user.type(title, 'שם בעריכה');

  fixture.event.stage1_prompt = 'הנחיה מעודכנת';
  await act(async () => fixture.callbacks.get('event_participants')?.());
  expect(screen.getByRole('textbox', { name: 'הנחיית כתיבה למשתתפים' })).toHaveValue('הנחיה מעודכנת');
  expect(title).toHaveValue('שם בעריכה');

  await user.click(screen.getByRole('button', { name: 'שמירת הגדרות' }));
  await waitFor(() => expect(fixture.update).toHaveBeenCalledWith({ title: 'שם בעריכה' }));
  expect(fixture.match).toHaveBeenCalledWith({ title: 'שם מקורי' });
  expect(await screen.findByRole('alert')).toHaveTextContent('אין הרשאה לשמור');
  expect(screen.queryByText('הגדרות האירוע נשמרו')).not.toBeInTheDocument();
  expect(title).toHaveValue('שם בעריכה');
});

it('keeps the permission denial for a signed-in user without an event role', async () => {
  fixture.profile.system_role = 'member';
  try {
    render(<MemoryRouter initialEntries={['/events/event-1/manage']}><Routes>
      <Route path="/events/:eventId/manage" element={<EventManagePage />} />
    </Routes></MemoryRouter>);
    expect(await screen.findByText('אין גישה לניהול אירוע זה')).toBeInTheDocument();
  } finally {
    fixture.profile.system_role = 'super_admin';
  }
});
