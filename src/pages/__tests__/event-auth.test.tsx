import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, expect, it, vi } from 'vitest';
import { EventManagePage } from '@/pages/EventManagePage';
import { SignInPage } from '@/pages/SignInPage';

const auth = vi.hoisted(() => ({ user: null as null | { id: string }, loading: false }));
vi.mock('@/lib/authContext', () => ({ useAuth: () => auth }));
vi.mock('@/components/auth/AuthCard', () => ({ AuthCard: ({ redirectHash }: { redirectHash: string }) =>
  <div>כניסה: {redirectHash}</div> }));

beforeEach(() => { auth.user = null; auth.loading = false; });

it('redirects an anonymous management visit to sign-in with its event destination', async () => {
  render(<MemoryRouter initialEntries={['/events/event-1/manage']}><Routes>
    <Route path="/events/:eventId/manage" element={<EventManagePage />} />
    <Route path="/sign-in" element={<SignInPage />} />
  </Routes></MemoryRouter>);
  expect(await screen.findByText('כניסה: #/events/event-1/manage')).toBeInTheDocument();
  expect(screen.queryByText('אין גישה לניהול אירוע זה')).not.toBeInTheDocument();
});

it('waits for session restoration before redirecting', () => {
  auth.loading = true;
  render(<MemoryRouter><EventManagePage /></MemoryRouter>);
  expect(screen.getByRole('status')).toHaveTextContent('בודק התחברות');
});

it('returns to the requested event when authentication completes', async () => {
  const tree = () => <MemoryRouter initialEntries={['/sign-in?next=%2Fevents%2Fevent-1%2Fmanage']}><Routes>
    <Route path="/sign-in" element={<SignInPage />} />
    <Route path="/events/:eventId/manage" element={<div>האירוע המקורי</div>} />
  </Routes></MemoryRouter>;
  const view = render(tree());
  auth.user = { id: 'admin' };
  view.rerender(tree());
  expect(await screen.findByText('האירוע המקורי')).toBeInTheDocument();
});
