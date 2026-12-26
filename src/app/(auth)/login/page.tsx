import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { loginAction } from '../../../server/actions.ts';

export const metadata: Metadata = { title: 'Sign in' };

export default function Login() {
  return (
    <>
      <h1 className="text-3xl font-bold">Sign in</h1>
      <ActionForm action={loginAction}>
        <PhoneField />
        <PinField hint="MyCash never calls to ask for your PIN." />
        <Submit>Sign in</Submit>
      </ActionForm>
      <p className="text-dim">New here? <Link href="/register" className="font-semibold text-brand">Create an account</Link></p>
    </>
  );
}
