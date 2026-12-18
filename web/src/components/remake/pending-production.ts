import type { AdaptWorkflowResult } from '@shared/remake-types';
import type { CanvasNode } from '@shared/types';
import { isNodeDone } from './ShotOrderChoice';

export function pendingProductionNodes(
  workflow: AdaptWorkflowResult,
  shotCards: { shot: AdaptWorkflowResult['shots'][number]; imgNode?: CanvasNode; vidNode?: CanvasNode; ttsNode?: CanvasNode }[],
  prepNodes: CanvasNode[], editorNode: CanvasNode | undefined, editorDone: boolean, limitShots?: number,
) {
  const ids: string[] = [];
  const targetShots = typeof limitShots === 'number' ? shotCards.slice(0, limitShots) : shotCards;
  const neededPrepIds = new Set<string>();

  if (typeof limitShots === 'number') {
    const charIndexById = new Map(workflow.characters.map((c, idx) => [c.id, `adapt-char-${idx + 1}`]));
    const sceneIndexById = new Map(workflow.scenes.map((s, idx) => [s.id, `adapt-scene-${idx + 1}`]));
    for (const item of targetShots) {
      const sceneNodeId = sceneIndexById.get(item.shot.sceneId);
      if (sceneNodeId) neededPrepIds.add(sceneNodeId);
      for (const cid of item.shot.characterIds) {
        const charNodeId = charIndexById.get(cid);
        if (charNodeId) neededPrepIds.add(charNodeId);
      }
    }
  }

  for (const node of prepNodes) {
    if (typeof limitShots === 'number' && !neededPrepIds.has(node.id)) continue;
    if (!isNodeDone(node)) ids.push(node.id);
  }
  for (const item of targetShots) {
    if (item.imgNode && !isNodeDone(item.imgNode)) ids.push(item.imgNode.id);
    if (item.vidNode && !isNodeDone(item.vidNode)) ids.push(item.vidNode.id);
    if (item.ttsNode && !isNodeDone(item.ttsNode)) ids.push(item.ttsNode.id);
  }
  if (typeof limitShots !== 'number' && editorNode && !editorDone) {
    ids.push(editorNode.id);
  }
  return ids;
}
