'use client';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto grid max-w-md gap-4 px-4 py-12">
      <h1 className="text-3xl font-bold">Something went wrong</h1>
      <p className="text-dim">Check your activity before you try a payment again.</p>
      <button className="btn-main" onClick={reset}>Try again</button>
      <a href="/activity" className="btn-soft">Open activity</a>
    </main>
  );
}
