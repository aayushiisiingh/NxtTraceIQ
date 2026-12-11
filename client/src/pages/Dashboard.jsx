import { lazy, Suspense, useEffect, useState } from 'react';
import { Link, useFetcher, useLoaderData, useRevalidator } from 'react-router';
import { actionError, api, load } from '../api.js';
import { resourceLink, uniqueActivity } from '../activity.js';
import { ErrorNotice } from '../components/ui.jsx';

const Charts = lazy(() => import('../components/DashboardCharts.jsx'));
const baseApi = (id) => `/projects/${id}`;
const basePage = (id) => `/workspace/projects/${id}`;
const number = (value) => new Intl.NumberFormat().format(value);
const millis = (value) => value == null ? '—' : `${value.toFixed(1)} ms`;
const ratio = (value) => value == null ? '—' : `${value.toFixed(1)}%`;
const money = (value) => new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 6 }).format(value);
const daysFrom = (request) => new URL(request.url).searchParams.get('days') ?? '30';

export async function dashboardLoader({ params, request }) {
  const base = baseApi(params.projectId);
  const [{ project }, { dashboard }] = await Promise.all([
    load(base, request), load(`${base}/dashboard?days=${encodeURIComponent(daysFrom(request))}`, request),
  ]);
  return { project, dashboard };
}

export async function actionsLoader({ params, request }) {
  const base = baseApi(params.projectId);
  const [{ project }, result] = await Promise.all([
    load(base, request), load(`${base}/actions?days=${encodeURIComponent(daysFrom(request))}`, request),
  ]);
  return { project, ...result };
}

export async function activityLoader({ params, request }) {
  const base = baseApi(params.projectId);
  const [{ project }, { events }] = await Promise.all([load(base, request), load(`${base}/activity`, request)]);
  return { project, events };
}

export async function dashboardAction({ params, request }) {
  const form = await request.formData();
  const price = String(form.get('inputPrice') ?? '').trim();
  try {
    await api(`${baseApi(params.projectId)}/dashboard/settings`, {
      method: 'PATCH', signal: request.signal, data: { inputPriceUsdPerMillion: price === '' ? null : Number(price) },
    });
    return { saved: true };
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

function RangeControl({ days }) {
  return <nav className="row range-control" aria-label="Analytics date range">
    {[7, 30, 90].map((time) => <Link className="button" key={time} aria-current={days === time ? 'page' : undefined}
      to={`?days=${time}`}>{time} days</Link>)}
  </nav>;
}

function Metrics({ dashboard, base }) {
  const { repositories, context, verifications } = dashboard;
  const values = [
    ['Repositories', `${repositories.indexed} / ${repositories.registered}`, 'indexed / registered', 'repositories'],
    ['Files and chunks', `${number(repositories.files)} / ${number(repositories.chunks)}`, 'files / chunks', 'repositories'],
    ['Context runs', number(context.runs), 'completed in range', 'context'],
    ['Token reduction', ratio(context.reductionPercent), `${number(context.baseline)} baseline · ${number(context.optimized)} optimized`, 'context'],
    ['Retrieval latency', millis(context.medianLatency), `Median · mean ${millis(context.averageLatency)}`, 'context'],
    ['Verifications', number(verifications.total), `${verifications.ready} ready · ${verifications.blocked} blocked · ${verifications.needs_review} review`, 'verification'],
  ];
  return <div className="metric-grid">
    {values.map(([name, value, detail, to]) => <Link className="surface panel metric-card" to={`${base}/${to}`} key={name}>
      <span className="muted metric-title">{name}</span><strong>{value}</strong><span className="muted">{detail}</span>
    </Link>)}
  </div>;
}

function FindingSummary({ verifications }) {
  return <section className="surface panel">
    <h2>Verification findings</h2>
    <dl className="context-metrics">
      {[
        ['Breaking findings', verifications.breaking], ['Compatible findings', verifications.compatible],
        ['Uncertain findings', verifications.uncertain], ['Runs missing evidence', verifications.missingEvidence],
        ['Runs with stale evidence', verifications.staleEvidence],
      ].map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{number(value)}</dd></div>)}
    </dl>
  </section>;
}

function Price({ cost, canConfigure }) {
  const fetcher = useFetcher();
  return <section className="surface panel">
    <h2>Estimated input cost</h2>
    <p className="muted">Uses one project price per million input tokens. Estimates exclude output, caching, and billing adjustments.</p>
    {cost ? <dl className="context-metrics">
      <div><dt>Baseline</dt><dd>{money(cost.baseline)}</dd></div>
      <div><dt>Optimized</dt><dd>{money(cost.optimized)}</dd></div>
      <div><dt>Estimated difference</dt><dd>{money(cost.difference)}</dd></div>
    </dl> : <p className="muted member-empty">No input price configured.</p>}
    {canConfigure
      ? <fetcher.Form method="post" className="form-stack">
        <label>USD per million input tokens<input type="number" min={0} max={100000} step="any" name="inputPrice" defaultValue={cost?.pricePerMillion ?? ''} /></label>
        <p className="muted hint">Leave blank to remove the estimate.</p>
        <ErrorNotice error={fetcher.data?.message ? fetcher.data : null} />
        {fetcher.data?.saved && <p className="success" role="status">Input price saved.</p>}
        <button className="button" disabled={fetcher.state !== 'idle'}>{fetcher.state === 'idle' ? 'Save price assumption' : 'Saving…'}</button>
      </fetcher.Form>
      : cost && <p className="muted">Assumed unit price {money(cost.pricePerMillion)} per million.</p>}
  </section>;
}

function Attribution({ context, coverage }) {
  const rows = [...context.repositories, ...(context.unattributed ? [{ id: 'mixed', name: 'Multiple repositories or unattributed', ...context.unattributed }] : [])];
  return <section className="surface panel">
    <h2>Tokens by repository</h2>
    <p className="muted">Whole export counts are attributed when a run selected one repository. Multi-repository exports are kept together.</p>
    {rows.length ? <div className="table-scroll" tabIndex={0}>
      <table className="analytics-table"><caption className="sr-only">Token totals by selected repository</caption>
        <thead><tr>{['Repository', 'Runs', 'Baseline', 'Optimized', 'Reduction'].map((name) => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{rows.map((row) => <tr key={row.id}><th scope="row">{row.name}</th><td>{row.runs}</td>
          <td>{number(row.baseline)}</td><td>{number(row.optimized)}</td><td>{ratio(row.reductionPercent)}</td></tr>)}</tbody>
      </table>
    </div> : <p className="muted member-empty">No context runs in this date range.</p>}
    {coverage ? <details className="analytics-table-panel member-empty">
      <summary>Labeled fixture coverage</summary>
      <p className="muted">These results come from the bundled benchmark tasks. They are separate from your project runs and date filter.</p>
      <div className="table-scroll" tabIndex={0}>
        <table className="analytics-table"><caption className="sr-only">Relevant-file recall on labeled bundled tasks</caption>
          <thead><tr><th scope="col">Benchmark task</th><th scope="col">Budget</th><th scope="col">Labeled files retrieved</th></tr></thead>
          <tbody>{coverage.map(({ task, budget, matchedFiles, labeledFiles, recall }) => <tr key={task}>
            <th scope="row">{task.replaceAll('-', ' ')}</th><td>{number(budget)}</td>
            <td>{matchedFiles} / {labeledFiles} ({ratio(recall * 100)})</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details> : <p className="muted member-empty">Project runs have no relevance labels. File coverage is reported only for benchmark fixtures.</p>}
  </section>;
}

function ActionList({ actions, base }) {
  return actions.length ? <ol className="action-list">{actions.map((action) => <li key={action.id}>
    <Link className="nav-link" to={resourceLink(base, action.resourceType, action.resourceId)}>{action.title}</Link>
    <p className="muted">{action.resourceLabel}</p>
    <ul>{action.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
  </li>)}</ol> : <p className="muted member-empty">No actions were triggered for this range.</p>;
}

function LiveTimeline({ projectId, initial, limit = 50, start }) {
  const [snapshot, setSnapshot] = useState({ events: null, state: 'Connecting' });
  const base = basePage(projectId);
  useEffect(() => {
    const stream = new EventSource(`/api${baseApi(projectId)}/activity/stream`);
    stream.addEventListener('snapshot', ({ data }) => {
      const payload = JSON.parse(data);
      setSnapshot({ events: uniqueActivity(payload.events), state: 'Live' });
    });
    stream.onerror = () => setSnapshot((previous) => ({ ...previous, state: 'Reconnecting' }));
    stream.addEventListener('access-revoked', () => {
      stream.close();
      setSnapshot({ events: [], state: 'Access ended' });
    });
    stream.onopen = () => setSnapshot((previous) => ({ ...previous, state: 'Connecting' }));
    return () => stream.close();
  }, [projectId]);
  const events = (snapshot.events ?? initial).filter((event) => !start || +new Date(event.timestamp) >= +new Date(start)).slice(0, limit);
  return <>
    <p className="muted timeline-status" role="status"><span className={`live-dot ${snapshot.state === 'Live' ? 'live' : ''}`} />{snapshot.state}</p>
    {events.length ? <ol className="timeline">{events.map((event) => <li key={event.id}>
      <div className="timeline-entry">
        <Link className="nav-link" to={resourceLink(base, event.resourceType, event.resourceId)}>{event.summary}</Link>
        <time className="muted" dateTime={event.timestamp}>{new Date(event.timestamp).toLocaleString()}</time>
      </div>
      <p className="muted">{event.actor ?? 'Project system'}
        {event.metadata?.status ? ` · ${event.metadata.status.replaceAll('_', ' ')}` : ''}
        {event.metadata?.decision ? ` · ${event.metadata.decision.replaceAll('_', ' ')}` : ''}
        {event.metadata?.provenance === 'demo-fixture' ? ' · Synthetic demo evidence' : ''}
      </p>
    </li>)}</ol> : <p className="muted member-empty">{snapshot.state === 'Access ended' ? 'You no longer have access to this activity stream.' : 'No activity in this view yet.'}</p>}
  </>;
}

export function Dashboard() {
  const { project, dashboard } = useLoaderData();
  const base = basePage(project.id);
  const range = dashboard.range;
  return <div className="dashboard-stack">
    <div className="page-heading dashboard-heading">
      <div><h1>Engineering overview</h1><p className="muted">{project.name}</p></div><RangeControl days={range.days} />
    </div>
    {project.demo && <div className="notice row spread"><span>Sample workspace · Synthetic verification fixtures</span>
      <Link className="button" to={`${base}/guide`}>Open evaluator guide</Link></div>}
    <Metrics dashboard={dashboard} base={base} />
    {dashboard.context.trend.length > 0 && <Suspense fallback={<p role="status">Loading charts…</p>}>
      <Charts trend={dashboard.context.trend} />
    </Suspense>}
    <div className="dashboard-charts"><FindingSummary verifications={dashboard.verifications} /><Price key={project.id} cost={dashboard.cost} canConfigure={project.role === 'owner'} /></div>
    <Attribution context={dashboard.context} coverage={dashboard.benchmarkCoverage} />
    <div className="dashboard-charts">
      <section className="surface panel">
        <div className="row spread"><h2>Action Center</h2><Link className="nav-link" to={`${base}/actions?days=${range.days}`}>View actions</Link></div>
        <ActionList actions={dashboard.actions.slice(0, 5)} base={base} />
      </section>
      <section className="surface panel">
        <div className="row spread"><h2>Recent activity</h2><Link className="nav-link" to={`${base}/activity`}>View timeline</Link></div>
        <LiveTimeline key={project.id} projectId={project.id} initial={dashboard.activity} limit={8} start={range.start} />
      </section>
    </div>
  </div>;
}

export function Actions() {
  const { project, range, actions } = useLoaderData();
  return <>
    <div className="page-heading"><div><h1>Action Center</h1><p className="muted">Follow up on failed indexing and verification checks.</p></div><RangeControl days={range.days} /></div>
    <section className="surface panel"><h2>Prioritized actions</h2><ActionList actions={actions} base={basePage(project.id)} /></section>
  </>;
}

export function Activity() {
  const { project, events } = useLoaderData();
  const refresh = useRevalidator();
  const [connection, setConnection] = useState(0);
  function refreshActivity() {
    setConnection((previous) => previous + 1);
    refresh.revalidate();
  }
  return <>
    <div className="page-heading dashboard-heading"><div><h1>Activity timeline</h1><p className="muted">The latest 50 project events.</p></div>
      <button className="button" disabled={refresh.state !== 'idle'} onClick={refreshActivity}>Refresh activity</button></div>
    <section className="surface panel">
      <LiveTimeline key={`${project.id}:${connection}`} projectId={project.id} initial={events} />
    </section>
  </>;
}
