'use client';

import { startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { finishPasskeyAction, loginAction, startPasskeyAction, type FormState } from '../server/actions.ts';
import { ActionForm, PhoneField, PinField, Submit } from './form.tsx';

const CANCELLED = { error: 'The passkey prompt was closed. Try again.' };

/** PIN first. If the account has a passkey and this device is new, the browser asks for it and signs in again with the answer. */
async function signIn(state: FormState, form: FormData): Promise<FormState> {
  const first = await loginAction(state, form);
  if (!first?.signInOptions) return first;
  const answer = await startAuthentication({ optionsJSON: first.signInOptions }).catch(() => null);
  if (!answer) return CANCELLED;
  form.set('passkey', JSON.stringify(answer));
  return loginAction(state, form);
}

export function LoginForm({ next }: { next: string }) {
  return (
    <ActionForm action={signIn}>
      <input type="hidden" name="next" value={next} />
      <PhoneField />
      <PinField hint="ThamoPay never calls to ask for your PIN." />
      <Submit>Sign in</Submit>
    </ActionForm>
  );
}

export function AddPasskey() {
  const [open, setOpen] = useState(false);
  const add = async (state: FormState, form: FormData): Promise<FormState> => {
    const first = await startPasskeyAction(state, form);
    if (!first.addOptions) return first;
    const answer = await startRegistration({ optionsJSON: first.addOptions }).catch(() => null);
    if (!answer) return CANCELLED;
    const data = new FormData();
    data.set('passkey', JSON.stringify(answer));
    return finishPasskeyAction({}, data);
  };
  if (!open) return <button className="btn-main" onClick={() => setOpen(true)}>Add a passkey</button>;
  return <ActionForm action={add}><PinField /><Submit>Continue</Submit></ActionForm>;
}
