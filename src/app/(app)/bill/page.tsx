import { randomUUID } from 'node:crypto';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ActionForm, AmountField, Field, PinField, Submit } from '../../../components/form.tsx';
import { RequestKey } from '../../../components/request-key.tsx';
import { BILLERS } from '../../../core/transfers.ts';
import { billAction } from '../../../server/actions.ts';
import { requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Pay bill' };

export default async function Bill() {
  if ((await requirePageActor()).user.role !== 'user') redirect('/home');
  return (
    <>
      <h1 className="title">Pay bill</h1>
      <ActionForm action={billAction}>
        <RequestKey initial={randomUUID()} />
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="mb-1.5 text-sm font-medium">Bill type</legend>
          {BILLERS.map((biller, i) => (
            <label key={biller} className="btn-soft justify-start capitalize has-checked:bg-brand has-checked:text-on-brand">
              <input type="radio" name="biller" value={biller} defaultChecked={i === 0} className="accent-current" />{biller}
            </label>
          ))}
        </fieldset>
        <Field label="Customer number on the bill" name="reference" maxLength={40} autoComplete="off" />
        <AmountField /><PinField /><Submit>Pay bill</Submit>
      </ActionForm>
    </>
  );
}
