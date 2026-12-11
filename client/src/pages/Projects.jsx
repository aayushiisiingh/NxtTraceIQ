import { SampleWorkspace } from './Demo.jsx';
import { Form, Link, redirect, useActionData, useFetcher, useLoaderData, useNavigation, useRouteLoaderData } from 'react-router';
import { actionError, api } from '../api.js';
import { ErrorNotice } from '../components/ui.jsx';

export async function createAction({ request }) {
  const data = Object.fromEntries(await request.formData());
  try {
    const { project } = await api('/projects', { method: 'POST', data, signal: request.signal });
    return redirect(`/workspace/projects/${project.id}?created=1`);
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

export async function projectAction({ request, params }) {
  const { intent, memberId, ...data } = Object.fromEntries(await request.formData());
  const path = `/projects/${params.projectId}`;
  const writes = {
    update: [path, 'PATCH'],
    delete: [path, 'DELETE'],
    member: [`${path}/members`, 'PUT'],
    remove: [`${path}/members/${encodeURIComponent(memberId)}`, 'DELETE'],
  };
  if (!Object.hasOwn(writes, intent)) return { message: 'Unknown operation.' };
  const [url, method] = writes[intent];

  try {
    await api(url, { method, data, signal: request.signal });
    return intent === 'delete' ? redirect('/workspace') : { saved: true };
  } catch (error) {
    return actionError(error, { protectedRoute: true });
  }
}

function ProjectFields({ project }) {
  return (
    <>
      <label>Project name<input name="name" required maxLength={100} defaultValue={project?.name} /></label>
      <label>Description <span className="muted">(optional)</span>
        <textarea name="description" rows={4} maxLength={500} defaultValue={project?.description} />
      </label>
    </>
  );
}

export function ProjectList() {
  const { projects } = useRouteLoaderData('workspace');
  return (
    <>
      <div className="page-heading">
        <div><h1>Projects</h1><p className="muted">Manage the projects you own or collaborate on.</p></div>
        <div className="row"><SampleWorkspace /><Link className="button button-primary" to="/workspace/new">New project</Link></div>
      </div>
      {projects.length ? (
        <ul className="project-grid">
          {projects.map((project) => (
            <li className="surface panel project-card" key={project.id}>
              <div className="row"><h2><Link to={`projects/${project.id}/dashboard`}>{project.name}</Link></h2><span className="role">{project.role}</span></div>
              <p className="muted">{project.description || 'No description provided.'}</p>
            </li>
          ))}
        </ul>
      ) : (
        <section className="surface panel">
          <h2>No projects yet</h2>
          <p className="muted">Create a project, or ask a project owner to add your registered email.</p>
        </section>
      )}
    </>
  );
}

export function NewProject() {
  const busy = useNavigation().state !== 'idle';
  const error = useActionData();
  return (
    <>
      <Link className="nav-link" to="/workspace">← All projects</Link>
      <div className="page-heading"><div><h1>Set up your project</h1><p className="muted">Create a workspace for repositories, context runs and reviews.</p></div></div>
      <section className="surface panel narrow-panel">
        <p className="step mono">Step 1 of 2 · Project details</p>
        <Form method="post" className="form-stack">
          <ErrorNotice error={error} />
          <ProjectFields />
          <button className="button button-primary" disabled={busy}>{busy ? 'Creating…' : 'Create project'}</button>
        </Form>
      </section>
    </>
  );
}

function EditProject({ project }) {
  const fetcher = useFetcher();
  return (
    <section className="surface panel">
      <h2>Project details</h2>
      <fetcher.Form method="post" className="form-stack">
        <ProjectFields project={project} />
        <ErrorNotice error={fetcher.data?.message ? fetcher.data : null} />
        {fetcher.data?.saved && fetcher.state === 'idle' && <p role="status" className="success">Project saved.</p>}
        <button className="button button-primary" name="intent" value="update" disabled={fetcher.state !== 'idle'}>
          {fetcher.state !== 'idle' ? 'Saving…' : 'Save changes'}
        </button>
      </fetcher.Form>
    </section>
  );
}

function MemberManagement({ members }) {
  const fetcher = useFetcher();
  const busy = fetcher.state !== 'idle';

  return (
    <section className="surface panel" id="members">
      <h2>Manage members</h2>
      <p className="muted">Developers can edit project details. Reviewers can inspect records and record verification decisions.</p>
      <fetcher.Form method="post" className="form-stack">
        <label>Registered email<input type="email" name="email" required maxLength={254} /></label>
        <label>Project role<select name="role"><option value="developer">Developer</option><option value="reviewer">Reviewer</option></select></label>
        <button className="button" name="intent" value="member" disabled={busy}>Save member</button>
      </fetcher.Form>
      {busy && <p role="status" className="muted">Updating access…</p>}
      <ErrorNotice error={fetcher.data?.message ? fetcher.data : null} />
      {fetcher.data?.saved && !busy && <p role="status" className="success">Project access updated.</p>}
      {members.length ? (
        <ul className="members">
          {members.map((member) => (
            <li key={member.id} className="row">
              <div><strong>{member.name}</strong><p className="muted">{member.email}</p></div>
              <span className="role">{member.role}</span>
              <fetcher.Form method="post">
                <input type="hidden" name="memberId" value={member.id} />
                <button className="button" name="intent" value="remove" disabled={busy} aria-label={`Remove ${member.name}`}>Remove</button>
              </fetcher.Form>
            </li>
          ))}
        </ul>
      ) : <p className="muted member-empty">No members added yet.</p>}
    </section>
  );
}

function DeleteProject() {
  const fetcher = useFetcher();
  return (
    <section className="surface panel">
      <h2>Delete project</h2>
      <p className="muted">Deleting a project removes it from every member’s workspace.</p>
      <details className="delete-details">
        <summary className="button button-danger">Delete project…</summary>
        <fetcher.Form method="post" className="form-stack">
          <ErrorNotice error={fetcher.data?.message ? fetcher.data : null} />
          <button className="button button-danger" name="intent" value="delete" disabled={fetcher.state !== 'idle'}>
            {fetcher.state !== 'idle' ? 'Deleting…' : 'Confirm deletion'}
          </button>
        </fetcher.Form>
      </details>
    </section>
  );
}

export function ProjectDetail() {
  const { project, justCreated } = useLoaderData();
  return (
    <>
      <Link className="nav-link" to="/workspace">← All projects</Link>
      <div className="page-heading"><div><h1>{project.name}</h1><p className="muted">Project workspace</p></div><span className="role">{project.role}</span></div>
      <nav className="row inventory-heading" aria-label="Project tools">
        <Link className="button" to={`/workspace/projects/${project.id}/repositories`}>Repositories</Link>
        <Link className="button button-primary" to={`/workspace/projects/${project.id}/context`}>Context Lab</Link>
        <Link className="button" to={`/workspace/projects/${project.id}/verification`}>Change Verification</Link>
      </nav>
      {justCreated && <section className="notice onboarding">
        <p className="step mono">Step 2 of 2 · Configure access</p>
        <h2>Project created</h2>
        <p className="muted">Add a developer or reviewer using their registered email, or continue with just your account.</p>
        <a className="nav-link" href="#members">Manage project access</a>
      </section>}
      <div className="detail-grid" key={project.id}>
        {project.role === 'reviewer'
          ? <section className="surface panel"><h2>Project details</h2><p className="muted">{project.description || 'No description provided.'}</p></section>
          : <EditProject project={project} />}
        {project.role === 'owner' && <MemberManagement members={project.members} />}
        {project.role === 'owner' && <DeleteProject />}
      </div>
    </>
  );
}
