import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from 'vite';
import { CURATED_MODELS } from '../shared/model-presets.ts';
import type { AccountStatus, ModelDescriptor } from '../shared/types.ts';
import { accountSnapshot, createStandaloneCapabilities } from '../web/src/platform/capabilities.ts';
import { agentSelection, modelDefaults, modelKey, rememberProvider, selectTextModels } from '../web/src/platform/models.ts';

const signedOut: AccountStatus = {
  mode: 'byok', signedIn: false, connectorInstalled: true, checkedAt: '2026-01-01',
};
const signedIn: AccountStatus = {
  ...signedOut, mode: 'hybrid', signedIn: true, userId: 'fixture', plan: 'Pro',
};
const byok: ModelDescriptor = {
  ...CURATED_MODELS[0], modality: 'text', providerId: 'custom', providerKind: 'openai-compatible', id: 'shared:model',
};
const cloud: ModelDescriptor = {
  ...byok, providerId: 'opendesign-account', providerKind: 'opendesign-account', id: 'opendesign:shared:model',
};

test('standalone maps the v1 actions without a second account probe or a fabricated balance', async () => {
  const requests: unknown[] = [];
  const adapter = createStandaloneCapabilities({
    async getAccountStatus(refresh) { requests.push(refresh); return refresh ? signedIn : signedOut; },
    async startAccountLogin() { return signedIn; },
    async logoutAccount() { return signedOut; },
    async listModels(query) { requests.push(query); return [byok, cloud]; },
  }, () => requests.push('pricing'), () => ({ text: cloud.id }));

  assert.equal((await adapter.session.getAccount()).state, 'signed-out');
  assert.equal((await adapter.session.login()).user?.id, 'fixture');
  const snapshot = await accountSnapshot(adapter, adapter.session.refresh());
  assert.equal(snapshot.accountStatus, signedIn);
  assert.deepEqual(snapshot.billing, { available: true, plan: 'pro', balance: null });
  assert.equal((await adapter.session.logout()).state, 'signed-out');
  assert.deepEqual(await adapter.billing.openUpgrade({ mode: 'upgrade', hookId: 'test' }), { opened: true });
  const catalog = await adapter.models.listModels({ kind: 'text', refresh: true });
  assert.deepEqual(requests, [undefined, true, 'pricing', { modality: 'text', refresh: true }]);
  assert.equal(catalog.status, 'ready');
  assert.equal(catalog.defaults.text, 'opendesign-account:opendesign:shared:model');
  assert.equal(catalog.models[1].modelId, cloud.id);
  assert.equal(catalog.models[1].descriptor, cloud);
  assert.equal((await adapter.models.listModels({ kind: 'embedding' })).status, 'empty');
});

test('native account text keeps the Link default, explicit choices and configured AtlasCloud priority', () => {
  const linkDefault = { ...cloud, id: 'opendesign:default', isDefault: true };
  const atlas = { ...byok, id: 'atlas-model', providerId: 'atlascloud', providerKind: 'atlascloud' } as const;
  const provider = { id: 'atlascloud', kind: 'atlascloud', enabled: true, hasApiKey: true, name: 'AtlasCloud' } as const;
  const models = [atlas, cloud, linkDefault, byok];
  const native = selectTextModels(models, [], true, atlas.id);
  assert.deepEqual(native.textModels, [cloud, linkDefault, byok]);
  assert.equal(native.selectedModelId, linkDefault.id);
  assert.equal(native.selectedKey, modelKey(linkDefault));
  assert.equal(modelDefaults([cloud, linkDefault], {}).text, modelKey(linkDefault));
  assert.equal(selectTextModels(models, [provider], true).selectedModelId, atlas.id);
  assert.equal(selectTextModels(models, [provider], true, cloud.id).selectedModelId, cloud.id);
  assert.equal(selectTextModels(models, [], true, cloud.id, byok.id).selectedModelId, byok.id);
  assert.equal(selectTextModels(models, [], true, cloud.id, byok.id, modelKey(linkDefault)).selectedModelId, linkDefault.id);
  assert.deepEqual(selectTextModels(models, [], false).textModels, [atlas, byok]);
});

test('provider selections survive reordering, missing providers and same-id collisions', () => {
  const duplicate = { ...byok, providerId: 'other' };
  const preferred = { text: byok.id };
  assert.equal(modelDefaults([duplicate, byok], preferred).text, undefined);
  rememberProvider(byok);
  assert.equal(modelDefaults([duplicate, byok], preferred).text, modelKey(byok));
  assert.equal(modelDefaults([duplicate], preferred).text, undefined);
  assert.equal(modelDefaults([byok, cloud], { text: cloud.id }).text, modelKey(cloud));
  assert.equal(agentSelection([cloud, byok], modelKey(byok), cloud.id).selectedModelId, byok.id);
  assert.equal(agentSelection([byok], modelKey(cloud), byok.id).unavailable, true);
  assert.equal(agentSelection([duplicate, byok], modelKey(byok), cloud.id).unavailable, true);
  // A raw id may itself look like another provider's composite key.
  const lookalike = { ...duplicate, id: modelKey(byok) };
  assert.equal(agentSelection([lookalike], modelKey(byok), cloud.id).unavailable, true);
});

test('standalone store uses the account, catalog, pricing and settings boundaries', async (t) => {
  const vite = await createServer({
    configFile: path.resolve('web/vite.config.ts'),
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  t.after(() => vite.close());
  const storage = new Map<string, string>();
  const timers: Array<() => Promise<void>> = [];
  const stubs = {
    document: { documentElement: { setAttribute() {}, style: {} } },
    window: {
      location: { origin: 'http://localhost' },
      setTimeout(callback: () => Promise<void>) { timers.push(callback); },
    },
    localStorage: { getItem: (k: string) => storage.get(k), setItem: (k: string, v: string) => storage.set(k, v) },
  };
  for (const [key, value] of Object.entries(stubs)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const calls: string[] = [];
  let models = [byok, cloud];
  let login = signedIn;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url === '/api/settings') return Response.json({ settings: JSON.parse(String(init.body)) });
    if (url.startsWith('/api/models')) return Response.json({ models });
    if (url === '/api/account/login') return Response.json({ account: login });
    if (url.startsWith('/api/account/')) return Response.json({ account: url.endsWith('logout') ? signedOut : signedIn });
    throw new Error('Unexpected request');
  });
  const { useAppStore } = await vite.ssrLoadModule('/src/store/useAppStore.ts');
  const state = useAppStore.getState;
  await state().loginOpenDesign();
  assert.equal(state().billing.plan, 'pro');
  assert.equal(state().models[1].id, cloud.id);
  await state().setDefaultModel(cloud);
  assert.equal(state().userSettings.defaultModels.text, cloud.id);
  assert.equal(state().modelDefaults.text, modelKey(cloud));
  assert.equal(JSON.parse(storage.get('od.opentv.v1.defaultModel.text')!).providerId, cloud.providerId);
  await state().refreshAccount(true);
  models = [];
  await state().logoutOpenDesign();
  assert.equal(state().accountStatus.signedIn, false);
  assert.equal(state().billing.plan, undefined);
  assert.deepEqual(state().models, []);
  assert.equal(state().modelDefaults.text, undefined);
  assert.equal(state().userSettings.defaultModels.text, cloud.id);
  state().openModal('pricing');
  assert.equal(state().modal.kind, 'pricing');
  assert.deepEqual(calls, [
    '/api/account/login', '/api/models?refresh=true', '/api/settings',
    '/api/account/status?refresh=true', '/api/models?refresh=true', '/api/account/logout', '/api/models',
  ]);

  login = signedOut;
  models = [cloud];
  await state().loginOpenDesign();
  assert.equal(timers.length, 1);
  await timers.shift()!();
  assert.deepEqual(calls.slice(-2), ['/api/account/status?refresh=true', '/api/models?refresh=true']);
  assert.equal(state().billing.plan, 'pro');
  assert.equal(state().models[0].id, cloud.id);

  await state().loginOpenDesign();
  await state().logoutOpenDesign();
  const count = calls.length;
  await timers.shift()!();
  assert.equal(calls.length, count);
  assert.equal(state().accountStatus.signedIn, false);

  useAppStore.setState({ locale: 'en-US' });
  for (const [code, destination, expected, label] of [
    ['tier_limit_exceeded', 'https://go.open-design.ai/plans', 'https://go.open-design.ai/plans', /plan limit reached/],
    ['insufficient_balance', 'https://example.org/', 'https://go.open-design.ai/', /Insufficient OpenDesign credits/],
  ] as const) {
    state().pushToast('request failed', 'error', { code, rechargeUrl: destination });
    const [description, , link] = state().toasts.at(-1).message.props.children;
    assert.match(description, label);
    assert.equal(link.props.href, expected);
  }
  assert.equal(timers.length, 0, 'billing notices persist');
});

test('home, agent and settings keep catalog keys separate from wire ids', async () => {
  const { readFile } = await import('node:fs/promises');
  const component = (name: string) => readFile(path.resolve('web/src/components', name + '.tsx'), 'utf8');
  for (const name of ['home/HomeView', 'agent/AgentPanel']) {
    const source = await component(name);
    assert.match(source, /useAgentTextModels\(/);
    assert.match(source, /value=\{selectedKey\}/);
    assert.match(source, /!canUseModel\(\)/);
    assert.match(source, /modelId: selectedModelId/);
  }
  assert.match(await component('settings/SettingsCenter'), /setDefaultModel\(model\)/);
  assert.match(await component('settings/ModelProvidersSection'), /setDefaultModel\(m\)/);
  assert.match(await component('canvas/NodeParamDock'), /model: m.id, providerId: m.providerId/);
});
