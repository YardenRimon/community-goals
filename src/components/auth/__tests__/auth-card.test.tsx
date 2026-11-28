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
  render(<AuthCard />);
  await user.type(screen.getByRole('textbox', { name: 'כתובת מייל' }), 'test@example.com');
  await user.click(screen.getByRole('button', { name: 'שליחת קוד למייל' }));
  expect(auth.sendEmailOtp).toHaveBeenCalledWith('test@example.com');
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
