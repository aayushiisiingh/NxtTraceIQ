import { Link } from 'react-router';
import { useEffect, useState } from 'react';

function useReadiness(attempt) {
  const [result, setResult] = useState({ attempt: -1, label: 'Checking API status…' });

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    let active = true;

    async function check() {
      let label;
      try {
        const response = await fetch('/api/ready', { signal: controller.signal });
        const body = await response.json();
        if (response.ok && body.status === 'ready') {
          label = 'API online · MongoDB connected';
        } else if (response.status === 503 && body.database === 'unavailable') {
          label = 'API online · MongoDB unavailable';
        } else {
          label = 'Readiness check failed';
        }
      } catch {
        label = 'API status unavailable';
      } finally {
        clearTimeout(timeout);
      }
      if (active) setResult({ attempt, label });
    }

    void check();
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  return result.attempt === attempt ? result.label : 'Checking API status…';
}

export function Landing() {
  const [attempt, setAttempt] = useState(0);
  const status = useReadiness(attempt);
  const features = [
    ['Repository intelligence', 'Inspect supported source files and map their dependencies.'],
    ['Context intelligence', 'Rank relevant code, trace its source and fit it within a token budget.'],
    ['Change verification', 'Compare API contracts and assess readiness using revision-bound test evidence.'],
  ];

  return (
    <div className="mx-auto min-h-screen max-w-6xl px-6 md:px-12">
      <header className="flex items-center justify-between border-b border-slate-700 py-5">
        <a className="font-semibold tracking-tight" href="/">NxtTrace<span className="text-indigo-300">IQ</span></a>
        <nav aria-label="Primary" className="flex items-center gap-4"><a className="nav-link hidden sm:inline" href="#status">System status</a><Link className="nav-link" to="/login">Sign in</Link><Link className="button button-primary" to="/register">Get started</Link></nav>
      </header>
      <main>
        <section className="max-w-3xl py-16 md:py-24" aria-labelledby="hero-title">
          <p className="mono text-sm text-teal-300">Understand. Optimize. Verify.</p>
          <h1 id="hero-title" className="mt-5 text-4xl leading-tight font-semibold tracking-tight sm:text-6xl">AI context intelligence and change verification</h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-slate-300">Select relevant repository context, compare API contracts, and review the evidence behind a release decision.</p>
        </section>
        <section aria-labelledby="workflow-title">
          <h2 id="workflow-title" className="mb-4 text-xl font-semibold">What you can do</h2>
          <ul className="grid gap-4 md:grid-cols-3">
            {features.map(([title, description]) => (
              <li key={title} className="surface rounded-xl p-5">
                <h3 className="font-semibold">{title}</h3>
                <p className="mt-2 leading-relaxed text-slate-300">{description}</p>
              </li>
            ))}
          </ul>
        </section>
        <section id="status" className="surface mt-8 mb-12 flex flex-wrap items-center justify-between gap-4 rounded-xl p-5" aria-labelledby="status-title">
          <div>
            <h2 id="status-title" className="font-semibold">System status</h2>
            <p className="mono mt-2 text-sm text-slate-300" role="status">{status}</p>
          </div>
          <button className="rounded-lg border border-indigo-400 px-4 py-2 text-indigo-100 hover:bg-indigo-500/20" type="button" onClick={() => setAttempt((value) => value + 1)}>Refresh status</button>
        </section>
      </main>
    </div>
  );
}
