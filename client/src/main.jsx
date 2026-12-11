import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Outlet, redirect, RouterProvider, ScrollRestoration, useLoaderData } from 'react-router';
import { actionError, api, load } from './api.js';
import { RouteError, Shell, WorkspaceSkeleton } from './components/ui.jsx';
import { Account, accountAction } from './pages/Account.jsx';
import { ContextLab, Dependencies, Repositories, contextAction, contextLoader, dependenciesLoader, repositoriesAction, repositoriesLoader } from './pages/Intelligence.jsx';
import { Landing } from './pages/Landing.jsx';
import { createAction, NewProject, projectAction, ProjectDetail, ProjectList } from './pages/Projects.jsx';
import { Verification, VerificationDetail, verificationLoader, verificationAction, verificationDetailLoader, evidenceAction, versionDocumentLoader } from './pages/Verification.jsx';
import { Activity, Actions, Dashboard, actionsLoader, activityLoader, dashboardAction, dashboardLoader } from './pages/Dashboard.jsx';
import { DemoGuide, demoAction, demoGuideLoader } from './pages/Demo.jsx';
import './styles.css';

function Workspace() {
  const { user, projects } = useLoaderData();
  return <Shell user={user} projects={projects}><Outlet /></Shell>;
}

const router = createBrowserRouter([{
  element: <><Outlet /><ScrollRestoration /></>,
  errorElement: <RouteError />,
  hydrateFallbackElement: <WorkspaceSkeleton />,
  children: [
    { index: true, element: <Landing /> },
    { path: 'login', element: <Account key="login" />, action: accountAction(false) },
    { path: 'register', element: <Account key="register" register />, action: accountAction(true) },
    {
      path: 'workspace',
      id: 'workspace',
      async loader({ request }) {
        const [{ user }, { projects }] = await Promise.all([load('/auth/session', request), load('/projects', request)]);
        return { user, projects };
      },
      element: <Workspace />,
      children: [
        { index: true, element: <ProjectList /> },
        { path: 'initialize-demo', loader: () => redirect('/workspace'), action: demoAction },
        { path: 'new', action: createAction, element: <NewProject /> },
        {
          path: 'projects/:projectId',
          async loader({ request, params }) {
            return {
              ...await load(`/projects/${params.projectId}`, request),
              justCreated: new URL(request.url).searchParams.get('created') === '1',
            };
          },
          action: projectAction,
          element: <ProjectDetail />,
        },
        { path: 'projects/:projectId/dashboard', loader: dashboardLoader, action: dashboardAction, element: <Dashboard /> },
        { path: 'projects/:projectId/activity', loader: activityLoader, element: <Activity /> },
        { path: 'projects/:projectId/actions', loader: actionsLoader, element: <Actions /> },
        { path: 'projects/:projectId/guide', loader: demoGuideLoader, element: <DemoGuide /> },
        { path: 'projects/:projectId/repositories', loader: repositoriesLoader, action: repositoriesAction, element: <Repositories /> },
        { path: 'projects/:projectId/dependencies', loader: dependenciesLoader, element: <Dependencies /> },
        { path: 'projects/:projectId/context', loader: contextLoader, action: contextAction, element: <ContextLab /> },
        { path: 'projects/:projectId/verification', loader: verificationLoader, action: verificationAction, element: <Verification /> },
        { path: 'projects/:projectId/verification/document', loader: versionDocumentLoader },
        { path: 'projects/:projectId/verification/:verificationId', loader: verificationDetailLoader, action: evidenceAction, element: <VerificationDetail /> },
        {
          path: 'logout',
          loader: () => redirect('/workspace'),
          async action({ request }) {
            try {
              await api('/auth/logout', { method: 'POST', signal: request.signal });
            } catch (error) {
              return actionError(error);
            }
            return redirect('/login');
          },
        },
      ],
    },
  ],
}]);

createRoot(document.getElementById('root')).render(<RouterProvider router={router} />);
