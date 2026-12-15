import { isBasePath, type ProductMount } from '@opendesignai/contracts';
import { connectShell } from '@opendesignai/shell-sdk';
import { ShellProvider } from '@opendesignai/shell-sdk/react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router/dom';
import '@/styles/tokens.css';
import '@/styles/global.css';
import { PortalContainer } from '@/productRoot';
import { createAppRouter } from '@/router';
import { bindShellHost } from '@/host';
import { mountApi } from '@/api/transport';
import manifest from '../open-design.json';
import { canvasGuard, shellCapabilities } from './host';
import { initializeStore, setCapabilities } from '@/store/useAppStore';
import { shellPreferences } from './preferences';

let mounted = false;

export const mount: ProductMount = async (el, ctx) => {
  if (typeof ctx.basePath !== 'string' || !isBasePath(ctx.basePath)) throw new Error('Invalid OpenTV base path');
  if (mounted) throw new Error('OpenTV is already mounted');
  mounted = true;
  const cleanup: Array<() => void | Promise<void>> = [];
  let disposal: Promise<void> | undefined;
  const unmount = () => disposal ??= dispose();
  async function dispose() {
    const errors: unknown[] = [];
    for (const release of cleanup.splice(0).reverse()) {
      try {
        await release();
      } catch (error) {
        errors.push(error);
      }
    }
    mounted = false;
    if (errors.length) throw new AggregateError(errors, 'OpenTV cleanup failed');
  }

  try {
    const sdk = await connectShell(ctx.bridge);
    cleanup.push(bindShellHost(ctx, sdk));
    const account = await sdk.session.getAccount();
    cleanup.push(mountApi({ manifest, sdk, account: account.ok ? account.data : undefined }));
    const guard = canvasGuard(sdk, ctx.locale);
    cleanup.push(guard.dispose);
    const preferences = await shellPreferences(sdk.storage);
    const doc = el.ownerDocument;
    const root = doc.createElement('div');
    const viewport = doc.createElement('div');
    const portalRoot = doc.createElement('div');
    portalRoot.dataset.opentvPortals = '';
    root.append(viewport, portalRoot);
    el.append(root);
    cleanup.push(() => root.remove());

    const store = initializeStore(preferences, {
      root,
      onDirty: guard.set,
      locale: ctx.locale,
      setLocale: (locale) => { void sdk.i18n.setLocale({ locale }); },
    });
    cleanup.push(store.dispose);
    cleanup.push(setCapabilities(shellCapabilities(sdk)));
    if (sdk.available('chrome@1')) {
      cleanup.push(sdk.chrome.on('leaveRequested', () => { void store.flush(); }));
    }
    cleanup.push(sdk.i18n.on('localeChanged', ({ locale }) => store.setLocale(locale)));
    const reflectTheme = () => {
      const theme = (el.closest('[data-theme]') ?? doc.documentElement).getAttribute('data-theme');
      if (theme) store.setTheme(theme === 'light' || theme === 'paper' ? 'light' : 'dark');
    };
    reflectTheme();
    const observer = new MutationObserver(reflectTheme);
    cleanup.push(() => observer.disconnect());
    const options = { attributes: true, attributeFilter: ['data-theme'] };
    observer.observe(doc.documentElement, options);
    for (let ancestor: Element | null = el; ancestor && ancestor !== doc.documentElement; ancestor = ancestor.parentElement) {
      observer.observe(ancestor, options);
    }

    const router = createAppRouter(ctx.basePath);
    cleanup.push(() => router.dispose());
    const renderer = createRoot(viewport);
    cleanup.push(() => renderer.unmount());
    renderer.render(
      <ShellProvider context={ctx} sdk={sdk}>
        <PortalContainer value={portalRoot}>
          <RouterProvider router={router} />
        </PortalContainer>
      </ShellProvider>,
    );
    return { unmount };
  } catch (error) {
    try {
      await unmount();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'OpenTV mount and cleanup failed');
    }
    throw error;
  }
};
