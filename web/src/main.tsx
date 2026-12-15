import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'open-design-ui/fonts.css';
import 'open-design-ui/styles.css';
import './styles/tokens.css';
import './styles/global.css';
import { App } from './App';
import { installVitePreloadErrorHandler } from './utils/lazyWithRetry';

installVitePreloadErrorHandler();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
