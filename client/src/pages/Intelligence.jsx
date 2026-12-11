import { useEffect, useState } from 'react';
import { Form, Link, redirect, useActionData, useFetcher, useLoaderData, useNavigation, useRevalidator, useSearchParams } from 'react-router';
import { actionError, api, load } from '../api.js';
import { ErrorNotice } from '../components/ui.jsx';
import { TokenComparison } from '../components/TokenComparison.jsx';

const projectApi = (id) => `/projects/${id}`;
const projectPage = (id) => `/workspace/projects/${id}`;
const formatDate = (value) => value ? new Date(value).toLocaleString() : '—';

export async function repositoriesLoader({ params, request }) {
  const base = projectApi(params.projectId);
  const [{ project }, inventory] = await Promise.all([
    load(base, request), load(`${base}/repositories`, request),
  ]);
  return { project, ...inventory };
}

export async function repositoriesAction({ params, request }) {
  const form = await request.formData();
  const intent = form.get('intent');
  const collection = `${projectApi(params.projectId)}/repositories`;
  const path = `${collection}/${encodeURIComponent(form.get('repositoryId'))}`;
  const writes = {
    sample: [collection, 'POST', { sourceType: 'sample', source: form.get('sample') }],
    github: [collection, 'POST', { sourceType: 'github', source: form.get('url') }],
    index: [`${path}/index`, 'POST', {}],
    rename: [path, 'PATCH', { name: form.get('name') }],
    remove: [path, 'DELETE', {}],
    services: [`${path}/dependencies`, 'PUT', { services: (form.get('services') ?? '').split(',').map((value) => value.trim()).filter(Boolean) }],
  };
  if (!Object.hasOwn(writes, intent)) return { message: 'Unknown operation.' };
  const [url, method, data] = writes[intent];
  try {
    await api(url, { method, data, signal: request.signal });
    return { saved: true };
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

function SectionHeader({ project, title, children }) {
  const base = projectPage(project.id);
  return (
    <>
      <Link className="nav-link" to={base}>← {project.name}</Link>
      <div className="page-heading"><h1>{title}</h1><div className="row">{children}</div></div>
    </>
  );
}

function RepositoryRegistration({ samples, repositories }) {
  const sampleForm = useFetcher();
  const githubForm = useFetcher();
  const available = samples.filter(({ key }) => !repositories.some((repo) => repo.sourceType === 'sample' && repo.source === key));
  return (
    <section className="surface panel">
      <h2>Add a repository</h2>
      <div className="intelligence-grid">
        <sampleForm.Form method="post" className="form-stack">
          {available.length ? (
            <>
              <label>Sample repository<select name="sample">{available.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}</select></label>
              <button className="button button-primary" name="intent" value="sample" disabled={sampleForm.state !== 'idle'}>
                {sampleForm.state !== 'idle' ? 'Adding…' : 'Load sample'}
              </button>
            </>
          ) : <p className="muted">All bundled samples are registered.</p>}
          <ErrorNotice error={sampleForm.data?.message ? sampleForm.data : null} />
        </sampleForm.Form>
        <githubForm.Form method="post" className="form-stack">
          <label>Public GitHub URL<input type="url" name="url" placeholder="https://github.com/owner/repository" required maxLength={170} /></label>
          <button className="button" name="intent" value="github" disabled={githubForm.state !== 'idle'}>
            {githubForm.state !== 'idle' ? 'Adding…' : 'Add GitHub repository'}
          </button>
          <ErrorNotice error={githubForm.data?.message ? githubForm.data : null} />
        </githubForm.Form>
      </div>
    </section>
  );
}

function RepositoryCard({ repo, canWrite, isHighlighted }) {
  const request = useFetcher();
  const inFlight = request.state !== 'idle';
  const indexing = repo.status === 'indexing' || (inFlight && request.formData?.get('intent') === 'index');

  useEffect(() => {
    if (isHighlighted) {
      const element = document.getElementById(`repository-${repo.id}`);
      if (element) element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isHighlighted, repo.id]);

  return (
    <section className="surface panel repository-card" id={`repository-${repo.id}`} tabIndex={-1}>
      <div className="row spread">
        <h2>{repo.name}</h2>
        <span className={`role ${repo.status === 'indexed' && !indexing ? 'success' : ''}`} role="status">{indexing ? 'Indexing' : repo.status}</span>
      </div>
      <p className="muted repository-source">{repo.sourceType === 'sample' ? 'Bundled sample' : repo.source}</p>
      <dl className="repository-stats">
        <div><dt>Files</dt><dd>{repo.fileCount}</dd></div>
        <div><dt>Chunks</dt><dd>{repo.chunkCount}</dd></div>
        <div><dt>Last indexed</dt><dd>{formatDate(repo.indexedAt)}</dd></div>
      </dl>
      {repo.revision && <p className="mono revision">Revision <span>{repo.revision}</span></p>}
      {repo.indexError && <ErrorNotice error={{ message: repo.indexError }} />}
      {request.data?.message && request.data.message !== repo.indexError && <ErrorNotice error={request.data} />}
      {canWrite && (
        <>
          <request.Form method="post" className="row repository-actions">
            <input type="hidden" name="repositoryId" value={repo.id} />
            <button className="button button-primary" name="intent" value="index" disabled={indexing || inFlight}>
              {indexing ? 'Indexing…' : repo.revision ? 'Reindex' : 'Index repository'}
            </button>
          </request.Form>
          <details className="repository-settings">
            <summary>Repository settings</summary>
            <request.Form method="post" className="form-stack">
              <input type="hidden" name="repositoryId" value={repo.id} />
              <label>Repository name<input name="name" defaultValue={repo.name} required maxLength={100} /></label>
              <button className="button" name="intent" value="rename" disabled={inFlight}>Save name</button>
            </request.Form>
            <request.Form method="post" className="form-stack">
              <input type="hidden" name="repositoryId" value={repo.id} />
              <label>Service dependencies<input name="services" defaultValue={repo.manualServices.join(', ')} maxLength={2000} aria-describedby={`service-hint-${repo.id}`} /></label>
              <p id={`service-hint-${repo.id}`} className="muted hint">Separate service or package names with commas.</p>
              <button className="button" name="intent" value="services" disabled={inFlight}>Save dependencies</button>
            </request.Form>
            <details className="repository-settings">
              <summary>Remove repository</summary>
              <request.Form method="post" className="form-stack">
                <input type="hidden" name="repositoryId" value={repo.id} />
                <button className="button button-danger" name="intent" value="remove" disabled={inFlight}>Confirm removal</button>
              </request.Form>
            </details>
          </details>
        </>
      )}
    </section>
  );
}

export function Repositories() {
  const { project, samples, repositories } = useLoaderData();
  const canWrite = project.role !== 'reviewer';
  const base = projectPage(project.id);
  const refresh = useRevalidator();
  const [searchParams] = useSearchParams();
  const requestedRepoId = searchParams.get('repo');
  const requestedRepo = repositories.find((repo) => repo.id === requestedRepoId);
  const isMissingRepo = requestedRepoId && !requestedRepo;
  return (
    <>
      <SectionHeader project={project} title="Repositories">
        <Link className="nav-link" to={`${base}/dependencies`}>Dependencies</Link>
        <Link className="button" to={`${base}/context`}>Open Context Lab</Link>
      </SectionHeader>
      {canWrite && <RepositoryRegistration samples={samples} repositories={repositories} />}
      <div className="row spread inventory-heading">
        <h2>Registered repositories</h2>
        <button className="button" disabled={refresh.state !== 'idle'} onClick={() => refresh.revalidate()}>{refresh.state === 'idle' ? 'Refresh' : 'Refreshing…'}</button>
      </div>
      {isMissingRepo && (
        <section className="surface panel" role="status" aria-live="polite">
          <h2>Repository not available</h2>
          <p className="muted">This link does not match an active repository in this project.</p>
          <Link className="button" to={base + '/repositories'}>Back to repositories</Link>
        </section>
      )}
      {repositories.length
        ? <div className="intelligence-grid">{repositories.map((repo) => <RepositoryCard key={repo.id} repo={repo} canWrite={canWrite} isHighlighted={repo.id === requestedRepoId} />)}</div>
        : <p className="surface panel muted">There are no repositories in this project. {canWrite && 'Load a bundled sample or enter a public GitHub URL.'}</p>}
    </>
  );
}

export async function dependenciesLoader({ params, request }) {
  const base = projectApi(params.projectId);
  const [{ project }, { graph }] = await Promise.all([load(base, request), load(`${base}/dependencies`, request)]);
  return { project, graph };
}

export function Dependencies() {
  const { project, graph } = useLoaderData();
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const label = (id) => {
    const node = nodes.get(id);
    return node?.repositoryId ? `${nodes.get(`repository:${node.repositoryId}`)?.label} / ${node.label}` : node?.label ?? id;
  };
  const edges = graph.edges.filter(({ kind }) => kind !== 'contains');
  return (
    <>
      <SectionHeader project={project} title="Dependencies">
        <Link className="button" to={`${projectPage(project.id)}/repositories`}>Repositories</Link>
      </SectionHeader>
      <section className="surface panel">
        <h2>Dependency relationships</h2>
        <p className="muted">Review inferred imports and services registered by project members.</p>
        {edges.length ? (
          <ul className="dependency-edges">
            {edges.map((edge, index) => <li key={`${edge.source}-${edge.target}-${index}`}>
              <strong>{label(edge.source)}</strong><span aria-hidden="true"> → </span><span className="sr-only"> depends on </span><span>{label(edge.target)}</span>
              <span className="role">{edge.kind} · {edge.origin}</span>
            </li>)}
          </ul>
        ) : <p className="muted member-empty">No dependency relationships found.</p>}
      </section>
    </>
  );
}

export async function contextLoader({ params, request }) {
  const base = projectApi(params.projectId);
  const id = new URL(request.url).searchParams.get('run');
  const [{ project }, { repositories }, { runs }, detail] = await Promise.all([
    load(base, request), load(`${base}/repositories`, request), load(`${base}/context-runs`, request),
    id ? load(`${base}/context-runs/${encodeURIComponent(id)}`, request) : null,
  ]);
  return { project, repositories, runs, run: detail?.run };
}

export async function contextAction({ params, request }) {
  const form = await request.formData();
  try {
    const { run } = await api(`${projectApi(params.projectId)}/context-runs`, {
      method: 'POST', signal: request.signal,
      data: {
        prompt: form.get('prompt'), repositoryIds: form.getAll('repositoryId'),
        tokenBudget: Number(form.get('budget')), resultLimit: Number(form.get('resultLimit')),
      },
    });
    return redirect(`${projectPage(params.projectId)}/context?run=${run.id}`);
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

function ContextForm({ repositories, run }) {
  const busy = useNavigation().state !== 'idle';
  const error = useActionData();
  const sources = repositories.filter(({ revision }) => revision);
  const selected = new Set(run ? run.selections.map(({ repository }) => repository) : sources.slice(0, 2).map(({ id }) => id));
  return (
    <section className="surface panel">
      <h2>Development task</h2>
      {!sources.length ? <p className="muted">Index a repository before retrieving context.</p> : (
        <Form method="post" className="form-stack">
          <ErrorNotice error={error} />
          <label>Task description<textarea name="prompt" rows={4} minLength={3} maxLength={1200} required defaultValue={run?.prompt}
            placeholder="Update the payment API response without breaking checkout" /></label>
          <fieldset className="sources">
            <legend>Indexed repositories <span className="muted">(select up to six)</span></legend>
            {sources.map((repo) => <label key={repo.id}><input type="checkbox" name="repositoryId" value={repo.id} defaultChecked={selected.has(repo.id)} />{repo.name}</label>)}
          </fieldset>
          <div className="intelligence-grid">
            <label>Token budget<input type="number" name="budget" min={1} max={16000} required defaultValue={run?.tokenBudget ?? 600} /></label>
            <label>Result limit<input type="number" name="resultLimit" min={1} max={20} required defaultValue={run?.resultLimit ?? 8} /></label>
          </div>
          <button className="button button-primary" disabled={busy}>{busy ? 'Retrieving…' : 'Retrieve context'}</button>
        </Form>
      )}
    </section>
  );
}

function ExportControls({ run }) {
  const [feedback, setFeedback] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(run.exportText);
      setFeedback('Context copied.');
    } catch {
      setFeedback('Could not copy. Download the context instead.');
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([run.exportText], { type: 'text/plain;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'nxttraceiq-context.txt';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="row">
    <button className="button" onClick={copy}>Copy context</button>
    <button className="button button-primary" onClick={download}>Download context</button>
    {feedback && <p role="status" className="muted">{feedback}</p>}
  </div>;
}

function ContextResult({ run }) {
  const results = run.results ?? [];
  return (
    <section className="surface panel context-result">
      <div className="row spread"><h2>Retrieved context</h2><span className="muted mono">{run.encoding}</span></div>
      <dl className="context-metrics">
        <div><dt>Run token budget</dt><dd>{run.tokenBudget?.toLocaleString() ?? 'N/A'}</dd></div>
        <div><dt>Retrieval latency</dt><dd>{Number.isFinite(run.latencyMs) ? `${run.latencyMs.toFixed(1)} ms` : 'N/A'}</dd></div>
      </dl>
      <p className="muted">Baseline includes every eligible chunk from the selected revisions. Removed {run.duplicates} duplicate {run.duplicates === 1 ? 'candidate' : 'candidates'} ({run.duplicateTokens} source tokens).</p>
      {run.message && <p className="notice" role="status">{run.message}</p>}
      <TokenComparison baselineTokens={run.baselineTokens} optimizedTokens={run.optimizedTokens} />
      {!!results.length && (
        <>
          <ExportControls key={run.id} run={run} />
          <ul className="context-sources">
            {results.map((result) => (
              <li key={`${result.repositoryId}:${result.path}:${result.startLine}`}>
                <details>
                  <summary><strong>{result.path}</strong> <span className="muted">· lines {result.startLine}–{result.endLine}</span></summary>
                  <p className="mono revision">{result.repository} · {result.revision}</p>
                  <p className="muted">Rank score {result.score.toFixed(2)} · dependency boost {result.dependencyBoost.toFixed(2)}</p>
                  <pre tabIndex={0}><code>{result.content}</code></pre>
                </details>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

export function ContextLab() {
  const { project, repositories, runs, run } = useLoaderData();
  const base = projectPage(project.id);
  return (
    <>
      <SectionHeader project={project} title="Context Lab">
        <Link className="button" to={`${base}/repositories`}>Manage repositories</Link>
        {run && <Link className="button button-primary" to={`${base}/verification?context=${run.id}`}>Verify a change with this context</Link>}
      </SectionHeader>
      <div className="context-layout">
        <div className="context-main">
          {project.role !== 'reviewer' && <ContextForm key={run?.id ?? 'new'} repositories={repositories} run={run} />}
          {run ? <ContextResult key={project.id} run={run} /> : <p className="surface panel muted">Select a saved run to inspect its context. {project.role !== 'reviewer' && 'Run a development task to generate new context.'}</p>}
        </div>
        <aside className="surface panel context-history" aria-labelledby="history-title">
          <h2 id="history-title">Recent runs</h2>
          {runs.length ? <ul>{runs.map((item) => (
            <li key={item.id}><Link className="nav-link" to={`?run=${item.id}`} aria-current={item.id === run?.id ? 'page' : undefined}>{item.prompt}</Link>
              <p className="muted">{formatDate(item.createdAt)} · {item.optimizedTokens} tokens</p></li>
          ))}</ul> : <p className="muted">No context runs yet.</p>}
        </aside>
      </div>
    </>
  );
}
