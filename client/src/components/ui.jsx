import { ProjectFrame } from './ProjectNavigation.jsx';
import { Link, useFetcher, useNavigation, useRevalidator, useRouteError } from 'react-router';

export function Brand() {
  return <Link className="brand" to="/">NxtTrace<span>IQ</span></Link>;
}

export function ErrorNotice({ error }) {
  if (!error) return null;
  return (
    <div className="notice error" role="alert">
      <p>{error.message}</p>
      {error.details?.length > 0 && (
        <ul>{error.details.map(({ field, message }, index) => (
          <li key={`${field}-${index}`}>{field ? `${field}: ` : ''}{message}</li>
        ))}</ul>
      )}
    </div>
  );
}

export function RouteError() {
  const error = useRouteError();
  const revalidator = useRevalidator();
  return (
    <main className="workspace">
      <h1>Could not load this page</h1>
      <ErrorNotice error={{ ...error, message: error?.message || error?.statusText || 'Page unavailable.' }} />
      <div className="row">
        <button className="button" onClick={() => revalidator.revalidate()} disabled={revalidator.state !== 'idle'}>Try again</button>
        <Link className="nav-link" to="/">Go to home</Link>
      </div>
    </main>
  );
}

export function WorkspaceSkeleton() {
  return <div className="workspace" role="status" aria-label="Loading workspace">
    <div className="skeleton skeleton-heading" /><div className="skeleton skeleton-card" /><div className="skeleton skeleton-card" />
  </div>;
}

export function Shell({ children, user, projects }) {
  const navigation = useNavigation();
  const logout = useFetcher();
  const signingOut = logout.state !== 'idle';
  return (
    <>
      <header className="app-header">
        <div className="app-header-inner">
          <Brand />
          <nav aria-label="Workspace" className="row">
            <Link className="nav-link" to="/workspace">Projects</Link>
            <span className="muted account-name">{user.name}</span>
            <logout.Form method="post" action="/workspace/logout">
              <button className="button" disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
            </logout.Form>
          </nav>
        </div>
      </header>
      <main aria-busy={navigation.state !== 'idle'}>
        <ProjectFrame projects={projects}>
          {navigation.state === 'loading' && <div className="skeleton skeleton-bar" role="status" aria-label="Loading page" />}
          <ErrorNotice error={logout.data} />
          {children}
        </ProjectFrame>
      </main>
    </>
  );
}
