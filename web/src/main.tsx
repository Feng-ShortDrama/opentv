import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'open-design-ui/fonts.css';
import 'open-design-ui/styles.css';
import './styles/tokens.css';
import './styles/global.css';
import './components/billing/billing.css';
import { App } from './App';
import { initializeStore } from './store/useAppStore';
import { localPreferences } from './store/preferences';
import { installVitePreloadErrorHandler } from './utils/lazyWithRetry';
import { installGlobalClientDiagnostics } from './diagnostics/clientDiagnostics';

installVitePreloadErrorHandler();
installGlobalClientDiagnostics();
initializeStore(localPreferences());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
