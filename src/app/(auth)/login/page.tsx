import type { Metadata } from 'next';
import Link from 'next/link';
import { LoginForm } from '../../../components/passkey.tsx';

export const metadata: Metadata = { title: 'Sign in' };

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return (
    <>
      <h1 className="title">Sign in</h1>
      <LoginForm next={typeof next === 'string' ? next : ''} />
      <p className="text-dim">New here? <Link href="/register" className="font-semibold text-brand">Create an account</Link></p>
    </>
  );
}
