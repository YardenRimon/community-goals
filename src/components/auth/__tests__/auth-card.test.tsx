import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import { AuthCard } from '@/components/auth/AuthCard';

const auth = vi.hoisted(() => ({
  providers: { google: false },
  sendEmailOtp: vi.fn(),
  verifyEmailOtp: vi.fn(),
}));
vi.mock('@/lib/authContext', () => ({ useAuth: () => auth }));

beforeEach(() => {
  auth.sendEmailOtp.mockReset().mockResolvedValue({ ok: true });
  auth.verifyEmailOtp.mockReset();
});

it('accepts a pasted eight-digit code with spaces and preserves the leading zero on failure', async () => {
  const user = userEvent.setup();
  auth.verifyEmailOtp.mockResolvedValueOnce({ ok: false, error: 'הקוד פג תוקף.' });
  render(<AuthCard redirectHash="#/join?code=TABLE-1" />);
  await user.type(screen.getByRole('textbox', { name: 'כתובת מייל' }), 'test@example.com');
  await user.click(screen.getByRole('button', { name: 'שליחת קישור וקוד למייל' }));
  expect(auth.sendEmailOtp).toHaveBeenCalledWith('test@example.com', '#/join?code=TABLE-1');
  const code = await screen.findByRole('textbox', { name: 'קוד כניסה' });
  expect(code).toHaveFocus();
  await user.paste('0123 4567');
  await user.click(screen.getByRole('button', { name: 'כניסה' }));
  expect(auth.verifyEmailOtp).toHaveBeenCalledWith('test@example.com', '01234567');
  expect(await screen.findByRole('alert')).toHaveTextContent('הקוד פג תוקף.');
  expect(code).toHaveValue('01234567');
  expect(screen.getByRole('button', { name: /שליחה מחדש/ })).toBeDisabled();

  await user.click(screen.getByRole('button', { name: 'שינוי כתובת' }));
  expect(screen.getByRole('textbox', { name: 'כתובת מייל' })).toHaveValue('test@example.com');
});

it('pastes digits from the clipboard on request without submitting the form', async () => {
  const user = userEvent.setup();
  render(<AuthCard />);
  await user.type(screen.getByRole('textbox', { name: 'כתובת מייל' }), 'test@example.com');
  await user.click(screen.getByRole('button', { name: 'שליחת קישור וקוד למייל' }));
  const field = await screen.findByRole('textbox', { name: 'קוד כניסה' });

  await navigator.clipboard.writeText(' 0123 4567 ');
  await user.click(screen.getByRole('button', { name: 'הדבקת קוד' }));
  expect(await screen.findByRole('status')).toHaveTextContent('הקוד הודבק.');
  expect(field).toHaveValue('01234567');
  expect(auth.verifyEmailOtp).not.toHaveBeenCalled();
});
