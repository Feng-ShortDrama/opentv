import { FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC } from '../../shared/model-presets.ts';
import type {
  CanvasNode,
  NodeTake,
  ProjectMetadata,
  TakeUsage,
  UsageAnalyticsSummary,
  UsageCostSources,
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
  // Older project files have no order history. Only explicit receipt amounts establish settlement.
  type UsageOrder = { status: string; take: NodeTake; actualCostUsd?: number };
  const projects: Array<ProjectMetadata & { videoOrders?: UsageOrder[] }> = await store.listProjects();
  const byProject: UsageAnalyticsSummary['byProject'] = [];
  type Group = UsageAnalyticsSummary['byModality'][string];
  const byModality: Record<string, Group> = {};
  const modelMap = new Map<string, Group>();
  const sources: UsageCostSources = {};

  let totalCostUsd = 0;
  let totalGenerations = 0;
  let estimatedSeedanceBaselineUsd = 0;

  for (const project of projects) {
    const canvasRefs = await store.listCanvases(project.id).catch(() => []);
    let projNodeCost = 0;
    let projGenerations = 0;
    const recorded = new Set<string>();
    const projectSources: UsageCostSources = {};
    const orders = Array.isArray(project.videoOrders) ? project.videoOrders.filter(order =>
      order?.take?.id && (order.status === 'succeeded' || order.status === 'saved'),
    ) : [];
    const receipts = new Map(orders.map(({ take, actualCostUsd }) => [
      take.id, typeof actualCostUsd === 'number' && Number.isFinite(actualCostUsd) && actualCostUsd >= 0
        ? actualCostUsd : undefined,
    ]));

    const addGeneration = (take: Pick<TakeUsage, 'modality' | 'modelId' | 'costUsd' | 'durationSec'>, actual?: number) => {
      const cost = actual ?? take.costUsd;
      const trackSource = (target: UsageCostSources) => {
        if (actual !== undefined) {
          target.settledCostUsd = Number(((target.settledCostUsd ?? 0) + actual).toFixed(6));
        } else if (!cost) {
          target.unknownCostCount = (target.unknownCostCount ?? 0) + 1;
        }
      };
      const update = (group: Group = { costUsd: 0, count: 0 }) => {
        group.costUsd = Number((group.costUsd + cost).toFixed(6));
        group.count++;
        trackSource(group);
        return group;
      };
      projNodeCost += cost;
      projGenerations++;
      trackSource(sources);
      trackSource(projectSources);
      byModality[take.modality] = update(byModality[take.modality]);
      const model = take.modelId?.trim() || 'custom';
      modelMap.set(model, update(modelMap.get(model)));
      estimatedSeedanceBaselineUsd += take.modality === 'video' && (actual !== undefined || cost > 0)
        ? FLAGSHIP_VIDEO_BENCHMARK_USD_PER_SEC * (take.durationSec ?? 5)
        : cost;
    };
    const addTake = (take: TakeUsage) => {
      // A video order and its playable take share an ID but may have different timestamps.
      const ordered = take.modality === 'video' && receipts.has(take.id);
      const key = ordered ? `order:${take.id}` : takeKey(take);
      if (recorded.has(key)) return;
      recorded.add(key);
      addGeneration(take, ordered ? receipts.get(take.id) : undefined);
    };
    for (const take of project.archivedTakeUsage ?? []) addTake(take);

    for (const ref of canvasRefs) {
      const canvas = await store.getCanvas(project.id, ref.id).catch(() => null);
      if (!canvas) continue;

      for (const node of canvas.nodes) {
        if (node.type === 'editor') continue;
        const { takeHistory, lastCostUsd, model, durationSec } = node.data;
        if (takeHistory?.length) {
          for (const take of takeHistory) addTake(takeUsage(node, take));
        } else if (lastCostUsd !== undefined && lastCostUsd > 0) {
          // Legacy runs may have only a cost. Library assets also have outputs and completed status.
          addGeneration({ modality: modalityForNode(node), modelId: model, costUsd: lastCostUsd, durationSec });
        }
      }
    }

    // Count successful orders even before the video has been downloaded.
    for (const order of orders) {
      const { id, createdAt, modelId, durationSec, costUsd } = order.take;
      addTake({ id, createdAt, modality: 'video', modelId, durationSec, costUsd: costUsd ?? 0 });
    }

    const effectiveProjectCost = Number(
      Math.max(project.totalCostUsd ?? 0, projNodeCost).toFixed(6),
    );
    if (effectiveProjectCost > projNodeCost) {
      estimatedSeedanceBaselineUsd += effectiveProjectCost - projNodeCost;
    }

    totalCostUsd += effectiveProjectCost;
    totalGenerations += projGenerations;
    byProject.push({
      ...projectSources,
      projectId: project.id,
      projectName: project.name,
      costUsd: effectiveProjectCost,
      generations: projGenerations,
    });
  }

  const roundedTotal = Number(totalCostUsd.toFixed(6));
  const roundedBaseline = Number(
    Math.max(roundedTotal, estimatedSeedanceBaselineUsd).toFixed(6),
  );
  const totalSavingsUsd = Number(
    Math.max(0, roundedBaseline - roundedTotal).toFixed(6),
  );
  const savingsPercent =
    roundedBaseline > 0
      ? Number(((totalSavingsUsd / roundedBaseline) * 100).toFixed(1))
      : 0;

  const byModel = [...modelMap.entries()]
    .map(([modelId, info]) => ({
      modelId,
      ...info,
    }))
    .sort((a, b) => b.costUsd - a.costUsd || b.count - a.count);

  return {
    ...sources,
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
