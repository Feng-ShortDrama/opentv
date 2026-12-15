import {
  Navigate,
  createBrowserRouter,
  useParams,
  type RouteObject,
} from 'react-router';
import { useAppStore } from '../store/useAppStore';
import {
  AssetsPage,
  CanvasPage,
  CommunityPage,
  HomePage,
  McpPage,
  NotFoundPage,
  PluginsPage,
  ProjectsPage,
  SettingsPage,
  StoryboardPage,
  UsagePage,
  WorkspaceLayout,
} from './lazyPages';
import { buildWorkspacePath } from './paths';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const HomeShell = lazyWithRetry(
  () => import('../components/home/HomeShell').then(m => ({ default: m.HomeShell })),
  { name: 'HomeShell' },
);

function ProjectIndexRedirect() {
  const { projectId } = useParams<{ projectId: string }>();
  const project = useAppStore((s) =>
    projectId ? s.projects.find((p) => p.id === projectId) : undefined,
  );
  if (!projectId) {
    return <Navigate to="/" replace />;
  }
  const defaultCanvasId = project?.activeCanvasId ?? project?.canvases?.[0]?.id;
  return <Navigate to={buildWorkspacePath(projectId, 'canvas', defaultCanvasId)} replace />;
}

export const appRoutes: RouteObject[] = [
  {
    path: '/',
    lazy: async () => ({ Component: (await import('../layouts/RootLayout')).RootLayout }),
    children: [
      {
        path: 'settings/:section?',
        element: <SettingsPage />,
      },
      {
        path: 'projects/:projectId',
        element: <WorkspaceLayout />,
        children: [
          { index: true, element: <ProjectIndexRedirect /> },
          { path: 'canvas/:canvasId?', element: <CanvasPage /> },
          { path: 'storyboard/:canvasId?', element: <StoryboardPage /> },
        ],
      },
      {
        element: <HomeShell />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'assets', element: <AssetsPage /> },
          { path: 'mcp-hub', element: <McpPage /> },
          { path: 'plugins', element: <PluginsPage /> },
          { path: 'usage', element: <UsagePage /> },
          { path: 'academy', element: <CommunityPage mode="academy" /> },
          { path: 'featured', element: <CommunityPage mode="featured" /> },
          { path: 'challenge', element: <CommunityPage mode="challenge" /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];

export function createAppRouter(basename?: string) {
  return createBrowserRouter(appRoutes, { basename });
}
