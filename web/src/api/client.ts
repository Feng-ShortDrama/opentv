import type {
  AccountStatus,
  AgentExecutionMode,
  AgentSession,
  AspectRatio,
  AssetItem,
  AssetRef,
  CanvasDocument,
  CanvasEdge,
  CanvasNode,
  LocalAgentInfo,
  LocalH3DoctorReport,
  MentionItem,
  ModelDescriptor,
  ModelModality,
  ProjectMetadata,
  ProviderConfig,
  ScultaBuildResult,
  ScultaPreset,
  ScultaStatus,
  StoryEntity,
  UsageAnalyticsSummary,
  WorkflowJob,
  WorkflowTemplate,
} from '@shared/types';

export interface HealthResponse {
  ok: boolean;
  version?: string;
  projectsDir?: string;
  ffmpegAvailable?: boolean;
  ffprobeAvailable?: boolean;
}

export interface McpClientConfig {
  id: string;
  name: string;
  format: 'json' | 'toml';
  configText: string;
  pathHint?: string;
}

export interface McpConfigResponse {
  endpoint: string;
  stdioCommand: string;
  clients: McpClientConfig[];
}

export class ApiError extends Error {
  status: number;
  body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers ?? {}),
    },
  });

  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const msg =
      typeof parsed === 'object' && parsed !== null && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new ApiError(msg, res.status, parsed);
  }

  return parsed as T;
}

function unwrap<T>(data: unknown, key: string): T {
  if (data && typeof data === 'object' && key in data) {
    return (data as Record<string, T>)[key];
  }
  return data as T;
}

export const api = {
  async getHealth(): Promise<HealthResponse> {
    return request<HealthResponse>('/api/health');
  },

  async listProjects(): Promise<ProjectMetadata[]> {
    const data = await request<unknown>('/api/projects');
    return unwrap<ProjectMetadata[]>(data, 'projects');
  },

  async createProject(input: {
    name: string;
    kind?: ProjectMetadata['kind'];
    aspectRatio?: AspectRatio;
    description?: string;
    rootDir?: string;
    initialPrompt?: string;
  }): Promise<{ project: ProjectMetadata; canvas?: CanvasDocument }> {
    const data = await request<Record<string, unknown>>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    const project = unwrap<ProjectMetadata>(data, 'project');
    const canvas = 'canvas' in data ? (data.canvas as CanvasDocument) : undefined;
    return { project, canvas };
  },

  async getProject(projectId: string): Promise<{
    project: ProjectMetadata;
    canvases?: CanvasDocument[];
    activeCanvas?: CanvasDocument;
  }> {
    const data = await request<Record<string, unknown>>(`/api/projects/${encodeURIComponent(projectId)}`);
    if ('project' in data) {
      return {
        project: data.project as ProjectMetadata,
        canvases: data.canvases as CanvasDocument[] | undefined,
        activeCanvas: data.activeCanvas as CanvasDocument | undefined,
      };
    }
    return { project: data as unknown as ProjectMetadata };
  },

  async updateProject(
    projectId: string,
    patch: Partial<Pick<ProjectMetadata, 'name' | 'description' | 'aspectRatio' | 'activeCanvasId' | 'tags'>>,
  ): Promise<ProjectMetadata> {
    const data = await request<unknown>(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    return unwrap<ProjectMetadata>(data, 'project');
  },

  async deleteProject(projectId: string): Promise<void> {
    await request(`/api/projects/${encodeURIComponent(projectId)}`, { method: 'DELETE' });
  },

  async linkLocalFolder(rootDir: string, name?: string): Promise<{ project: ProjectMetadata; canvas?: CanvasDocument }> {
    const data = await request<Record<string, unknown>>('/api/projects/link', {
      method: 'POST',
      body: JSON.stringify({ rootDir, name }),
    });
    const project = unwrap<ProjectMetadata>(data, 'project');
    const canvas = 'canvas' in data ? (data.canvas as CanvasDocument) : undefined;
    return { project, canvas };
  },

  async importProjectZip(file: File): Promise<{ project: ProjectMetadata }> {
    const form = new FormData();
    form.append('file', file);
    const data = await request<Record<string, unknown>>('/api/projects/import', {
      method: 'POST',
      body: form,
    });
    return { project: unwrap<ProjectMetadata>(data, 'project') };
  },

  getExportProjectUrl(projectId: string): string {
    return `/api/projects/${encodeURIComponent(projectId)}/export`;
  },

  async listCanvases(projectId: string): Promise<CanvasDocument[]> {
    const data = await request<unknown>(`/api/projects/${encodeURIComponent(projectId)}/canvases`);
    return unwrap<CanvasDocument[]>(data, 'canvases');
  },

  async createCanvas(projectId: string, name?: string): Promise<CanvasDocument> {
    const data = await request<unknown>(`/api/projects/${encodeURIComponent(projectId)}/canvases`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    return unwrap<CanvasDocument>(data, 'canvas');
  },

  async getCanvas(projectId: string, canvasId: string): Promise<CanvasDocument> {
    const data = await request<unknown>(
      `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvasId)}`,
    );
    return unwrap<CanvasDocument>(data, 'canvas');
  },

  async saveCanvas(projectId: string, canvas: CanvasDocument): Promise<CanvasDocument> {
    const data = await request<unknown>(
      `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvas.id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(canvas),
      },
    );
    return unwrap<CanvasDocument>(data, 'canvas');
  },

  async deleteCanvas(projectId: string, canvasId: string): Promise<void> {
    await request(`/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvasId)}`, {
      method: 'DELETE',
    });
  },

  async listAssets(projectId?: string): Promise<AssetItem[]> {
    const url = projectId ? `/api/projects/${encodeURIComponent(projectId)}/assets` : '/api/assets';
    const data = await request<unknown>(url);
    return unwrap<AssetItem[]>(data, 'assets');
  },

  async uploadAsset(
    projectId: string,
    file: File,
    opts?: { category?: AssetRef['category']; role?: AssetRef['role'] },
  ): Promise<AssetItem> {
    const form = new FormData();
    form.append('file', file);
    if (opts?.category) form.append('category', opts.category);
    if (opts?.role) form.append('role', opts.role);
    const data = await request<unknown>(`/api/projects/${encodeURIComponent(projectId)}/assets`, {
      method: 'POST',
      body: form,
    });
    return unwrap<AssetItem>(data, 'asset');
  },

  getAssetFileUrl(projectId: string, relativePath: string): string {
    return `/api/projects/${encodeURIComponent(projectId)}/assets/file?path=${encodeURIComponent(relativePath)}`;
  },

  async runNode(projectId: string, canvasId: string, nodeId: string, overrides?: Record<string, unknown>): Promise<{
    job?: WorkflowJob;
    canvas?: CanvasDocument;
  }> {
    return request(`/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvasId)}/nodes/${encodeURIComponent(nodeId)}/run`, {
      method: 'POST',
      body: JSON.stringify(overrides ?? {}),
    });
  },

  async runWorkflow(projectId: string, canvasId: string, nodeIds?: string[]): Promise<{
    job?: WorkflowJob;
    canvas?: CanvasDocument;
  }> {
    return request(`/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvasId)}/run`, {
      method: 'POST',
      body: JSON.stringify({ nodeIds }),
    });
  },

  async stitchCanvas(
    projectId: string,
    canvasId: string,
    opts?: {
      nodeId?: string;
      clipPaths?: string[];
      audioPaths?: string[];
      aspectRatio?: AspectRatio;
      outputName?: string;
      subtitles?: Array<{ startSec: number; endSec: number; text: string }>;
      generateSrt?: boolean;
      burnSubtitles?: boolean;
    },
  ): Promise<{ job?: WorkflowJob; asset?: AssetItem; canvas?: CanvasDocument }> {
    return request(`/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvasId)}/stitch`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
  },

  async listJobs(): Promise<WorkflowJob[]> {
    const data = await request<unknown>('/api/jobs');
    return unwrap<WorkflowJob[]>(data, 'jobs');
  },

  async cancelJob(jobId: string): Promise<{ ok?: boolean; job?: WorkflowJob }> {
    return request(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async selectNodeTake(
    projectId: string,
    canvasId: string,
    nodeId: string,
    index: number,
  ): Promise<{ canvas?: CanvasDocument; node?: CanvasNode }> {
    return request(
      `/api/projects/${encodeURIComponent(projectId)}/canvases/${encodeURIComponent(canvasId)}/nodes/${encodeURIComponent(nodeId)}/takes/${index}`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  },

  async extractEntities(
    projectId: string,
    input: { text: string; canvasId?: string; createCharacterNodes?: boolean },
  ): Promise<{ entities: StoryEntity[]; project?: ProjectMetadata; canvas?: CanvasDocument }> {
    return request(`/api/projects/${encodeURIComponent(projectId)}/extract-entities`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  async listTemplates(): Promise<WorkflowTemplate[]> {
    const data = await request<unknown>('/api/templates');
    return unwrap<WorkflowTemplate[]>(data, 'templates');
  },

  async saveTemplate(input: {
    name: string;
    description?: string;
    category?: WorkflowTemplate['category'];
    aspectRatio?: AspectRatio;
    tags?: string[];
    nodes: CanvasNode[];
    edges: CanvasEdge[];
  }): Promise<WorkflowTemplate> {
    const data = await request<unknown>('/api/templates', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return unwrap<WorkflowTemplate>(data, 'template');
  },

  async deleteTemplate(templateId: string): Promise<void> {
    await request(`/api/templates/${encodeURIComponent(templateId)}`, { method: 'DELETE' });
  },

  async createProjectFromTemplate(input: {
    templateId: string;
    name?: string;
  }): Promise<{ project: ProjectMetadata; canvas?: CanvasDocument }> {
    const data = await request<Record<string, unknown>>('/api/projects/from-template', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    const project = unwrap<ProjectMetadata>(data, 'project');
    const canvas = 'canvas' in data ? (data.canvas as CanvasDocument) : undefined;
    return { project, canvas };
  },

  async createCanvasFromTemplate(
    projectId: string,
    input: { templateId: string; name?: string },
  ): Promise<CanvasDocument> {
    const data = await request<unknown>(
      `/api/projects/${encodeURIComponent(projectId)}/canvases/from-template`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
    return unwrap<CanvasDocument>(data, 'canvas');
  },

  async getUsageAnalytics(): Promise<UsageAnalyticsSummary> {
    const data = await request<unknown>('/api/analytics/usage');
    return unwrap<UsageAnalyticsSummary>(data, 'summary');
  },

  async listProviders(): Promise<ProviderConfig[]> {
    const data = await request<unknown>('/api/providers');
    return unwrap<ProviderConfig[]>(data, 'providers');
  },

  async upsertProvider(provider: ProviderConfig): Promise<ProviderConfig> {
    const data = await request<unknown>('/api/providers', {
      method: 'POST',
      body: JSON.stringify(provider),
    });
    return unwrap<ProviderConfig>(data, 'provider');
  },

  async deleteProvider(providerId: string): Promise<void> {
    await request(`/api/providers/${encodeURIComponent(providerId)}`, { method: 'DELETE' });
  },

  async testProvider(providerId: string): Promise<{ ok: boolean; message?: string; modelCount?: number; latencyMs?: number }> {
    return request(`/api/providers/${encodeURIComponent(providerId)}/test`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  async listModels(opts?: { modality?: ModelModality; q?: string }): Promise<ModelDescriptor[]> {
    const params = new URLSearchParams();
    if (opts?.modality) params.set('modality', opts.modality);
    if (opts?.q) params.set('q', opts.q);
    const qs = params.toString();
    const data = await request<unknown>(`/api/models${qs ? `?${qs}` : ''}`);
    return unwrap<ModelDescriptor[]>(data, 'models');
  },

  async getAccountStatus(): Promise<AccountStatus> {
    const data = await request<unknown>('/api/account/status');
    return unwrap<AccountStatus>(data, 'account');
  },

  async startAccountLogin(): Promise<AccountStatus> {
    const data = await request<unknown>('/api/account/login', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return unwrap<AccountStatus>(data, 'account');
  },

  async logoutAccount(): Promise<AccountStatus> {
    const data = await request<unknown>('/api/account/logout', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    return unwrap<AccountStatus>(data, 'account');
  },

  async listLocalAgents(): Promise<LocalAgentInfo[]> {
    const data = await request<unknown>('/api/agents');
    return unwrap<LocalAgentInfo[]>(data, 'agents');
  },

  async saveCustomAgent(agent: LocalAgentInfo): Promise<LocalAgentInfo> {
    const data = await request<unknown>('/api/agents/custom', {
      method: 'POST',
      body: JSON.stringify(agent),
    });
    return unwrap<LocalAgentInfo>(data, 'agent');
  },

  async listAgentSessions(projectId: string): Promise<AgentSession[]> {
    const data = await request<unknown>(`/api/projects/${encodeURIComponent(projectId)}/agent/sessions`);
    return unwrap<AgentSession[]>(data, 'sessions');
  },

  async createAgentSession(
    projectId: string,
    opts?: { title?: string; agentId?: string; modelId?: string; mode?: AgentExecutionMode; canvasId?: string },
  ): Promise<AgentSession> {
    const data = await request<unknown>(`/api/projects/${encodeURIComponent(projectId)}/agent/sessions`, {
      method: 'POST',
      body: JSON.stringify(opts ?? {}),
    });
    return unwrap<AgentSession>(data, 'session');
  },

  async sendAgentMessage(
    projectId: string,
    sessionId: string,
    payload: {
      content: string;
      agentId?: string;
      modelId?: string;
      mode?: AgentExecutionMode;
      mentions?: MentionItem[];
      attachments?: AssetRef[];
      selectedNodeIds?: string[];
      canvasId?: string;
    },
  ): Promise<{ session: AgentSession }> {
    return request(`/api/projects/${encodeURIComponent(projectId)}/agent/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async getMcpConfig(): Promise<McpConfigResponse> {
    return request<McpConfigResponse>('/api/mcp/config');
  },

  async getScultaStatus(): Promise<ScultaStatus> {
    return request<ScultaStatus>('/api/3d/sculta/status');
  },

  async listScultaPresets(): Promise<ScultaPreset[]> {
    const data = await request<unknown>('/api/3d/sculta/presets');
    return unwrap<ScultaPreset[]>(data, 'presets');
  },

  async buildSculta3d(
    projectId: string,
    input: {
      name?: string;
      code: string;
      unit?: 'm' | 'mm';
      views?: 'quad' | 'front' | 'back' | 'right' | 'left' | 'top' | 'iso';
      strict?: boolean;
      drawBlueprint?: boolean;
      canvasId?: string;
    },
  ): Promise<ScultaBuildResult> {
    return request<ScultaBuildResult>(
      `/api/projects/${encodeURIComponent(projectId)}/3d/sculta/build`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  async renderScultaViews(
    projectId: string,
    input: {
      glbRelativePath: string;
      views?: 'quad' | 'front' | 'back' | 'right' | 'left' | 'top' | 'iso';
      outputName?: string;
      canvasId?: string;
    },
  ): Promise<{ previewAsset: AssetItem; durationMs: number }> {
    return request<{ previewAsset: AssetItem; durationMs: number }>(
      `/api/projects/${encodeURIComponent(projectId)}/3d/sculta/render`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  async getLocalH3Status(refresh = false): Promise<LocalH3DoctorReport> {
    return request<LocalH3DoctorReport>(
      `/api/local-h3/status${refresh ? '?refresh=true' : ''}`,
    );
  },

  async connectLocalH3(input?: {
    baseUrl?: string;
    engine?: 'freevideo' | 'comfyui' | 'sglang' | 'h3c';
    h3cBin?: string;
    h3cModelDir?: string;
  }): Promise<{ provider: ProviderConfig; report: LocalH3DoctorReport }> {
    return request<{ provider: ProviderConfig; report: LocalH3DoctorReport }>(
      '/api/local-h3/connect',
      {
        method: 'POST',
        body: JSON.stringify(input ?? {}),
      },
    );
  },

  async startLocalH3(input?: {
    mirror?: 'default' | 'cn';
    engine?: 'auto' | 'freevideo' | 'comfyui' | 'h3c';
    port?: number;
  }): Promise<{ started: boolean; command: string; logPath: string; message: string }> {
    return request<{ started: boolean; command: string; logPath: string; message: string }>(
      '/api/local-h3/start',
      {
        method: 'POST',
        body: JSON.stringify(input ?? {}),
      },
    );
  },
};
