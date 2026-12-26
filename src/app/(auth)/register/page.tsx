import type { Metadata } from 'next';
import Link from 'next/link';
import { ActionForm, Field, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { registerAction } from '../../../server/actions.ts';

export const metadata: Metadata = { title: 'Create an account' };

export default function Register() {
  return (
    <>
      <h1 className="text-3xl font-bold">Create an account</h1>
      <ActionForm action={registerAction}>
        <Field label="Full name" name="name" maxLength={60} autoComplete="name" />
        <PhoneField />
        <PinField label="Choose a PIN" hint="5 digits. Avoid repeated digits and sequences like 12345." />
        <Submit>Create account</Submit>
      </ActionForm>
      <p className="text-dim">Already registered? <Link href="/login" className="font-semibold text-brand">Sign in</Link></p>
    </>
  );
}
