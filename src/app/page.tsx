import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ActionForm, Submit } from '../components/form.tsx';
import { Icon, type IconName } from '../components/icons.tsx';
import { demoLoginAction } from '../server/actions.ts';
import { currentActor, isDemo } from '../server/context.ts';
import type { DemoRole } from '../server/demo.ts';

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  { icon: 'send', title: 'Safe Send', text: 'Unusual transfers wait before they arrive. Until then you can take the money back.' },
  { icon: 'shield', title: 'Trusted Person', text: 'Someone you choose approves large transfers. A scammer cannot rush you into removing them.' },
  { icon: 'bill', title: 'Fair Dispute', text: 'Report a wrong transfer in the app. Only that amount is frozen, never the whole account.' },
  { icon: 'lock', title: 'Panic Lock', text: 'One tap stops all outgoing money and pulls back everything still waiting.' },
];
const DEMOS: { role: DemoRole; name: string; text: string }[] = [
  { role: 'user', name: 'Nadia, customer', text: 'Has an approval waiting from her mother' },
  { role: 'parent', name: 'Rahima, her mother', text: 'Is being tricked by a fake prize office' },
  { role: 'agent', name: 'Karim Telecom, agent', text: 'Puts cash into wallets' },
  { role: 'merchant', name: 'Green Leaf, shop', text: 'Takes QR payments' },
  { role: 'admin', name: 'Admin', text: 'Decides disputes and checks the ledger' },
];

export const dynamic = 'force-dynamic';

export default async function Landing() {
  if (await currentActor()) redirect('/home');
  return (
    <main className="mx-auto grid max-w-5xl gap-12 px-4 py-12 md:grid-cols-2 md:py-20">
      <section className="grid content-start gap-6">
        <p className="text-lg font-bold text-brand">MyCash</p>
        <h1 className="text-4xl font-bold tracking-tight md:text-5xl">A mobile wallet that gives you time to stop a scam.</h1>
        <p className="text-lg text-dim">Money sent to a scammer usually leaves at once and is hard to get back. MyCash slows down risky transfers and keeps normal ones instant.</p>
        <div className="flex flex-wrap gap-3">
          <Link href="/register" className="btn-main">Create an account</Link>
          <Link href="/login" className="btn-soft">Sign in</Link>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          {FEATURES.map((f) => (
            <li key={f.title} className="card grid content-start gap-2">
              <Icon name={f.icon} className="size-6 text-brand" />
              <h2 className="font-semibold">{f.title}</h2>
              <p className="text-sm text-dim">{f.text}</p>
            </li>
          ))}
        </ul>
        <p className="text-sm text-dim">This is a portfolio project with demo money. It is not a licensed financial service.</p>
      </section>
      {isDemo() && (
        <section className="card grid content-start gap-3 self-start p-6">
          <h2 className="text-xl font-semibold">Try it with a demo account</h2>
          <p className="text-sm text-dim">Every demo account uses PIN <strong className="text-ink">48291</strong>.</p>
          <ActionForm action={demoLoginAction} className="grid gap-2">
            {DEMOS.map((demo) => (
              <Submit key={demo.role} name="role" value={demo.role} className="btn-soft justify-between py-3 text-left">
                <span><span className="block">{demo.name}</span><span className="block text-sm font-normal text-dim">{demo.text}</span></span>
                <Icon name="send" className="size-5 shrink-0" />
              </Submit>
            ))}
          </ActionForm>
        </section>
      )}
    </main>
  );
}
