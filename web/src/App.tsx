import { RouterProvider } from 'react-router';
import { createAppRouter } from './router';

let appRouter: ReturnType<typeof createAppRouter> | null = null;

function getAppRouter() {
  if (!appRouter) {
    appRouter = createAppRouter();
  }
  return appRouter;
}

export function App() {
  return <RouterProvider router={getAppRouter()} />;
}

export default App;
