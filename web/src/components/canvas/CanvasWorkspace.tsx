import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  useViewport,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AudioLines,
  Clapperboard,
  Copy,
  FolderPlus,
  GitBranch,
  Image as ImageIcon,
  LayoutGrid,
  Maximize2,
  MousePointer2,
  Pencil,
  Play,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from 'open-design-ui/button';
import { IconButton } from 'open-design-ui/icon-button';
import { cn } from 'open-design-ui/cn';
import type { CanvasEdge, CanvasNode, CanvasNodeData, NodeType } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { LIBTV_NODE_MENU } from '../drawers/AddNodeDrawer';
import {
  createWheelClassifier,
  detectClientPlatform,
  getModKeyLabel,
  normalizeWheelDeltas,
} from '@/utils/canvasInput';
import { CanvasBottomBar } from './CanvasBottomBar';
import { CanvasScrollbars } from './CanvasScrollbars';
import { NodeParamDock } from './NodeParamDock';
import { AudioNode } from './nodes/AudioNode';
import { DirectorNode } from './nodes/DirectorNode';
import { EditorNode } from './nodes/EditorNode';
import { ImageNode } from './nodes/ImageNode';
import { ScriptNode } from './nodes/ScriptNode';
import { TextNode } from './nodes/TextNode';
import { VideoNode } from './nodes/VideoNode';
import './workspace-panels.css';

const NODE_TYPES: NodeTypes = {
  text: TextNode,
  script: ScriptNode,
  image: ImageNode,
  video: VideoNode,
  director: DirectorNode,
  editor: EditorNode,
  audio: AudioNode,
};

function getOrderedSpawnMenu(sourceType?: NodeType) {
  let order: NodeType[];
  if (sourceType === 'text' || sourceType === 'script') {
    order = ['image', 'video', 'director', 'audio', 'script', 'text', 'editor'];
  } else if (sourceType === 'image') {
    order = ['video', 'image', 'editor', 'audio', 'text', 'script', 'director'];
  } else if (sourceType === 'video') {
    order = ['editor', 'audio', 'video', 'image', 'text', 'script', 'director'];
  } else if (sourceType === 'director') {
    order = ['script', 'image', 'video', 'audio', 'editor', 'text', 'director'];
  } else {
    order = ['image', 'video', 'audio', 'text', 'script', 'director', 'editor'];
  }
  const byType = new Map(LIBTV_NODE_MENU.map((item) => [item.type, item]));
  return order.map((t) => byType.get(t)!).filter(Boolean);
}

function extractClientCoords(ev: MouseEvent | TouchEvent): { x: number; y: number } | null {
  if ('changedTouches' in ev && ev.changedTouches.length > 0) {
    return { x: ev.changedTouches[0].clientX, y: ev.changedTouches[0].clientY };
  }
  if ('clientX' in ev) {
    return { x: ev.clientX, y: ev.clientY };
  }
  return null;
}

type ContextMenuState =
  | null
  | {
      kind: 'pane';
      screenX: number;
      screenY: number;
      clientX: number;
      clientY: number;
    }
  | {
      kind: 'node';
      screenX: number;
      screenY: number;
      nodeId: string;
    };

type LightboxMedia = {
  kind: 'image' | 'video';
  url: string;
  title: string;
} | null;

const CanvasInner: React.FC = () => {
  const locale = useAppStore((s) => s.locale);
  const canvas = useAppStore((s) => s.getActiveCanvas());
  const selectedNodeIds = useAppStore((s) => s.selectedNodeIds);
  const selectedNodeId = useAppStore((s) => s.selectedNodeId);
  const canvasToolMode = useAppStore((s) => s.canvasToolMode);
  const canvasInputMode = useAppStore((s) => s.canvasInputMode);
  const canvasScrollbarMode = useAppStore((s) => s.canvasScrollbarMode);
  const setNodes = useAppStore((s) => s.setNodes);
  const setEdges = useAppStore((s) => s.setEdges);
  const addNode = useAppStore((s) => s.addNode);
  const runNode = useAppStore((s) => s.runNode);
  const duplicateNode = useAppStore((s) => s.duplicateNode);
  const branchNode = useAppStore((s) => s.branchNode);
  const deleteNode = useAppStore((s) => s.deleteNode);
  const connectNodes = useAppStore((s) => s.connectNodes);
  const selectNode = useAppStore((s) => s.selectNode);
  const setSelectedNodeIds = useAppStore((s) => s.setSelectedNodeIds);
  const focusNodeId = useAppStore((s) => s.focusNodeId);
  const requestFocusNode = useAppStore((s) => s.requestFocusNode);
  const openModal = useAppStore((s) => s.openModal);

  const reactFlow = useReactFlow();
  const viewport = useViewport();
  const stageRef = useRef<HTMLDivElement>(null);
  const spawnMenuRef = useRef<HTMLDivElement>(null);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const lastPaneClickRef = useRef<{ at: number; x: number; y: number } | null>(null);
  const lastSpawnAtRef = useRef<number>(0);
  const measuredRef = useRef<Record<string, { width?: number; height?: number }>>({});
  const clientPlatform = useMemo(() => detectClientPlatform(), []);
  const modLabel = useMemo(() => getModKeyLabel(clientPlatform), [clientPlatform]);
  const classifyWheel = useMemo(() => createWheelClassifier(), []);

  const [spacePanning, setSpacePanning] = useState(false);
  const [spawnPicker, setSpawnPicker] = useState<{
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
    connectFromId?: string;
    sourceNodeType?: NodeType;
  } | null>(null);
  const [spawnActiveIdx, setSpawnActiveIdx] = useState(0);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [lightboxMedia, setLightboxMedia] = useState<LightboxMedia>(null);

  const isZh = locale === 'zh-CN';

  const canvasNodes = canvas?.nodes ?? [];
  const canvasEdges = canvas?.edges ?? [];

  useEffect(() => {
    if (!focusNodeId) return;
    const target = canvasNodes.find((n) => n.id === focusNodeId);
    if (target) {
      selectNode(focusNodeId);
      void reactFlow.fitView({
        nodes: [{ id: focusNodeId }],
        duration: 350,
        maxZoom: 1.15,
        padding: 0.35,
      });
    }
    requestFocusNode(null);
  }, [focusNodeId, canvasNodes, selectNode, reactFlow, requestFocusNode]);

  const rfNodes: Node<CanvasNodeData>[] = useMemo(
    () =>
      canvasNodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data,
        selected: selectedNodeIds.includes(n.id),
        measured: measuredRef.current[n.id],
      })),
    [canvasNodes, selectedNodeIds],
  );

  const runningIds = useMemo(
    () =>
      new Set(
        canvasNodes
          .filter((n) => n.data.status === 'running' || n.data.status === 'queued')
          .map((n) => n.id),
      ),
    [canvasNodes],
  );

  const rfEdges: Edge[] = useMemo(
    () =>
      canvasEdges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
        targetHandle: e.targetHandle ?? undefined,
        animated: Boolean(e.animated) || runningIds.has(e.source) || runningIds.has(e.target),
        label: e.label,
      })),
    [canvasEdges, runningIds],
  );

  const handleNodesChange = useCallback(
    (changes: NodeChange<Node<CanvasNodeData>>[]) => {
      for (const c of changes) {
        if (c.type === 'dimensions' && c.dimensions) {
          measuredRef.current[c.id] = c.dimensions;
        }
      }

      const selectChanges = changes.filter(
        (c): c is Extract<NodeChange<Node<CanvasNodeData>>, { type: 'select' }> => c.type === 'select',
      );
      if (selectChanges.length > 0) {
        const validIds = new Set(canvasNodes.map((n) => n.id));
        const nextSelected = new Set(
          useAppStore.getState().selectedNodeIds.filter((id) => validIds.has(id)),
        );
        for (const c of selectChanges) {
          if (c.selected && validIds.has(c.id)) nextSelected.add(c.id);
          else nextSelected.delete(c.id);
        }
        setSelectedNodeIds(Array.from(nextSelected));
      }

      const structuralChanges = changes.filter(
        (c) => c.type === 'position' || c.type === 'remove' || c.type === 'add' || c.type === 'replace',
      );
      if (structuralChanges.length === 0) return;

      const nextRf = applyNodeChanges(structuralChanges, rfNodes);
      const shouldPersist = structuralChanges.some(
        (c) =>
          (c.type === 'position' && c.dragging === false) ||
          c.type === 'remove' ||
          c.type === 'add' ||
          c.type === 'replace',
      );
      const mapped: CanvasNode[] = nextRf.map((n) => ({
        id: n.id,
        type: (n.type as NodeType) ?? 'text',
        position: n.position,
        data: n.data,
      }));
      setNodes(mapped, shouldPersist);
    },
    [canvasNodes, rfNodes, setNodes, setSelectedNodeIds],
  );

  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const relevant = changes.filter((c) => c.type !== 'select');
      if (relevant.length === 0) return;
      const nextRf = applyEdgeChanges(relevant, rfEdges);
      const mapped: CanvasEdge[] = nextRf.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        animated: e.animated,
        label: 'label' in e && typeof e.label === 'string' ? e.label : undefined,
      }));
      setEdges(mapped, true);
    },
    [rfEdges, setEdges],
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (connection.source && connection.target) {
        connectNodes(connection.source, connection.target, connection.sourceHandle, connection.targetHandle);
      }
    },
    [connectNodes],
  );

  const handleAutoLayout = useCallback(() => {
    if (canvasNodes.length === 0) return;
    const inDeg = new Map<string, number>();
    const adj = new Map<string, string[]>();
    for (const n of canvasNodes) {
      inDeg.set(n.id, 0);
      adj.set(n.id, []);
    }
    for (const e of canvasEdges) {
      if (adj.has(e.source) && inDeg.has(e.target)) {
        adj.get(e.source)!.push(e.target);
        inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
      }
    }

    const level = new Map<string, number>();
    const queue: string[] = [];
    for (const [id, deg] of inDeg.entries()) {
      if (deg === 0) {
        level.set(id, 0);
        queue.push(id);
      }
    }
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const currLv = level.get(curr) ?? 0;
      for (const nxt of adj.get(curr) ?? []) {
        level.set(nxt, Math.max(level.get(nxt) ?? 0, currLv + 1));
        inDeg.set(nxt, (inDeg.get(nxt) ?? 1) - 1);
        if ((inDeg.get(nxt) ?? 0) <= 0) queue.push(nxt);
      }
    }
    for (const n of canvasNodes) {
      if (!level.has(n.id)) level.set(n.id, 0);
    }

    const buckets = new Map<number, CanvasNode[]>();
    for (const n of canvasNodes) {
      const lv = level.get(n.id) ?? 0;
      const list = buckets.get(lv) ?? [];
      list.push(n);
      buckets.set(lv, list);
    }

    const laidOut: CanvasNode[] = [];
    const sortedLevels = Array.from(buckets.keys()).sort((a, b) => a - b);
    for (const lv of sortedLevels) {
      const col = buckets.get(lv) ?? [];
      col.forEach((n, idx) => {
        laidOut.push({
          ...n,
          position: { x: 100 + lv * 360, y: 80 + idx * 290 },
        });
      });
    }
    setNodes(laidOut, true);
    window.setTimeout(() => void reactFlow.fitView({ padding: 0.2, duration: 250 }), 60);
  }, [canvasNodes, canvasEdges, setNodes, reactFlow]);

  const addNodeAtViewportCenter = useCallback(
    (nodeType: NodeType) => {
      if (!stageRef.current) {
        const created = addNode(nodeType);
        if (created) {
          window.setTimeout(() => {
            window.dispatchEvent(new CustomEvent('opentv:focus-dock-prompt', { detail: { nodeId: created.id } }));
          }, 40);
        }
        return;
      }
      const rect = stageRef.current.getBoundingClientRect();
      const center = reactFlow.screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      const created = addNode(nodeType, {
        position: { x: Math.round(center.x - 140), y: Math.round(center.y - 80) },
      });
      if (created) {
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('opentv:focus-dock-prompt', { detail: { nodeId: created.id } }));
        }, 40);
      }
    },
    [addNode, reactFlow],
  );

  const openSpawnPickerAt = useCallback(
    (clientX: number, clientY: number, opts?: { connectFromId?: string; sourceNodeType?: NodeType }) => {
      if (!stageRef.current) return;
      const now = Date.now();
      if (!opts?.connectFromId && now - lastSpawnAtRef.current < 160) return;
      lastSpawnAtRef.current = now;
      const rect = stageRef.current.getBoundingClientRect();
      const flowPos = reactFlow.screenToFlowPosition({ x: clientX, y: clientY });
      setContextMenu(null);
      setSpawnActiveIdx(0);
      setSpawnPicker({
        screenX: Math.min(Math.max(16, clientX - rect.left), Math.max(16, rect.width - 236)),
        screenY: Math.min(Math.max(16, clientY - rect.top), Math.max(16, rect.height - 300)),
        flowX: Math.round(flowPos.x),
        flowY: Math.round(flowPos.y),
        connectFromId: opts?.connectFromId,
        sourceNodeType: opts?.sourceNodeType,
      });
    },
    [reactFlow],
  );

  const orderedSpawnMenu = useMemo(
    () => getOrderedSpawnMenu(spawnPicker?.sourceNodeType),
    [spawnPicker?.sourceNodeType],
  );

  const spawnNodeFromPicker = useCallback(
    (nodeType: NodeType) => {
      if (!spawnPicker) return;
      const created = addNode(nodeType, {
        position: {
          x: spawnPicker.connectFromId ? spawnPicker.flowX : spawnPicker.flowX - 140,
          y: spawnPicker.flowY - 80,
        },
        connectFromId: spawnPicker.connectFromId,
      });
      setSpawnPicker(null);
      if (created) {
        window.setTimeout(() => {
          window.dispatchEvent(new CustomEvent('opentv:focus-dock-prompt', { detail: { nodeId: created.id } }));
        }, 40);
      }
    },
    [addNode, spawnPicker],
  );

  useEffect(() => {
    const onFocusNode = (ev: Event) => {
      const detail = (ev as CustomEvent<{ nodeId?: string }>).detail;
      if (!detail?.nodeId) return;
      const target = canvasNodes.find((n) => n.id === detail.nodeId);
      if (!target) return;
      void reactFlow.setCenter(target.position.x + 140, target.position.y + 100, {
        zoom: 1,
        duration: 280,
      });
    };

    const onAddCenter = (ev: Event) => {
      const detail = (ev as CustomEvent<{ nodeType?: NodeType }>).detail;
      if (!detail?.nodeType) return;
      addNodeAtViewportCenter(detail.nodeType);
    };

    const onOpenSpawnFromNode = (ev: Event) => {
      const detail = (ev as CustomEvent<{
        nodeId?: string;
        nodeType?: NodeType;
        clientX?: number;
        clientY?: number;
      }>).detail;
      if (!detail?.nodeId || typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') return;
      openSpawnPickerAt(detail.clientX + 18, detail.clientY - 24, {
        connectFromId: detail.nodeId,
        sourceNodeType: detail.nodeType,
      });
    };

    const onPreviewMedia = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind?: 'image' | 'video'; url?: string; title?: string }>).detail;
      if (!detail?.url || !detail.kind) return;
      setLightboxMedia({
        kind: detail.kind,
        url: detail.url,
        title: detail.title ?? '',
      });
    };

    const onAutoLayoutEv = () => handleAutoLayout();

    const onKeyDown = (ev: KeyboardEvent) => {
      if (lightboxMedia) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          setLightboxMedia(null);
        }
        return;
      }

      if (spawnPicker) {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          setSpawnPicker(null);
          return;
        }
        if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          setSpawnActiveIdx((idx) => (idx + 1) % orderedSpawnMenu.length);
          return;
        }
        if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          setSpawnActiveIdx((idx) => (idx - 1 + orderedSpawnMenu.length) % orderedSpawnMenu.length);
          return;
        }
        if (ev.key === 'Enter') {
          ev.preventDefault();
          const chosen = orderedSpawnMenu[spawnActiveIdx];
          if (chosen) spawnNodeFromPicker(chosen.type);
          return;
        }
        const digit = Number(ev.key);
        if (Number.isInteger(digit) && digit >= 1 && digit <= orderedSpawnMenu.length) {
          ev.preventDefault();
          spawnNodeFromPicker(orderedSpawnMenu[digit - 1].type);
          return;
        }
      }

      if (contextMenu && ev.key === 'Escape') {
        ev.preventDefault();
        setContextMenu(null);
        return;
      }

      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }

      if (ev.key === 'Escape') {
        if (document.querySelector('.otv-param-dock .otv-dock-popover')) return;
        if (selectedNodeId) {
          ev.preventDefault();
          selectNode(null);
        }
        return;
      }

      if (ev.code === 'Space' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        ev.preventDefault();
        setSpacePanning(true);
        return;
      }
      const isMod = ev.metaKey || ev.ctrlKey;
      if (isMod) {
        if (ev.key.toLowerCase() === 'd' && selectedNodeId) {
          ev.preventDefault();
          duplicateNode(selectedNodeId);
          return;
        }
        if (ev.key === '0') {
          ev.preventDefault();
          void reactFlow.fitView({ padding: 0.18, duration: 220 });
          return;
        }
        if (ev.key === '1') {
          ev.preventDefault();
          void reactFlow.zoomTo(1, { duration: 200 });
          return;
        }
        if (ev.key === '=' || ev.key === '+') {
          ev.preventDefault();
          void reactFlow.zoomIn({ duration: 150 });
          return;
        }
        if (ev.key === '-') {
          ev.preventDefault();
          void reactFlow.zoomOut({ duration: 150 });
          return;
        }
      }
      if ((ev.key === 'v' || ev.key === 'V') && !isMod) {
        useAppStore.getState().setCanvasToolMode('select');
      } else if ((ev.key === 'h' || ev.key === 'H') && !isMod) {
        useAppStore.getState().setCanvasToolMode('pan');
      }
    };

    const onKeyUp = (ev: KeyboardEvent) => {
      if (ev.code === 'Space') {
        setSpacePanning(false);
      }
    };

    const onWindowBlur = () => {
      setSpacePanning(false);
    };

    const onOutsideMouseDown = (ev: MouseEvent) => {
      const targetNode = ev.target as globalThis.Node | null;
      if (spawnPicker && spawnMenuRef.current && targetNode && !spawnMenuRef.current.contains(targetNode)) {
        setSpawnPicker(null);
      }
      if (contextMenu && contextMenuRef.current && targetNode && !contextMenuRef.current.contains(targetNode)) {
        setContextMenu(null);
      }
    };

    window.addEventListener('opentv:focus-node', onFocusNode);
    window.addEventListener('opentv:add-node-center', onAddCenter);
    window.addEventListener('opentv:open-spawn-from-node', onOpenSpawnFromNode);
    window.addEventListener('opentv:preview-media', onPreviewMedia);
    window.addEventListener('opentv:auto-layout', onAutoLayoutEv);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('mousedown', onOutsideMouseDown);
    return () => {
      window.removeEventListener('opentv:focus-node', onFocusNode);
      window.removeEventListener('opentv:add-node-center', onAddCenter);
      window.removeEventListener('opentv:open-spawn-from-node', onOpenSpawnFromNode);
      window.removeEventListener('opentv:preview-media', onPreviewMedia);
      window.removeEventListener('opentv:auto-layout', onAutoLayoutEv);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('mousedown', onOutsideMouseDown);
    };
  }, [
    canvasNodes,
    reactFlow,
    addNodeAtViewportCenter,
    openSpawnPickerAt,
    handleAutoLayout,
    lightboxMedia,
    spawnPicker,
    orderedSpawnMenu,
    spawnActiveIdx,
    spawnNodeFromPicker,
    contextMenu,
    selectedNodeId,
    selectNode,
    duplicateNode,
  ]);

  // Unified non-passive Mac/Windows wheel, trackpad two-finger pan & pinch zoom engine
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    let lastGestureScale = 1;

    const onWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.nowheel')) return;

      e.preventDefault();
      e.stopPropagation();

      const vp = reactFlow.getViewport();
      const action = classifyWheel(e, canvasInputMode, clientPlatform);
      const { dx, dy } = normalizeWheelDeltas(e);

      if (action === 'pan') {
        void reactFlow.setViewport({
          x: vp.x - dx,
          y: vp.y - dy,
          zoom: vp.zoom,
        });
        return;
      }

      if (action === 'horizontal-pan') {
        const horiz = Math.abs(dx) > Math.abs(dy) ? dx : dy;
        void reactFlow.setViewport({
          x: vp.x - horiz,
          y: vp.y,
          zoom: vp.zoom,
        });
        return;
      }

      const rect = el.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const sensitivity = e.ctrlKey || e.metaKey ? 0.01 : 0.0022;
      const nextZoom = Math.min(3.0, Math.max(0.08, vp.zoom * Math.exp(-dy * sensitivity)));
      const scaleRatio = nextZoom / vp.zoom;
      const nextX = cursorX - (cursorX - vp.x) * scaleRatio;
      const nextY = cursorY - (cursorY - vp.y) * scaleRatio;
      void reactFlow.setViewport({ x: nextX, y: nextY, zoom: nextZoom });
    };

    const onGestureStart = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.nowheel')) return;
      e.preventDefault();
      lastGestureScale = (e as unknown as { scale?: number }).scale ?? 1;
    };

    const onGestureChange = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.nowheel')) return;
      e.preventDefault();
      const ge = e as unknown as { scale?: number; clientX?: number; clientY?: number };
      const scale = ge.scale ?? 1;
      const factor = lastGestureScale > 0 ? scale / lastGestureScale : 1;
      lastGestureScale = scale;
      if (!Number.isFinite(factor) || factor === 1) return;

      const vp = reactFlow.getViewport();
      const rect = el.getBoundingClientRect();
      const cursorX = (ge.clientX ?? rect.left + rect.width / 2) - rect.left;
      const cursorY = (ge.clientY ?? rect.top + rect.height / 2) - rect.top;
      const nextZoom = Math.min(3.0, Math.max(0.08, vp.zoom * factor));
      const ratio = nextZoom / vp.zoom;
      void reactFlow.setViewport({
        x: cursorX - (cursorX - vp.x) * ratio,
        y: cursorY - (cursorY - vp.y) * ratio,
        zoom: nextZoom,
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false, capture: true });
    el.addEventListener('gesturestart', onGestureStart, { passive: false });
    el.addEventListener('gesturechange', onGestureChange, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel, { capture: true });
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
    };
  }, [reactFlow, canvasInputMode, clientPlatform, classifyWheel]);

  const selectedNode = useMemo(
    () => canvasNodes.find((n) => n.id === selectedNodeId),
    [canvasNodes, selectedNodeId],
  );

  // Anchor NodeParamDock below selected node (flipping above when near bottom edge)
  const dockAnchorStyle = useMemo((): React.CSSProperties | undefined => {
    if (!selectedNode || !stageRef.current) return undefined;
    const rect = stageRef.current.getBoundingClientRect();
    if (rect.width < 400 || rect.height < 300) return undefined;
    const dims = measuredRef.current[selectedNode.id];
    const nodeW = dims?.width ?? 280;
    const nodeH = dims?.height ?? 210;
    const nodeScreenX = selectedNode.position.x * viewport.zoom + viewport.x + (nodeW * viewport.zoom) / 2;
    const nodeTopScreenY = selectedNode.position.y * viewport.zoom + viewport.y;
    const nodeBottomScreenY = nodeTopScreenY + nodeH * viewport.zoom;
    const dockHalfW = Math.min(320, (rect.width - 36) / 2);
    const clampedLeft = Math.min(Math.max(nodeScreenX, dockHalfW + 18), rect.width - dockHalfW - 18);
    const estimatedDockH = 164;
    const spaceBelow = rect.height - 66 - (nodeBottomScreenY + 12);
    const preferredTop =
      spaceBelow >= estimatedDockH || nodeTopScreenY < estimatedDockH + 28
        ? nodeBottomScreenY + 12
        : nodeTopScreenY - estimatedDockH - 12;
    const maxTop = Math.max(20, rect.height - estimatedDockH - 64);
    const clampedTop = Math.min(Math.max(preferredTop, 20), maxTop);
    return {
      left: `${Math.round(clampedLeft)}px`,
      top: `${Math.round(clampedTop)}px`,
      bottom: 'auto',
      transform: 'translateX(-50%)',
    };
  }, [selectedNode, viewport]);

  return (
    <div
      ref={stageRef}
      className={`otv-flow-wrap ${spacePanning ? 'otv-space-panning' : ''}`}
      onDoubleClick={(e) => {
        const el = e.target as HTMLElement;
        if (
          el.closest('.react-flow__node') ||
          el.closest('.react-flow__edge') ||
          el.closest('.otv-param-dock-wrap') ||
          el.closest('.otv-canvas-bottom-bar') ||
          el.closest('.otv-empty-card') ||
          el.closest('.otv-glass-menu') ||
          el.closest('.otv-media-lightbox-backdrop') ||
          el.closest('.otv-popover')
        ) {
          return;
        }
        openSpawnPickerAt(e.clientX, e.clientY);
      }}
    >
      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={NODE_TYPES}
        onNodesChange={handleNodesChange}
        onEdgesChange={handleEdgesChange}
        onConnect={handleConnect}
        onConnectEnd={(event, connectionState) => {
          if (
            connectionState.isValid ||
            !connectionState.fromNode ||
            connectionState.fromHandle?.type !== 'source'
          ) {
            return;
          }
          const coords = extractClientCoords(event);
          if (!coords) return;
          const targetEl = event.target as HTMLElement | null;
          const flowEnd = reactFlow.screenToFlowPosition({ x: coords.x, y: coords.y });
          const dist = Math.hypot(
            flowEnd.x - connectionState.from.x,
            flowEnd.y - connectionState.from.y,
          );
          if (!targetEl?.closest('.react-flow__pane') && dist < 18) return;
          if (dist < 18) return;
          openSpawnPickerAt(coords.x, coords.y, {
            connectFromId: connectionState.fromNode.id,
            sourceNodeType: connectionState.fromNode.type as NodeType,
          });
        }}
        onEdgeDoubleClick={(_e, edge) => {
          setEdges(
            canvasEdges.filter((item) => item.id !== edge.id),
            true,
          );
        }}
        onPaneClick={(e) => {
          setContextMenu(null);
          selectNode(null);
          const now = Date.now();
          const prev = lastPaneClickRef.current;
          const isSecondClick =
            e.detail >= 2 ||
            (prev !== null &&
              now - prev.at < 360 &&
              Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 14);
          if (isSecondClick) {
            lastPaneClickRef.current = null;
            openSpawnPickerAt(e.clientX, e.clientY);
          } else {
            lastPaneClickRef.current = { at: now, x: e.clientX, y: e.clientY };
            setSpawnPicker(null);
          }
        }}
        onPaneContextMenu={(e) => {
          e.preventDefault();
          if (!stageRef.current) return;
          const rect = stageRef.current.getBoundingClientRect();
          setSpawnPicker(null);
          setContextMenu({
            kind: 'pane',
            screenX: Math.min(Math.max(16, e.clientX - rect.left), Math.max(16, rect.width - 210)),
            screenY: Math.min(Math.max(16, e.clientY - rect.top), Math.max(16, rect.height - 190)),
            clientX: e.clientX,
            clientY: e.clientY,
          });
        }}
        onNodeContextMenu={(e, node) => {
          e.preventDefault();
          if (!stageRef.current) return;
          const rect = stageRef.current.getBoundingClientRect();
          selectNode(node.id);
          setSpawnPicker(null);
          setContextMenu({
            kind: 'node',
            screenX: Math.min(Math.max(16, e.clientX - rect.left), Math.max(16, rect.width - 210)),
            screenY: Math.min(Math.max(16, e.clientY - rect.top), Math.max(16, rect.height - 210)),
            nodeId: node.id,
          });
        }}
        deleteKeyCode={['Backspace', 'Delete']}
        panOnDrag={canvasToolMode === 'pan' || spacePanning ? true : [1]}
        selectionOnDrag={canvasToolMode === 'select' && !spacePanning}
        zoomOnScroll={false}
        panOnScroll={false}
        zoomOnPinch={false}
        zoomOnDoubleClick={false}
        minZoom={0.08}
        maxZoom={3}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={22}
          size={1.35}
          color="var(--otv-canvas-dot)"
          bgColor="var(--otv-canvas-bg)"
        />
      </ReactFlow>

      {/* Empty Canvas Glass Onboarding */}
      {canvasNodes.length === 0 && (
        <div className="otv-empty-canvas-overlay">
          <div className="otv-empty-canvas-box">
            <div className="otv-empty-hint">
              <span>{isZh ? '双击画布' : 'Double-click canvas'}</span>
              <MousePointer2 size={14} strokeWidth={1.7} aria-hidden="true" />
              <span>{isZh ? '创建节点' : 'Create node'}</span>
            </div>

            <div className="otv-empty-cards-4">
              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => openModal('link-folder')}
              >
                <span className="otv-empty-card-icon">
                  <FolderPlus size={22} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="otv-empty-card-label">
                  {isZh ? '连接本地文件夹' : 'Link Local Folder'}
                </span>
              </Button>

              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => addNodeAtViewportCenter('image')}
              >
                <span className="otv-empty-card-icon">
                  <ImageIcon size={22} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="otv-empty-card-label">
                  {isZh ? '生成图片' : 'Generate Image'}
                </span>
              </Button>

              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => addNodeAtViewportCenter('video')}
              >
                <span className="otv-empty-card-icon">
                  <Clapperboard size={22} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="otv-empty-card-label">
                  {isZh ? '生成视频' : 'Generate Video'}
                </span>
              </Button>

              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => addNodeAtViewportCenter('audio')}
              >
                <span className="otv-empty-card-icon">
                  <AudioLines size={22} strokeWidth={1.5} aria-hidden="true" />
                </span>
                <span className="otv-empty-card-label">
                  {isZh ? '生成音频' : 'Generate Audio'}
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Double-Click / Drag-End Glass Quick Node Picker */}
      {spawnPicker && (
        <div
          ref={spawnMenuRef}
          className="otv-glass-menu nowheel"
          style={{
            position: 'absolute',
            left: spawnPicker.screenX,
            top: spawnPicker.screenY,
            width: 220,
            zIndex: 55,
          }}
        >
          <div className="otv-subtle" style={{ fontSize: 11, fontWeight: 600, padding: '4px 8px 6px' }}>
            {spawnPicker.connectFromId
              ? isZh
                ? '连接并创建节点'
                : 'Connect & Add Node'
              : isZh
                ? '在此位置创建节点'
                : 'Add Node Here'}
          </div>
          {orderedSpawnMenu.map((item, idx) => (
            <Button
              key={item.type}
              type="button"
              variant="plain"
              className={cn('otv-spawn-item', idx === spawnActiveIdx && 'active')}
              onMouseEnter={() => setSpawnActiveIdx(idx)}
              onClick={() => spawnNodeFromPicker(item.type)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                {item.icon}
                <span>{isZh ? item.labelZh : item.labelEn}</span>
              </span>
              <span className="otv-spawn-kbd">{idx + 1}</span>
            </Button>
          ))}
        </div>
      )}

      {/* Right-Click Glass Context Menu */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="otv-glass-menu nowheel"
          style={{
            position: 'absolute',
            left: contextMenu.screenX,
            top: contextMenu.screenY,
            width: 196,
            zIndex: 56,
          }}
        >
          {contextMenu.kind === 'pane' ? (
            <>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  const { clientX, clientY } = contextMenu;
                  setContextMenu(null);
                  openSpawnPickerAt(clientX, clientY);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Plus size={13} aria-hidden="true" />
                  <span>{isZh ? '在此添加节点…' : 'Add Node Here…'}</span>
                </span>
              </Button>
              <div className="otv-menu-sep" />
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  setContextMenu(null);
                  handleAutoLayout();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <LayoutGrid size={13} aria-hidden="true" />
                  <span>{isZh ? '自动整理布局' : 'Auto-Layout'}</span>
                </span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  setContextMenu(null);
                  void reactFlow.fitView({ padding: 0.2, duration: 250 });
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Maximize2 size={13} aria-hidden="true" />
                  <span>{isZh ? '适应画面' : 'Fit View'}</span>
                </span>
                <span className="otv-spawn-kbd">{modLabel}0</span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  setContextMenu(null);
                  void reactFlow.zoomTo(1, { duration: 200 });
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ width: 13, textAlign: 'center', fontSize: 10 }}>1:1</span>
                  <span>{isZh ? '重置为 100%' : 'Reset 100%'}</span>
                </span>
                <span className="otv-spawn-kbd">{modLabel}1</span>
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  const id = contextMenu.nodeId;
                  setContextMenu(null);
                  void runNode(id);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Play size={13} aria-hidden="true" />
                  <span>{isZh ? '运行节点' : 'Run Node'}</span>
                </span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  const id = contextMenu.nodeId;
                  setContextMenu(null);
                  branchNode(id);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <GitBranch size={13} aria-hidden="true" />
                  <span>{isZh ? 'A/B 分支对比' : 'Branch A/B'}</span>
                </span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  const id = contextMenu.nodeId;
                  setContextMenu(null);
                  duplicateNode(id);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Copy size={13} aria-hidden="true" />
                  <span>{isZh ? '复制节点' : 'Duplicate'}</span>
                </span>
                <span className="otv-spawn-kbd">{modLabel}D</span>
              </Button>
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                onClick={() => {
                  const id = contextMenu.nodeId;
                  setContextMenu(null);
                  window.dispatchEvent(new CustomEvent('opentv:rename-node', { detail: { nodeId: id } }));
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Pencil size={13} aria-hidden="true" />
                  <span>{isZh ? '重命名' : 'Rename'}</span>
                </span>
              </Button>
              <div className="otv-menu-sep" />
              <Button
                type="button"
                variant="plain"
                className="otv-spawn-item"
                style={{ color: 'var(--otv-danger)' }}
                onClick={() => {
                  const id = contextMenu.nodeId;
                  setContextMenu(null);
                  deleteNode(id);
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Trash2 size={13} aria-hidden="true" />
                  <span>{isZh ? '删除节点' : 'Delete'}</span>
                </span>
              </Button>
            </>
          )}
        </div>
      )}

      {/* Floating Node Parameter Dock */}
      {selectedNode && <NodeParamDock key={selectedNode.id} node={selectedNode} anchorStyle={dockAnchorStyle} />}

      {/* Media Double-Click Lightbox */}
      {lightboxMedia && (
        <div
          className="otv-media-lightbox-backdrop nowheel"
          onClick={() => setLightboxMedia(null)}
        >
          <div className="otv-media-lightbox-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--otv-text-1)' }}>
                {lightboxMedia.title || (lightboxMedia.kind === 'video' ? (isZh ? '视频预览' : 'Video Preview') : (isZh ? '图片预览' : 'Image Preview'))}
              </span>
              <IconButton
                type="button"
                variant="ghost"
                size="sm"
                aria-label={isZh ? '关闭预览' : 'Close preview'}
                icon={<X size={15} aria-hidden="true" />}
                onClick={() => setLightboxMedia(null)}
              />
            </div>
            <div className="otv-media-lightbox-body">
              {lightboxMedia.kind === 'video' ? (
                <video src={lightboxMedia.url} controls autoPlay playsInline />
              ) : (
                <img src={lightboxMedia.url} alt={lightboxMedia.title} />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mac-style Bidirectional Canvas Overlay Scrollbars */}
      <CanvasScrollbars
        stageRef={stageRef}
        nodes={canvasNodes}
        measuredRef={measuredRef}
        viewport={viewport}
        mode={canvasScrollbarMode}
        onSetViewport={(next) => void reactFlow.setViewport(next)}
      />

      {/* Bottom-Left Floating Toolbar */}
      <CanvasBottomBar
        zoomPercent={Math.round(viewport.zoom * 100)}
        onSetZoom={(z, immediate) => void reactFlow.zoomTo(z, { duration: immediate ? 0 : 200 })}
        onFitView={() => void reactFlow.fitView({ padding: 0.2, duration: 250 })}
        onAutoLayout={handleAutoLayout}
      />
    </div>
  );
};

export const CanvasWorkspace: React.FC = () => (
  <ReactFlowProvider>
    <CanvasInner />
  </ReactFlowProvider>
);
