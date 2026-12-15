import type {
  BillingSummary, BillingV1, ModelCatalog, ModelInfo, ModelsV1, SessionAccount, SessionV1,
} from '@opendesignai/contracts';
import type { AccountStatus, ModelDescriptor, ModelModality, UserSettingsConfig } from '../../../shared/types.ts';
import { modelDefaults, modelKey } from './models.ts';

type AccountQuery = SessionV1['methods']['getAccount']['params'];
type SummaryQuery = BillingV1['methods']['getSummary']['params'];
type Upgrade = BillingV1['methods']['openUpgrade'];
type CatalogQuery = ModelsV1['methods']['listModels']['params'] & { providerId?: string; q?: string };

// Preserve connector diagnostics and rich canvas parameters on this side of
// the boundary. These are never parameters to a host bridge invocation.
type Account = SessionAccount & { local?: AccountStatus };
type Catalog = Omit<ModelCatalog, 'models'> & { models: (ModelInfo & { descriptor: ModelDescriptor })[] };

export interface Capabilities {
  session: {
    getAccount(params?: AccountQuery): Promise<Account>;
    // Login/logout are product actions, not session@1 RPCs.
    // Refresh corresponds to getAccount({ refresh: true }).
    login(): Promise<Account>;
    logout(): Promise<Account>;
    refresh(): Promise<Account>;
  };
  billing: {
    getSummary(params?: SummaryQuery, snapshot?: Account): Promise<BillingSummary>;
    openUpgrade(params: Upgrade['params']): Promise<Upgrade['result']>;
  };
  models: {
    listModels(params?: CatalogQuery): Promise<Catalog>;
  };
}

interface StandaloneApi {
  getAccountStatus(refresh?: boolean): Promise<AccountStatus>;
  startAccountLogin(): Promise<AccountStatus>;
  logoutAccount(): Promise<AccountStatus>;
  listModels(opts: { modality?: ModelModality; providerId?: string; q?: string; refresh?: boolean }): Promise<ModelDescriptor[]>;
}

function toAccount(local: AccountStatus): Account {
  const state = local.signedIn ? 'signed-in' : local.error ? 'unavailable' : 'signed-out';
  const user = local.signedIn && local.userId
    ? { id: local.userId, name: local.displayName, email: local.email }
    : undefined;
  return { state, user, local };
}

export function createStandaloneCapabilities(
  api: StandaloneApi,
  showPricing: () => void,
  getDefaults: () => UserSettingsConfig['defaultModels'],
): Capabilities {
  const getAccount = async (params?: AccountQuery) => toAccount(await api.getAccountStatus(params?.refresh));
  return {
    session: {
      getAccount,
      login: async () => toAccount(await api.startAccountLogin()),
      logout: async () => toAccount(await api.logoutAccount()),
      refresh: () => getAccount({ refresh: true }),
    },
    billing: {
      async getSummary(params, snapshot) {
        // vela already returned the plan. No second status probe or invented credit balance.
        const account = snapshot ?? await getAccount(params);
        if (account.state === 'unavailable') return { available: false };
        return { available: true, plan: account.local?.plan?.toLowerCase(), balance: null };
      },
      async openUpgrade() {
        showPricing();
        return { opened: true };
      },
    },
    models: {
      async listModels({ kind, ...filters } = {}) {
        if (kind !== undefined && kind !== 'text' && kind !== 'image' && kind !== 'video' && kind !== 'audio') {
          return { status: 'empty', models: [], defaults: {} };
        }
        const list = await api.listModels({ ...filters, modality: kind });
        return {
          status: list.length ? 'ready' : 'empty',
          gateway: 'custom',
          defaults: modelDefaults(list, getDefaults()),
          models: list.map((descriptor) => ({
            id: modelKey(descriptor),
            provider: descriptor.providerId,
            modelId: descriptor.id,
            label: descriptor.displayName,
            kind: descriptor.modality,
            enabled: true,
            descriptor,
          })),
        };
      },
    },
  };
}

export async function accountSnapshot(capabilities: Capabilities, account: Promise<Account>) {
  const result = await account;
  const billing: BillingSummary = await capabilities.billing.getSummary({}, result).catch(() => ({ available: false }));
  const accountStatus: AccountStatus = result.local ?? {
    signedIn: result.state === 'signed-in',
    userId: result.user?.id,
    displayName: result.user?.name,
    email: result.user?.email,
    mode: 'opendesign',
    connectorInstalled: false,
    checkedAt: new Date().toISOString(),
  };
  return { accountStatus, billing };
}
