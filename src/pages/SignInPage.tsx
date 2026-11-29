import { Navigate, useSearchParams } from 'react-router-dom';
import { AuthCard } from '@/components/auth/AuthCard';
import { useAuth } from '@/lib/authContext';
import { normalizeAuthDestination } from '@/lib/authDestination';

export function SignInPage() {
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const destination = normalizeAuthDestination(params.get('next') ?? '') ?? '/';
  if (loading) return <p role="status">בודק התחברות...</p>;
  if (user) return <Navigate to={destination} replace />;
  return <AuthCard description="התחבר כדי להמשיך לאירוע. לאחר הכניסה נחזיר אותך אליו."
    redirectHash={'#' + destination} />;
}
