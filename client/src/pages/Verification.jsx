import { lazy, Suspense, useState } from 'react';
import { Form, Link, redirect, useActionData, useFetcher, useLoaderData, useNavigation } from 'react-router';
import { actionError, api, load } from '../api.js';
import { ErrorNotice } from '../components/ui.jsx';

const ImpactGraph = lazy(() => import('../components/ImpactGraph.jsx'));
const projectApi = (id) => `/projects/${id}`;
const projectPage = (id) => `/workspace/projects/${id}`;
const dateTime = (value) => new Date(value).toLocaleString();
const reviewLabels = { pending: 'Pending review', approved: 'Approved', acknowledged: 'Acknowledged', changes_requested: 'Changes requested' };
const readinessLabels ={ ready: 'Ready', blocked: 'Blocked', needs_review: 'Needs Review' };

export async function verificationLoader({ params, request }) {
  const base = projectApi(params.projectId);
  const search = new URL(request.url).searchParams;
  const contractId = search.get('contract');
  const contextId = search.get('context');
  const [{ project }, { repositories }, { contracts }, { runs }, { verifications }] = await Promise.all([
    load(base, request), load(`${base}/repositories`, request), load(`${base}/contracts`, request),
    load(`${base}/context-runs`, request), load(`${base}/verifications`, request),
  ]);
  const selected = contracts.find(({ id }) => id === contractId) ?? contracts[0];
  const { versions } = selected ? await load(`${base}/contracts/${selected.id}/versions`, request) : { versions: [] };
  const linked = contextId && !runs.some(({ id }) => id === contextId)
    ? (await load(`${base}/context-runs/${encodeURIComponent(contextId)}`, request)).run : null;
  return { project, repositories, contracts, runs: linked ? [linked, ...runs] : runs, verifications, selected, versions, contextId };
}

async function uploaded(form, field, max) {
  const file = form.get(field);
  if (!(file instanceof File) || !file.size) throw new Error('Choose a file to upload.');
  if (file.size > max) throw new Error(`Choose a file no larger than ${Math.floor(max / 1024)} KiB.`);
  return { name: file.name, text: await file.text() };
}

function requiredSuites(source) {
  return source.trim().split('\n').filter((line) => line.trim()).map((line) => {
    const offset = line.indexOf(':');
    if (offset === -1) throw new Error('Enter required suites as Suite name: case-one, case-two.');
    return { suite: line.slice(0, offset).trim(), cases: line.slice(offset + 1).split(',').map((item) => item.trim()) };
  });
}

export async function verificationAction({ params, request }) {
  const base = projectApi(params.projectId);
  const form = await request.formData();
  const intent = form.get('intent');
  const param = (key) => form.get(key)?.trim() || undefined;
  const options = { method: 'POST', signal: request.signal };
  try {
    if (intent === 'register') {
      const { contract } = await api(`${base}/contracts`, { ...options, data: {
        name: param('name'), description: param('description'), repositoryId: param('repositoryId'), service: param('service'),
      } });
      const search = new URL(request.url).searchParams;
      search.set('contract', contract.id);
      return redirect(`${projectPage(params.projectId)}/verification?${search}`);
    }
    if (intent === 'update-contract') {
      await api(`${base}/contracts/${encodeURIComponent(param('contractId'))}`, {
        ...options, method: 'PATCH', data: { name: param('name'), description: form.get('description') },
      });
      return { saved: true };
    }
    if (intent === 'upload') {
      const file = await uploaded(form, 'spec', 48 * 1024);
      if (!/\.(json|yml|yaml)$/i.test(file.name)) throw new Error('Choose an OpenAPI JSON or YAML file.');
      await api(`${base}/contracts/${encodeURIComponent(param('contractId'))}/versions`, { ...options, data: {
        format: /\.json$/i.test(file.name) ? 'json' : 'yaml', source: file.text, label: param('label'), revision: param('revision'),
      } });
      return { saved: true };
    }
    if (intent === 'verify') {
      const { verification } = await api(`${base}/verifications`, { ...options, data: {
        contractId: param('contractId'), originalVersionId: param('original'), updatedVersionId: param('updated'),
        contextRunId: param('contextRunId'), requiredSuites: requiredSuites(form.get('requiredSuites')),
      } });
      return redirect(`${projectPage(params.projectId)}/verification/${verification.id}`);
    }
    return { message: 'Unknown operation.' };
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

function fetcherError(fetcher) {
  return fetcher.data?.message ? fetcher.data : undefined;
}

function ContractRegistration({ repositories }) {
  const fetcher = useFetcher();
  return (
    <section className="surface panel">
      <h2>Register an API contract</h2>
      <p className="muted">Associate the API with a repository, a named service, or both.</p>
      <fetcher.Form method="post" className="form-stack">
        <label>API name<input name="name" required maxLength={120} placeholder="Payment API" /></label>
        <label>Description<textarea name="description" rows={2} maxLength={500} /></label>
        <div className="intelligence-grid">
          <label>Associated repository
            <select name="repositoryId"><option value="">None</option>{repositories.map((repo) => <option key={repo.id} value={repo.id}>{repo.name}</option>)}</select>
          </label>
          <label>Service name<input name="service" maxLength={120} placeholder="@nxtdemo/payments" /></label>
        </div>
        <ErrorNotice error={fetcherError(fetcher)} />
        <button className="button" name="intent" value="register" disabled={fetcher.state !== 'idle'}>
          {fetcher.state !== 'idle' ? 'Registering…' : 'Register API'}
        </button>
      </fetcher.Form>
    </section>
  );
}

function VersionUpload({ contract }) {
  const fetcher = useFetcher();
  const metadata = useFetcher();
  return (
    <section className="surface panel">
      <h2>Upload contract version</h2>
      <p className="muted">Upload the original and updated OpenAPI 3.0 files separately. Then choose their roles when running the comparison.</p>
      <fetcher.Form method="post" encType="multipart/form-data" className="form-stack">
        <input type="hidden" name="contractId" value={contract.id} />
        <label>OpenAPI file<input type="file" name="spec" accept=".json,.yaml,.yml" required /></label>
        <div className="intelligence-grid">
          <label>Version label <span className="muted">(optional)</span><input name="label" maxLength={80} placeholder="Defaults to info.version" /></label>
          <label>Source revision <span className="muted">(optional)</span><input name="revision" maxLength={64} placeholder="Defaults to the indexed revision" /></label>
        </div>
        <ErrorNotice error={fetcherError(fetcher)} />
        {fetcher.data?.saved && <p role="status" className="success">Version saved.</p>}
        <button className="button" name="intent" value="upload" disabled={fetcher.state !== 'idle'}>
          {fetcher.state !== 'idle' ? 'Validating and saving…' : 'Save contract version'}
        </button>
      </fetcher.Form>
      <details className="repository-settings">
        <summary>Edit API details</summary>
        <metadata.Form method="post" className="form-stack">
          <input type="hidden" name="contractId" value={contract.id} />
          <label>API name<input name="name" defaultValue={contract.name} required maxLength={120} /></label>
          <label>Description<textarea name="description" defaultValue={contract.description} rows={2} maxLength={500} /></label>
          <ErrorNotice error={fetcherError(metadata)} />
          {metadata.data?.saved && <p role="status" className="success">API details saved.</p>}
          <button className="button" name="intent" value="update-contract" disabled={metadata.state !== 'idle'}>Save API details</button>
        </metadata.Form>
      </details>
    </section>
  );
}

function VersionSelect({ title, name, versions, initial }) {
  return <label>{title}
    <select name={name} required defaultValue={initial}>
      {versions.map((version) => <option key={version.id} value={version.id}>
        {version.label} · {version.contentHash.slice(0, 10)}{version.revision ? ` · ${version.revision.slice(0, 10)}` : ''}
      </option>)}
    </select>
  </label>;
}

function CompareForm({ contract, versions, runs, contextId }) {
  const busy = useNavigation().state !== 'idle';
  const error = useActionData();
  const contexts = runs.filter((run) => !contract.repositoryId ||
    run.selections.some(({ repository }) => repository === contract.repositoryId));
  return (
    <section className="surface panel">
      <h2>Run verification</h2>
      {versions.length < 2 ? <p className="muted">Upload two versions of this API to begin.</p> : (
        <Form method="post" className="form-stack">
          <input type="hidden" name="contractId" value={contract.id} />
          <div className="intelligence-grid">
            <VersionSelect title="Original contract" name="original" versions={versions} initial={versions[1].id} />
            <VersionSelect title="Updated contract" name="updated" versions={versions} initial={versions[0].id} />
          </div>
          <label>Context Lab run <span className="muted">(optional)</span>
            <select name="contextRunId" defaultValue={contexts.some(({ id }) => id === contextId) ? contextId : ''}>
              <option value="">None</option>{contexts.map((run) => <option key={run.id} value={run.id}>{run.prompt}</option>)}
            </select>
          </label>
          {contextId && !contexts.some(({ id }) => id === contextId) &&
            <p className="muted">The linked context run did not include this API’s associated repository. Select another run or leave it unlinked.</p>}
          <label>Required test suites and cases
            <textarea name="requiredSuites" required rows={3} maxLength={4200} placeholder="Payment contract: checkout-accepts-response"
              aria-describedby="suite-format" />
          </label>
          <p className="muted hint" id="suite-format">One suite per line. Give its name, a colon, and comma-separated required case IDs.</p>
          <ErrorNotice error={error} />
          <button className="button button-primary" name="intent" value="verify" disabled={busy}>
            {busy ? 'Verifying…' : 'Run verification'}
          </button>
        </Form>
      )}
    </section>
  );
}

function VersionList({ project, contract, versions }) {
  const browser = useFetcher();
  return (
    <section className="surface panel">
      <div className="row spread"><h2>Contract versions</h2><span className="muted">{contract.name}</span></div>
      {versions.length ? <ul className="verification-list">{versions.map((version) => (
        <li key={version.id} className="row spread">
          <span><strong>{version.label}</strong> <span className="mono muted">{version.contentHash.slice(0, 12)}</span></span>
          <span className="muted">{dateTime(version.createdAt)}</span>
          <button className="button" onClick={() => browser.load(
            `${projectPage(project.id)}/verification/document?contract=${contract.id}&version=${version.id}`,
          )} disabled={browser.state !== 'idle'}>View document <span className="sr-only">{version.label}</span></button>
        </li>
      ))}</ul> : <p className="muted">No versions uploaded.</p>}
      {browser.state !== 'idle' && <p role="status">Loading document…</p>}
      {browser.data?.version && <div><h3>{browser.data.version.label}</h3><pre className="verification-json" tabIndex={0}>
        {JSON.stringify(browser.data.version.document, null, 2)}</pre></div>}
    </section>
  );
}

export async function versionDocumentLoader({ params, request }) {
  const search = new URL(request.url).searchParams;
  const contract = encodeURIComponent(search.get('contract'));
  const version = encodeURIComponent(search.get('version'));
  return load(`${projectApi(params.projectId)}/contracts/${contract}/versions/${version}`, request);
}

export function Verification() {
  const { project, repositories, contracts, runs, selected, versions, verifications, contextId } = useLoaderData();
  const write = project.role !== 'reviewer';
  const base = projectPage(project.id);
  return (
    <>
      <Link className="nav-link" to={base}>← {project.name}</Link>
      <div className="page-heading"><h1>Change Verification</h1><Link className="button" to={`${base}/context`}>Open Context Lab</Link></div>
      <div className="verification-columns">
        {write && <ContractRegistration repositories={repositories} />}
        <section className="surface panel">
          <h2>Select API</h2>
          {contracts.length ? <ul className="verification-list">{contracts.map((contract) => (
            <li key={contract.id}>
              <Link className="nav-link" aria-current={selected?.id === contract.id ? 'page' : undefined}
                to={`?contract=${contract.id}${contextId ? `&context=${contextId}` : ''}`}>{contract.name}</Link>
              {contract.description && <p className="muted">{contract.description}</p>}
            </li>
          ))}</ul> : <p className="muted">No API contracts are registered.</p>}
        </section>
      </div>
      {selected && <div className="verification-columns">
        {write && <>
          <VersionUpload key={selected.id} contract={selected} />
          <CompareForm key={`${selected.id}:${versions[0]?.id}:${contextId}`}
            contract={selected} versions={versions} runs={runs} contextId={contextId} />
        </>}
        <VersionList project={project} contract={selected} versions={versions} />
      </div>}
      <section className="surface panel">
        <h2>Recent verifications</h2>
        {verifications.length ? <ul className="verification-list">{verifications.map((item) => (
          <li key={item.id}>
            <Link className="nav-link" to={`${base}/verification/${item.id}`}>{item.contractName} · {item.original.label} → {item.updated.label}</Link>
            <p className="muted">{dateTime(item.createdAt)} · {item.summary.breaking} breaking · {item.summary.uncertain} uncertain</p>
          </li>
        ))}</ul> : <p className="muted">No verification runs yet.</p>}
      </section>
    </>
  );
}

export async function verificationDetailLoader({ params, request }) {
  const base = projectApi(params.projectId);
  const report = `${base}/verifications/${params.verificationId}`;
  const [{ project }, { verification }, { review }] = await Promise.all([
    load(base, request), load(report, request), load(`${report}/reviews`, request),
  ]);
  return { project, verification, review };
}

export async function evidenceAction({ params, request }) {
  const form = await request.formData();
  const route = `${projectApi(params.projectId)}/verifications/${params.verificationId}`;
  const requestOptions = { method: 'POST', signal: request.signal };
  try {
    if (form.get('intent') === 'review') {
      await api(`${route}/reviews`, { ...requestOptions, data: {
        basis: form.get('basis'), decision: form.get('decision'), comment: form.get('comment'),
      } });
      return { saved: true };
    }
    if (form.get('intent') === 'demo-evidence') {
      await api(`${route}/demo-evidence`, { ...requestOptions, data: { suite: form.get('suite') } });
      return { saved: true };
    }
    const file = await uploaded(form, 'evidence', 56 * 1024);
    let data;
    try {
      data = JSON.parse(file.text);
    } catch {
      throw new Error('The evidence file is malformed JSON.');
    }
    await api(`${route}/evidence`, { ...requestOptions, data });
    return { saved: true };
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

function Readiness({ readiness, revision, repositoryId, indexedRevision }) {
  const differs = repositoryId && revision && indexedRevision && revision !== indexedRevision;
  return (
    <section className={`surface panel readiness readiness-${readiness.status}`}>
      <div className="row spread"><h2>Release readiness</h2><span className="role readiness-status">{readinessLabels[readiness.status]}</span></div>
      <p className="muted">Readiness applies to this saved comparison and its bound evidence.</p>
      {(repositoryId || revision) && <dl className="verification-meta">
        <div><dt>Saved comparison revision</dt><dd className="mono">{revision ?? 'Unavailable'}</dd></div>
        {repositoryId && <div><dt>Currently indexed revision</dt><dd className="mono">{indexedRevision ?? 'Unavailable'}</dd></div>}
      </dl>}
      {differs && <p className="notice">The indexed repository is at a different revision. Run a new verification for the indexed revision.</p>}
      <ul className="verification-list">
        {readiness.reasons.map(({ code, message }, index) => <li key={`${code}-${index}`}>{message}</li>)}
      </ul>
    </section>
  );
}

function VersionDetails({ title, version }) {
  return (
    <section className="surface panel">
      <h2>{title}</h2>
      <dl className="verification-meta">
        <div><dt>Version</dt><dd>{version.label} · OpenAPI {version.openapi}</dd></div>
        <div><dt>Contract hash</dt><dd className="mono">{version.contentHash}</dd></div>
        <div><dt>Repository revision</dt><dd className="mono">{version.revision ?? 'Service-only contract'}</dd></div>
        <div><dt>Uploaded</dt><dd>{dateTime(version.createdAt)}</dd></div>
      </dl>
    </section>
  );
}

function Findings({ findings, summary }) {
  const [severity, setSeverity] = useState('all');
  const matches = findings.filter((finding) => severity === 'all' || finding.severity === severity);
  return (
    <section className="surface panel">
      <div className="row spread"><h2>Compatibility findings</h2>
        <label className="row severity-filter">Severity
          <select value={severity} onChange={(event) => setSeverity(event.target.value)}>
            {['all', 'critical', 'high', 'medium', 'info'].map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </div>
      <dl className="context-metrics">
        {Object.entries(summary).map(([name, value]) => <div key={name}><dt className="capitalize">{name}</dt><dd>{value}</dd></div>)}
      </dl>
      {matches.length ? <ul className="verification-list">{matches.map((finding) => (
        <li key={finding.id}>
          <details className="finding">
            <summary><span className={`role severity-${finding.severity}`}>{finding.severity}</span> <strong>{finding.rule}</strong>
              <span className="muted"> · {finding.method?.toUpperCase()} {finding.path ?? 'Contract'}</span></summary>
            <p className="mono revision">{finding.location}</p>
            <p>{finding.explanation}</p>
            <p className="success">{finding.remediation}</p>
            <div className="verification-columns">
              <div><h3>Previous value</h3><pre className="verification-json" tabIndex={0}>{JSON.stringify(finding.previous, null, 2)}</pre></div>
              <div><h3>Updated value</h3><pre className="verification-json" tabIndex={0}>{JSON.stringify(finding.updated, null, 2)}</pre></div>
            </div>
          </details>
        </li>
      ))}</ul> : <p className="muted">{findings.length ? 'No findings match this severity.' : 'No supported compatibility changes detected.'}</p>}
    </section>
  );
}

function Impact({ impact }) {
  return (
    <section className="surface panel">
      <h2>Potentially affected consumers</h2>
      <p className="muted">These links come from the project dependency snapshot. They identify consumers to check for this change.</p>
      {impact.incomplete && <p className="notice">The associated repository was unavailable or the graph exceeded the 30-repository analysis limit.</p>}
      {impact.consumers.length ? (
        <>
          <Suspense fallback={<p role="status">Loading diagram…</p>}><ImpactGraph impact={impact} /></Suspense>
          <ul className="verification-list">{impact.consumers.map((consumer) => (
            <li key={consumer.id}>
              <strong>{consumer.label}</strong> <span className="role">{consumer.classification}</span>
              <ul className="impact-path">{consumer.via.map((edge, index) => <li key={index} className="muted">
                {edge.sourceLabel} → {edge.targetLabel} · {edge.origin}{edge.file ? ` · ${edge.file}` : ''}
              </li>)}</ul>
            </li>
          ))}</ul>
        </>
      ) : <p className="muted member-empty">No consumer relationships were found for {impact.target.apiName} in this snapshot.</p>}
    </section>
  );
}

function template(run, { suite, cases }) {
  const contents = JSON.stringify({
    verificationId: run.id, changeDigest: run.changeDigest, contractHash: run.updated.contentHash,
    sourceRevision: run.updated.revision, suite, executedAt: new Date().toISOString(),
    counts: { passed: 0, failed: 0, skipped: cases.length },
    cases: cases.map((id) => ({ id, outcome: 'skipped' })),
  }, null, 2);
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'nxttraceiq-evidence-template.json';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Evidence({ run, canWrite, demo }) {
  const fetcher = useFetcher();
  const sample = useFetcher();
  return (
    <section className="surface panel">
      <h2>Regression evidence</h2>
      <p className="muted">Reports are user-uploaded. Download a binding template and enter the outcomes from your test runner.</p>
      <p className="mono revision">Change digest · {run.changeDigest}</p>
      <ul className="verification-list">{run.readiness.checks.map((check, index) => (
        <li key={check.suite} className="row spread">
          <span><strong>{check.suite}</strong> <span className="role">{check.status}</span></span>
          {canWrite && <button className="button" onClick={() => template(run, run.requiredSuites[index])}>Download template <span className="sr-only">{check.suite}</span></button>}
        </li>
      ))}</ul>
      {canWrite && <fetcher.Form method="post" encType="multipart/form-data" className="form-stack">
        <label>Regression evidence JSON<input type="file" name="evidence" accept=".json,application/json" required /></label>
        <ErrorNotice error={fetcherError(fetcher)} />
        {fetcher.data?.saved && <p role="status" className="success">Evidence saved. Readiness updated.</p>}
        <button className="button button-primary" disabled={fetcher.state !== 'idle'}>{fetcher.state !== 'idle' ? 'Submitting…' : 'Upload evidence'}</button>
      </fetcher.Form>}
      {demo && run.demoFixture && canWrite && <sample.Form method="post" className="form-stack">
        <p className="muted">Demonstration only. This creates a synthetic passing report for the selected suite.</p>
        <label>Demo evidence suite<select name="suite">{run.requiredSuites.map(({ suite }) => <option key={suite}>{suite}</option>)}</select></label>
        <ErrorNotice error={fetcherError(sample)} />
        {sample.data?.saved && <p role="status" className="success">Synthetic evidence saved.</p>}
        <button className="button" name="intent" value="demo-evidence" disabled={sample.state !== 'idle'}>
          {sample.state !== 'idle' ? 'Attaching…' : 'Attach synthetic passing evidence'}
        </button>
      </sample.Form>}
      {run.evidence.length ? <ul className="verification-list">
        {[...run.evidence].reverse().map((report) => <li key={report.id}>
          <details>
            <summary><strong>{report.suite}</strong> · {report.binding} · {report.counts.passed} passed / {report.counts.failed} failed / {report.counts.skipped} skipped</summary>
            <p className="muted">Executed {dateTime(report.executedAt)} · {report.provenance === 'demo-fixture' ? 'Synthetic demo evidence' : 'User-uploaded report'}</p>
            <p className="mono revision">Revision {report.sourceRevision ?? '—'} · contract {report.contractHash}</p>
            <ul>{report.cases.map((item) => <li key={item.id}>{item.id} · {item.outcome}{item.message ? ` · ${item.message}` : ''}</li>)}</ul>
          </details>
        </li>)}
      </ul> : <p className="muted member-empty">No evidence uploaded for this verification.</p>}
    </section>
  );
}

function HumanReview({ review, canReview }) {
  const submission = useFetcher();
  return <section className="surface panel">
    <div className="row spread"><h2>Human review</h2><span className="role" role="status" aria-label="Human review status">{reviewLabels[review.status]}</span></div>
    <p className="muted">Review decisions apply to the revision and evidence inspected. Technical readiness follows its own checks.</p>
    {canReview && <submission.Form method="post" className="form-stack">
      <input type="hidden" name="basis" value={review.basis} />
      <label>Review decision<select name="decision">
        <option value="acknowledged">Acknowledge</option><option value="changes_requested">Request changes</option><option value="approved">Approve</option>
      </select></label>
      <label>Review comment<textarea name="comment" required rows={3} maxLength={1500} /></label>
      <ErrorNotice error={fetcherError(submission)} />
      {submission.data?.saved && <p role="status" className="success">Review recorded.</p>}
      <button className="button button-primary" name="intent" value="review" disabled={submission.state !== 'idle'}>
        {submission.state === 'idle' ? 'Record review' : 'Recording…'}
      </button>
    </submission.Form>}
    {review.history.length ? <ul className="verification-list">
      {review.history.map((entry) => <li key={entry.id}>
        <div className="row"><strong>{reviewLabels[entry.decision]}</strong>
          {entry.stale && <span className="role review-stale">Stale</span>}
          <span className="muted">{entry.reviewer ?? 'Project member'} · {dateTime(entry.timestamp)}</span></div>
        <p>{entry.comment}</p>
        <p className="mono revision">Revision {entry.revision ?? 'Service-only'} · digest {entry.changeDigest}</p>
      </li>)}
    </ul> : <p className="muted member-empty">No review decisions yet.</p>}
  </section>;
}

export function VerificationDetail() {
  const { project, verification: run, review } = useLoaderData();
  const base = projectPage(project.id);
  return (
    <div className="verification-report">
      <Link className="nav-link" to={`${base}/verification?contract=${run.contractId}`}>← Change Verification</Link>
      <div className="page-heading">
        <div><h1>{run.contractName}</h1><p className="muted">Verification report · {dateTime(run.createdAt)}</p></div>
        {run.contextRunId && <Link className="button" to={`${base}/context?run=${run.contextRunId}`}>Open linked context run</Link>}
      </div>
      <Readiness readiness={run.readiness} revision={run.updated.revision} repositoryId={run.repositoryId} indexedRevision={review.indexedRevision} />
      <div className="verification-columns"><VersionDetails title="Original contract" version={run.original} />
        <VersionDetails title="Updated contract" version={run.updated} /></div>
      <Findings findings={run.findings} summary={run.summary} />
      <Impact key={run.id} impact={run.impact} />
      <Evidence key={run.id} run={run} canWrite={project.role !== 'reviewer'} demo={project.demo} />
      <HumanReview key={run.id} review={review} canReview={['owner', 'reviewer'].includes(project.role)} />
    </div>
  );
}
