import { Link, NavLink, useLocation, useMatch, useNavigate } from 'react-router';

const tools = [
  ['/dashboard', 'Overview'], ['/repositories', 'Repositories'], ['/context', 'Context Lab'],
  ['/verification', 'Change Verification'], ['/actions', 'Action Center'], ['/activity', 'Activity'],
  ['/dependencies', 'Dependencies'], ['', 'Project settings'],
];

function NavigationLinks({ base, project }) {
  return <nav aria-label="Project navigation" className="tool-navigation">
    <NavLink to="/workspace" end>All projects</NavLink>
    {project && tools.map(([path, name]) => <NavLink key={path} to={base + path}
      end={path !== '/verification'}>{name}</NavLink>)}
    {project?.demo && <NavLink to={base + '/guide'}>Evaluator guide</NavLink>}
  </nav>;
}

export function ProjectFrame({ projects, children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const match = useMatch('/workspace/projects/:projectId/*');
  const project = projects.find(({ id }) => id === match?.params.projectId);
  const base = project ? `/workspace/projects/${project.id}` : '';
  const tail = base ? location.pathname.slice(base.length) : '';
  const active = tools.find(([path]) => path && (tail === path || tail.startsWith(path + '/')))?.[1];
  const page = active ?? (tail === '/guide' ? 'Evaluator guide' : 'Project settings');

  return (
    <div className="app-frame">
      <aside className="project-sidebar">
        {projects.length > 0 && <label className="switcher">Project
          <select aria-label="Switch project" value={project?.id ?? ''} onChange={(event) => {
            const id = event.target.value;
            navigate(id ? `/workspace/projects/${id}/dashboard` : '/workspace');
          }}>
            <option value="">All projects</option>
            {projects.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        <div className="desktop-navigation"><NavigationLinks base={base} project={project} /></div>
        <details className="mobile-navigation" key={location.pathname}>
          <summary>Workspace navigation</summary>
          <NavigationLinks base={base} project={project} />
        </details>
      </aside>
      <div className="workspace app-content">
        {project && <nav aria-label="Breadcrumb" className="breadcrumbs">
          <Link to="/workspace">Projects</Link><span aria-hidden="true">/</span>
          <Link to={base + '/dashboard'}>{project.name}</Link><span aria-hidden="true">/</span>
          <span aria-current="page">{page}</span>
        </nav>}
        {children}
      </div>
    </div>
  );
}
