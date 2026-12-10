import { SignInFormView } from '@greenscape/ui/auth-forms';
import { Notice } from '@greenscape/ui/form';
import { PortalAuth } from '@greenscape/ui/layout/portal-auth';
import { safeNext } from '@greenscape/validation';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Sign in' };

export default async function DeveloperLoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string }> }) {
  const { next, error } = await searchParams;
  return (
    <PortalAuth
      tone="deep"
      product="Developer console"
      title="Greenscape Developer"
      lead="Sign in with your work email and password."
      pitch="Service health, errors and background jobs."
      footer="For super administrators only."
    >
      {error === 'password' && <Notice tone="error">This console needs a sign-in with your work email and password (Google sign-in is for the website only).</Notice>}
      <SignInFormView next={safeNext(next, '/')} forgotHref={`${process.env.WEB_URL ?? 'http://localhost:3000'}/auth/forgot-password`} />
    </PortalAuth>
  );
}
