import { RouterProvider } from 'react-router';
import { IconTooltips } from './components/common/IconTooltips';
import { createAppRouter } from './router';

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
      <IconTooltips />
    </>
  );
}

export default App;
