import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { EmailSignInPage } from '@/pages/EmailSignInPage';

const auth = vi.hoisted(() => ({
  verify: vi.fn(),
  profile: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { verifyOtp: auth.verify } } }));
vi.mock('@/lib/authContext', () => ({ useAuth: () => ({ refreshProfile: auth.profile }) }));

function Joined() {
  return <p>{useLocation().search}</p>;
}

it('verifies the emailed link once and returns to the original QR invitation', async () => {
  const token = 'a'.repeat(56);
  auth.verify.mockResolvedValue({ data: { session: { user: {} } }, error: null });
  render(
    <React.StrictMode>
      <MemoryRouter initialEntries={[`/email-sign-in?email_token=${token}&join_token=QR-table`]}>
        <Routes>
          <Route path="/email-sign-in" element={<EmailSignInPage />} />
          <Route path="/join" element={<Joined />} />
        </Routes>
      </MemoryRouter>
    </React.StrictMode>,
  );
  expect(await screen.findByText('?token=QR-table')).toBeVisible();
  expect(auth.verify).toHaveBeenCalledExactlyOnceWith({ token_hash: token, type: 'email' });
});
