import { RouterProvider } from 'react-router';
import { LoginNotice } from './components/chrome/LoginNotice';
import { IconTooltips } from './components/common/IconTooltips';
import { createAppRouter } from './router';
import { registerTrackingLoader } from './tracking/tracert';

registerTrackingLoader(() => import('./tracking/tracert-client'));

let appRouter: ReturnType<typeof createAppRouter> | null = null;

function getAppRouter() {
  if (!appRouter) {
    appRouter = createAppRouter();
  }
  return appRouter;
}

export function App() {
  return (
    <>
      <RouterProvider router={getAppRouter()} />
      <LoginNotice />
      <IconTooltips />
    </>
  );
}

export default App;
