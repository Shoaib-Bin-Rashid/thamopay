import type { Metadata } from 'next';
import { ActionForm, AmountField, PhoneField, PinField, Submit } from '../../../components/form.tsx';
import { Countdown } from '../../../components/live.tsx';
import { AddPasskey } from '../../../components/passkey.tsx';
import { formatTime } from '../../../components/transfer.tsx';
import { listDevices } from '../../../core/auth.ts';
import { formatTaka } from '../../../core/money.ts';
import { listPasskeys } from '../../../core/passkeys.ts';
import { getGuardianLinks } from '../../../core/queries.ts';
import { changePinAction, deviceAction, guardianLinkAction, inviteGuardianAction, panicAction, removePasskeyAction, unlockAction, unlockWardAction } from '../../../server/actions.ts';
import { getDeps, requirePageActor } from '../../../server/context.ts';

export const metadata: Metadata = { title: 'Safety' };

export default async function Safety() {
  const { user, deviceId, deviceTrusted } = await requirePageActor();
  const deps = getDeps();
  const [{ mine, wards }, devices, passkeys] = await Promise.all([getGuardianLinks(deps, user.id), listDevices(deps, user.id), listPasskeys(deps, user.id)]);
  const unlockAt = user.unlock_requested_at && new Date(user.unlock_requested_at.getTime() + deps.policy.panicUnlockMs);
  return (
    <>
      <h1 className="title">Safety</h1>

      <section className="card grid gap-3">
        <h2 className="text-lg font-semibold">Panic Lock</h2>
        {!user.panic_locked_at ? (
          <>
            <p className="text-dim">Lost your phone, or think you are being scammed? This stops all outgoing money at once and returns every transfer that is still waiting. You can still receive money.</p>
            <ActionForm action={panicAction}><Submit className="btn bg-bad text-page">Lock my account now</Submit></ActionForm>
          </>
        ) : unlockAt ? (
          <p>Unlocks in <strong><Countdown until={unlockAt.toISOString()} /></strong>. {mine?.state === 'active' && `${mine.name} can unlock it sooner.`}</p>
        ) : (
          <>
            <p className="text-dim">Your account is locked. Unlocking takes 12 hours, so a thief who knows your PIN cannot do it quickly. {mine?.state === 'active' && `${mine.name} can approve it sooner.`}</p>
            <ActionForm action={unlockAction}><PinField /><Submit className="btn-soft">Start unlocking</Submit></ActionForm>
          </>
        )}
      </section>

      {user.role === 'user' && (
        <section className="card grid gap-3">
          <h2 className="text-lg font-semibold">Trusted Person</h2>
          {mine ? (
            <>
              <p><strong>{mine.name}</strong> {mine.state === 'invited' ? 'has not accepted yet. After that, they approve' : 'approves'} transfers once you go over {formatTaka(mine.threshold_minor)} in 24 hours.</p>
              {mine.remove_at ? <p className="text-warn">Will be removed in <Countdown until={mine.remove_at.toISOString()} />.</p> : (
                <ActionForm action={guardianLinkAction}>
                  <input type="hidden" name="ward" value={user.id} />
                  <Submit name="action" value="remove" className="btn-soft">{mine.state === 'invited' ? 'Cancel invitation' : 'Remove (takes 24 hours)'}</Submit>
                </ActionForm>
              )}
            </>
          ) : (
            <>
              <p className="text-dim">Choose someone who approves large transfers with you. They never see your balance and cannot move your money.</p>
              <ActionForm action={inviteGuardianAction}>
                <PhoneField label="Their mobile number" />
                <AmountField name="threshold" label="Ask them when I go over this much in 24 hours" />
                <PinField /><Submit>Send invitation</Submit>
              </ActionForm>
            </>
          )}
        </section>
      )}

      {wards.map((ward) => (
        <section key={ward.ward_id} className="card grid gap-3">
          <h2 className="text-lg font-semibold">You protect {ward.name}</h2>
          <p className="text-dim">{ward.state === 'invited' ? 'They invited you to approve' : 'You approve'} their transfers over {formatTaka(ward.threshold_minor)} in 24 hours.</p>
          {ward.unlock_requested_at && (
            <ActionForm action={unlockWardAction}>
              <p className="text-warn">They want to unlock their account. Call them before you agree.</p>
              <input type="hidden" name="ward" value={ward.ward_id} /><PinField /><Submit>Unlock now</Submit>
            </ActionForm>
          )}
          <ActionForm action={guardianLinkAction} className="flex flex-wrap gap-3">
            <input type="hidden" name="ward" value={ward.ward_id} />
            {ward.state === 'invited' && <Submit name="action" value="accept">Accept</Submit>}
            <Submit name="action" value="remove" className="btn-soft">{ward.state === 'invited' ? 'Decline' : 'Stop protecting'}</Submit>
          </ActionForm>
        </section>
      ))}

      <section className="card grid gap-3">
        <h2 className="text-lg font-semibold">Passkey</h2>
        <p className="text-dim">With a passkey, a stolen PIN cannot open your account on another phone. It uses your fingerprint, face or screen lock.</p>
        {passkeys.map((key) => (
          <details key={key.id} className="rounded-xl bg-soft p-3">
            <summary className="font-medium">{key.label}, added {formatTime(key.created_at)}</summary>
            <div className="mt-3"><ActionForm action={removePasskeyAction}><input type="hidden" name="id" value={key.id} /><PinField /><Submit className="btn-bad">Remove passkey</Submit></ActionForm></div>
          </details>
        ))}
        {deviceTrusted ? <AddPasskey /> : <p className="text-sm text-dim">You can add one on a device you already trust.</p>}
      </section>

      <section className="card grid gap-3">
        <h2 className="text-lg font-semibold">Your devices</h2>
        <ul className="divide-y divide-line">
          {devices.map((device) => (
            <li key={device.id} className="grid gap-2 py-3">
              <p className="font-medium">{device.label}{device.id === deviceId && ' (this one)'}</p>
              <p className="text-sm text-dim">Since {formatTime(device.created_at)}, {device.trusted_at <= deps.now() ? 'trusted' : 'new, limited'}</p>
              {deviceTrusted && device.id !== deviceId && (
                <ActionForm action={deviceAction} className="flex flex-wrap gap-3">
                  <input type="hidden" name="id" value={device.id} />
                  {device.trusted_at > deps.now() && <Submit name="decision" value="trust" className="btn-soft">It is me</Submit>}
                  <Submit name="decision" value="remove" className="btn-bad">Remove</Submit>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      </section>

      <details className="card">
        <summary className="text-lg font-semibold">Change PIN</summary>
        <div className="mt-4"><ActionForm action={changePinAction}><PinField label="Current PIN" /><PinField label="New PIN" name="newPin" /><Submit className="btn-soft">Change PIN</Submit></ActionForm></div>
      </details>
    </>
  );
}
