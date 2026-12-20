import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.035] p-6 text-center">
        <div className="font-mono text-4xl font-black text-emerald-300">404</div>
        <h1 className="mt-2 text-lg font-bold text-slate-50">That monitor page does not exist</h1>
        <p className="mt-2 text-sm text-slate-400">
          Head back to the monitor feed — the three pre-crawled monitors are always available without a login.
        </p>
        <Link
          href="/"
          className="mt-4 inline-block rounded-xl bg-emerald-400 px-4 py-2 text-sm font-bold text-emerald-950 transition hover:bg-emerald-300"
        >
          Open ChangeWatch
        </Link>
      </div>
    </div>
  );
}
