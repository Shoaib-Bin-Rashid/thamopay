'use client';

import { createContext, startTransition, useActionState, useContext, useId, type ReactNode } from 'react';
import type { FormState } from '../server/actions.ts';

const Pending = createContext(false);

/** A form that keeps what was typed when the server returns an error. */
export function ActionForm({ action, children, className = 'grid gap-4' }: {
  action: (state: FormState, form: FormData) => Promise<FormState>; children: ReactNode; className?: string;
}) {
  const [state, dispatch, pending] = useActionState(action, {});
  return (
    <form
      action={dispatch}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        const submitter = (event.nativeEvent as SubmitEvent).submitter;
        const data = new FormData(event.currentTarget, submitter);
        if (!pending) startTransition(() => dispatch(data));
      }}
    >
      <Pending value={pending}>{children}</Pending>
      <p role="status" className={`text-sm font-medium empty:hidden ${state.error ? 'text-bad' : 'text-brand'}`}>{state.error ?? state.ok}</p>
    </form>
  );
}

export function Submit({ children, className = 'btn-main', name, value }: { children: ReactNode; className?: string; name?: string; value?: string }) {
  const pending = useContext(Pending);
  return <button type="submit" name={name} value={value} disabled={pending} className={className}>{children}</button>;
}

type FieldProps = {
  label: string; name: string; hint?: string; type?: 'text' | 'tel' | 'password'; inputMode?: 'numeric' | 'decimal' | 'tel';
  placeholder?: string; defaultValue?: string; maxLength?: number; autoComplete?: string; optional?: boolean;
};

export function Field({ label, hint, optional, type = 'text', ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}{optional && <span className="text-dim"> (optional)</span>}</label>
      <input id={id} type={type} className="input" required={!optional} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && <p id={`${id}-hint`} className="text-sm text-dim">{hint}</p>}
    </div>
  );
}

export const PhoneField = ({ label = 'Mobile number', defaultValue }: { label?: string; defaultValue?: string }) => (
  <Field label={label} name="phone" type="tel" inputMode="tel" placeholder="017XXXXXXXX" maxLength={11} autoComplete="tel" defaultValue={defaultValue} />
);
export const AmountField = ({ label = 'Amount in taka', name = 'amount', defaultValue, hint }: { label?: string; name?: string; defaultValue?: string; hint?: string }) => (
  <Field label={label} name={name} inputMode="decimal" placeholder="500" maxLength={12} autoComplete="off" defaultValue={defaultValue} hint={hint} />
);
export const PinField = ({ label = 'Your PIN', name = 'pin', hint }: { label?: string; name?: string; hint?: string }) => (
  <Field label={label} name={name} type="password" inputMode="numeric" placeholder="5 digits" maxLength={5} autoComplete="off" hint={hint} />
);
