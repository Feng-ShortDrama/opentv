import {
  computeEstimatedCostUsd,
  FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC,
} from '../../shared/model-presets.ts';
import type {
  CanvasNode,
  NodeTake,
  TakeUsage,
  UsageAnalyticsSummary,
} from '../../shared/types.ts';
import type { ProjectStore } from './store.ts';

function modalityForNode(node: CanvasNode): string {
  switch (node.type) {
    case 'image':
      return 'image';
    case 'video':
      return 'video';
    case 'audio':
      return 'audio';
    case 'text':
    case 'script':
    case 'director':
      return 'text';
    case 'editor':
      return 'stitch';
    case 'stage3d':
      return '3d';
  }
}

// Older take IDs have only six random hex digits. Copies retain the timestamp too.
export function takeKey(take: Pick<TakeUsage, 'id' | 'createdAt'>): string {
  return `${take.id}:${take.createdAt}`;
}

export function takeUsage(node: CanvasNode, take: NodeTake): TakeUsage {
  return {
    id: take.id,
    createdAt: take.createdAt,
    modality: modalityForNode(node),
    modelId: take.modelId ?? node.data.model,
    costUsd: take.costUsd ?? 0,
    durationSec: take.durationSec ?? node.data.durationSec,
  };
}

export async function computeUsageAnalytics(
  store: ProjectStore,
): Promise<UsageAnalyticsSummary> {
  const projects = await store.listProjects();
  const byProject: UsageAnalyticsSummary['byProject'] = [];
  const byModality: Record<string, { costUsd: number; count: number }> = {};
  const modelMap = new Map<string, { costUsd: number; count: number }>();

  let totalCostUsd = 0;
  let totalGenerations = 0;
  let estimatedSeedanceBaselineUsd = 0;

  const addModality = (modality: string, cost: number, count: number) => {
    const entry = byModality[modality] ?? { costUsd: 0, count: 0 };
    entry.costUsd = Number((entry.costUsd + cost).toFixed(5));
    entry.count += count;
    byModality[modality] = entry;
  };

  const addModel = (modelId: string | undefined, cost: number, count: number) => {
    const id = modelId?.trim();
    if (!id && cost <= 0) {
      return;
    }
    const key = id || 'custom';
    const entry = modelMap.get(key) ?? { costUsd: 0, count: 0 };
    entry.costUsd = Number((entry.costUsd + cost).toFixed(5));
    entry.count += count;
    modelMap.set(key, entry);
  };

  for (const project of projects) {
    const canvasRefs = await store.listCanvases(project.id).catch(() => []);
    let projNodeCost = 0;
    let projGenerations = 0;
    const recorded = new Set<string>();
    // Video take IDs are stable even when the playable take has a later timestamp.
    const videoTakeIds = new Set<string>();
    const addTake = (take: TakeUsage) => {
      const key = takeKey(take);
      if (recorded.has(key)) return;
      recorded.add(key);
      if (take.modality === 'video') videoTakeIds.add(take.id);
      projNodeCost += take.costUsd;
      projGenerations++;
      addModality(take.modality, take.costUsd, 1);
      addModel(take.modelId, take.costUsd, 1);
      estimatedSeedanceBaselineUsd += take.modality === 'video'
        ? FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC * (take.durationSec ?? 5)
        : take.costUsd;
    };
    for (const take of project.archivedTakeUsage ?? []) addTake(take);

    for (const ref of canvasRefs) {
      const canvas = await store.getCanvas(project.id, ref.id).catch(() => null);
      if (!canvas) continue;

      for (const node of canvas.nodes) {
        if (node.type === 'editor') continue;
        const modality = modalityForNode(node);

        if (node.data.takeHistory && node.data.takeHistory.length > 0) {
          for (const take of node.data.takeHistory) {
            addTake(takeUsage(node, take));
          }
        } else if (
          node.data.status === 'completed' ||
          (node.data.outputAssets?.length ?? 0) > 0 ||
          (node.data.lastCostUsd ?? 0) > 0
        ) {
          const fallbackCost =
            node.data.lastCostUsd ??
            (node.data.model
              ? computeEstimatedCostUsd(node.data.model, {
                  durationSec: node.data.durationSec,
                })
              : 0);
          projNodeCost += fallbackCost;
          projGenerations += 1;
          addModality(modality, fallbackCost, 1);
          addModel(node.data.model, fallbackCost, 1);
          if (modality === 'video') {
            const dur = node.data.durationSec ?? 5;
            estimatedSeedanceBaselineUsd +=
              FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC * dur;
          } else {
            estimatedSeedanceBaselineUsd += fallbackCost;
          }
        }
      }
    }

    // A settled order counts before download, then its live or archived take counts instead.
    for (const order of project.videoOrders ?? []) {
      if (order.status !== 'succeeded' && order.status !== 'saved') continue;
      const { id, createdAt, modelId, durationSec, costUsd } = order.take;
      if (!videoTakeIds.has(id)) addTake({ id, createdAt, modality: 'video', modelId, durationSec, costUsd: costUsd ?? 0 });
    }

    const effectiveProjectCost = Number(
      Math.max(project.totalCostUsd ?? 0, projNodeCost).toFixed(5),
    );
    if (effectiveProjectCost > projNodeCost) {
      estimatedSeedanceBaselineUsd += effectiveProjectCost - projNodeCost;
    }

    totalCostUsd += effectiveProjectCost;
    totalGenerations += projGenerations;
    byProject.push({
      projectId: project.id,
      projectName: project.name,
      costUsd: effectiveProjectCost,
      generations: projGenerations,
    });
  }

  const roundedTotal = Number(totalCostUsd.toFixed(4));
  const roundedBaseline = Number(
    Math.max(roundedTotal, estimatedSeedanceBaselineUsd).toFixed(4),
  );
  const totalSavingsUsd = Number(
    Math.max(0, roundedBaseline - roundedTotal).toFixed(4),
  );
  const savingsPercent =
    roundedBaseline > 0
      ? Number(((totalSavingsUsd / roundedBaseline) * 100).toFixed(1))
      : 0;

  const byModel = [...modelMap.entries()]
    .map(([modelId, info]) => ({
      modelId,
      costUsd: info.costUsd,
      count: info.count,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.count - a.count);

  return {
    totalCostUsd: roundedTotal,
    totalGenerations,
    estimatedSeedanceBaselineUsd: roundedBaseline,
    totalSavingsUsd,
    savingsPercent,
    byProject,
    byModality,
    byModel,
  };
}
