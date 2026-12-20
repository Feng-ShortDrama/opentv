import { readFile } from 'node:fs/promises';

type ComfyNode = { class_type: string; inputs: Record<string, unknown> };
type Graph = Record<string, ComfyNode>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isGraph(value: unknown): value is Graph {
  return isRecord(value) && Object.keys(value).length > 0 && Object.values(value).every(node =>
    isRecord(node) && typeof node.class_type === 'string' && node.class_type.trim() && isRecord(node.inputs));
}

async function readGraph(spec: string, setting: string): Promise<Graph> {
  let graph: unknown;
  try {
    const text = spec.startsWith('{') ? spec : await readFile(spec, 'utf8');
    graph = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    // Filesystem and JSON errors can include local paths or fragments of a private workflow.
    throw new Error(`Cannot read ${setting}. Provide a readable ComfyUI API JSON file or inline JSON.`);
  }
  if (!isGraph(graph)) throw new Error(`Export ${setting} in ComfyUI API format with class_type and inputs per node.`);
  return graph;
}

function containsInput(value: unknown, token: string): boolean {
  if (typeof value === 'string') return value.includes(token);
  if (Array.isArray(value) || isRecord(value)) return Object.values(value).some(item => containsInput(item, token));
  return false;
}

function bind(value: unknown, vars: Record<string, string | number>): unknown {
  if (Array.isArray(value)) return value.map(item => bind(item, vars));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, bind(v, vars)]));
  if (typeof value !== 'string') return value;

  // Keep numeric inputs numeric. Never expand tokens inside a prompt or an uploaded filename.
  const key = /^\{\{([A-Z0-9_]+)\}\}$/.exec(value)?.[1];
  if (key && Object.hasOwn(vars, key)) return vars[key];
  return value.replace(/\{\{([A-Z0-9_]+)\}\}/g, (token, name) => Object.hasOwn(vars, name) ? String(vars[name]) : token);
}

export async function buildComfyImageWorkflow(
  spec: string | undefined,
  input: { prompt: string; negativePrompt?: string; width: number; height: number; seed: number; beforeDispatch?: () => Promise<void> },
  upload?: () => Promise<string>,
): Promise<Graph> {
  const { prompt, negativePrompt, width, height, seed } = input;
  const setting = upload ? 'OPENTV_LOCAL_H3_IMAGE_EDIT_WORKFLOW' : 'OPENTV_LOCAL_H3_IMAGE_WORKFLOW';
  const graph = spec ? await readGraph(spec, setting) : undefined;
  if (graph) {
    const inputs = Object.values(graph).map(node => node.inputs);
    if (!containsInput(inputs, '{{PROMPT}}')) throw new Error(`${setting} needs a {{PROMPT}} input.`);
    if (containsInput(inputs, '{{REF_IMAGE_1}}') !== Boolean(upload)) {
      throw new Error(`Use {{REF_IMAGE_1}} only in the image edit workflow. Check ${setting}.`);
    }
  }

  // A broken local template must not consume an MCP execution key. Guard the first request, including uploads.
  await input.beforeDispatch?.();
  const refName = await upload?.();
  if (graph) {
    const vars = {
      PROMPT: prompt, NEGATIVE_PROMPT: negativePrompt ?? '', WIDTH: width, HEIGHT: height, SEED: seed,
      REF_IMAGE_1: refName ?? '',
    };
    for (const node of Object.values(graph)) {
      node.inputs = bind(node.inputs, vars) as ComfyNode['inputs'];
    }
    return graph;
  }

  const builtin: Graph = {
    '1': {
      class_type: 'MiniMaxH3ImageGenerate',
      inputs: {
        prompt, ...(negativePrompt ? { negative_prompt: negativePrompt } : {}), width, height, seed,
        ...(refName ? { reference_image: ['3', 0] } : {}),
      },
    },
    '2': { class_type: 'SaveImage', inputs: { images: ['1', 0], filename_prefix: 'opentv_h3_img' } },
  };
  if (refName) builtin['3'] = { class_type: 'LoadImage', inputs: { image: refName } };
  return builtin;
}
