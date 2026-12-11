import { useRef } from 'react';
import { Link, redirect, useFetcher, useLoaderData } from 'react-router';
import { actionError, api, load } from '../api.js';
import { ErrorNotice } from '../components/ui.jsx';

export async function demoAction({ request }) {
  try {
    const { project } = await api('/projects/demo', { method: 'POST', data: {}, signal: request.signal });
    return redirect(`/workspace/projects/${project.id}/guide`);
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

export function SampleWorkspace() {
  const dialog = useRef(null);
  const fetcher = useFetcher();
  const busy = fetcher.state !== 'idle';
  return <>
    <button className="button" type="button" onClick={() => dialog.current?.showModal()}>Try sample workspace</button>
    <dialog ref={dialog} className="surface panel app-dialog" aria-labelledby="sample-dialog-title">
      <h2 id="sample-dialog-title">Initialize a sample workspace</h2>
      <p className="muted">Set up a separate project with bundled repositories and synthetic API contracts. You can safely reopen it from this button.</p>
      <ErrorNotice error={fetcher.data?.message ? fetcher.data : null} />
      <fetcher.Form method="post" action="/workspace/initialize-demo" className="row dialog-actions">
        <button className="button" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
        <button className="button button-primary" disabled={busy}>{busy ? 'Setting up…' : 'Initialize sample workspace'}</button>
      </fetcher.Form>
    </dialog>
  </>;
}

export async function demoGuideLoader({ params, request }) {
  const base = `/projects/${params.projectId}`;
  const [{ project }, { contracts }] = await Promise.all([load(base, request), load(`${base}/contracts`, request)]);
  if (!project.demo) return redirect(`/workspace/projects/${project.id}/dashboard`);
  return { project, contract: contracts.find((entry) => entry.demoFixture) };
}

export function DemoGuide() {
  const { project, contract } = useLoaderData();
  const base = `/workspace/projects/${project.id}`;
  return <>
    <div className="page-heading"><div><h1>Evaluator guide</h1><p className="muted">Sample workspace · Synthetic demo data</p></div>
      <Link className="button" to={`${base}/dashboard`}>Engineering overview</Link></div>
    <ol className="guide-steps">
      <li className="surface panel"><h2>Index the bundled repositories</h2>
        <p className="muted">Index Payments API and Storefront. Storefront imports the Payment API package, so it will appear as a potential direct consumer.</p>
        <Link className="button button-primary" to={`${base}/repositories`}>Open repositories</Link>
      </li>
      <li className="surface panel"><h2>Generate and export context</h2>
        <p className="muted">Select Payments API and Storefront. Try “Update the payment API response without breaking frontend checkout” with a 350-token budget. Inspect a source preview and download the export.</p>
        <Link className="button" to={`${base}/context`}>Open Context Lab</Link>
      </li>
      <li className="surface panel"><h2>Compare the payment contracts</h2>
        <p className="muted">From the context result, select “Verify a change with this context.” Choose Original and Breaking to inspect the removed response field. Try Original and Compatible for a case that can become Ready.</p>
        <p className="muted">Use <code>Payment contract: checkout-accepts-response</code> for the required test case.</p>
        <Link className="button" to={`${base}/verification${contract ? `?contract=${contract.id}` : ''}`}>View bundled contracts</Link>
      </li>
      <li className="surface panel"><h2>Attach evidence and review</h2>
        <p className="muted">In the compatible report, attach the labeled synthetic passing report. Observe the move from Needs Review to Ready, then record an owner review. Opening the breaking report still shows Blocked.</p>
        <Link className="button" to={`${base}/verification`}>Open verification history</Link>
      </li>
      <li className="surface panel"><h2>Inspect project activity and metrics</h2>
        <p className="muted">The timeline shows persisted events for your actions. The overview summarizes the project’s actual runs, including runs of synthetic scenarios.</p>
        <div className="row"><Link className="button" to={`${base}/activity`}>Open activity timeline</Link>
          <Link className="button" to={`${base}/dashboard`}>Open overview</Link></div>
      </li>
    </ol>
  </>;
}
