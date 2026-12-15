import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  ReactFlow,
  ReactFlowProvider,
  applyEdgeChanges,
  applyNodeChanges,
  useNodesInitialized,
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
import { Film, FolderOpen, Image as ImageIcon, Music, Play } from 'lucide-react';
import { Button } from 'open-design-ui/button';
import type { CanvasEdge, CanvasNode, CanvasNodeData, NodeType } from '@shared/types';
import { useAppStore } from '@/store/useAppStore';
import { LIBTV_NODE_MENU } from '../drawers/AddNodeDrawer';
import {
  createWheelClassifier,
  detectClientPlatform,
  normalizeWheelDeltas,
} from '@/utils/canvasInput';
import { CanvasBottomBar } from './CanvasBottomBar';
import { CanvasScrollbars } from './CanvasScrollbars';
import { MediaLightbox } from './MediaLightbox';
import { NodeParamDock } from './NodeParamDock';
import { AudioNode } from './nodes/AudioNode';
import { DirectorNode } from './nodes/DirectorNode';
import { EditorNode } from './nodes/EditorNode';
import { ImageNode } from './nodes/ImageNode';
import { ScriptNode } from './nodes/ScriptNode';
import { Stage3DNode } from './nodes/Stage3DNode';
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
  stage3d: Stage3DNode,
};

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
  const connectNodes = useAppStore((s) => s.connectNodes);
  const selectNode = useAppStore((s) => s.selectNode);
  const setSelectedNodeIds = useAppStore((s) => s.setSelectedNodeIds);
  const focusNodeId = useAppStore((s) => s.focusNodeId);
  const requestFocusNode = useAppStore((s) => s.requestFocusNode);
  const openModal = useAppStore((s) => s.openModal);

  const reactFlow = useReactFlow();
  const nodesInitialized = useNodesInitialized();
  const viewport = useViewport();
  const stageRef = useRef<HTMLDivElement>(null);
  const lastPaneClickRef = useRef<number>(0);
  const measuredRef = useRef<Record<string, { width?: number; height?: number }>>({});
  const clientPlatform = useMemo(() => detectClientPlatform(), []);
  const classifyWheel = useMemo(() => createWheelClassifier(), []);

  const [spacePanning, setSpacePanning] = useState(false);
  const [dimsTick, setDimsTick] = useState(0);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [spawnPicker, setSpawnPicker] = useState<{
    screenX: number;
    screenY: number;
    flowX: number;
    flowY: number;
  } | null>(null);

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
    [canvasNodes, selectedNodeIds, dimsTick],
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
      let dimsChanged = false;
      for (const c of changes) {
        if (c.type === 'dimensions' && c.dimensions) {
          const prev = measuredRef.current[c.id];
          if (
            !prev ||
            prev.width !== c.dimensions.width ||
            prev.height !== c.dimensions.height
          ) {
            measuredRef.current[c.id] = c.dimensions;
            dimsChanged = true;
          }
        }
      }
      if (dimsChanged) {
        setDimsTick((t) => t + 1);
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
      if (!detail?.nodeType || !stageRef.current) return;
      const rect = stageRef.current.getBoundingClientRect();
      const center = reactFlow.screenToFlowPosition({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      addNode(detail.nodeType, {
        position: { x: Math.round(center.x - 140), y: Math.round(center.y - 90) },
      });
    };

    const onAutoLayoutEv = () => handleAutoLayout();

    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (ev.code === 'Space' && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        ev.preventDefault();
        setSpacePanning(true);
        return;
      }
      const isMod = ev.metaKey || ev.ctrlKey;
      if (isMod) {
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

    window.addEventListener('opentv:focus-node', onFocusNode);
    window.addEventListener('opentv:add-node-center', onAddCenter);
    window.addEventListener('opentv:auto-layout', onAutoLayoutEv);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('opentv:focus-node', onFocusNode);
      window.removeEventListener('opentv:add-node-center', onAddCenter);
      window.removeEventListener('opentv:auto-layout', onAutoLayoutEv);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [canvasNodes, reactFlow, addNode, handleAutoLayout]);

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

  const openSpawnPickerAt = (clientX: number, clientY: number) => {
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const flowPos = reactFlow.screenToFlowPosition({ x: clientX, y: clientY });
    setSpawnPicker({
      screenX: Math.min(Math.max(16, clientX - rect.left), Math.max(16, rect.width - 240)),
      screenY: Math.min(Math.max(16, clientY - rect.top), Math.max(16, rect.height - 320)),
      flowX: Math.round(flowPos.x),
      flowY: Math.round(flowPos.y),
    });
  };

  const selectedNode = useMemo(
    () => canvasNodes.find((n) => n.id === selectedNodeId),
    [canvasNodes, selectedNodeId],
  );

  // Auto-fit newly opened or template-instantiated canvases once React Flow finishes measuring nodes
  const lastFittedCanvasRef = useRef<string | null>(null);
  const canvasIdentity = canvas
    ? `${canvas.projectId}:${canvas.id}:${canvasNodes.length > 0 ? 'nonempty' : 'empty'}`
    : null;
  useEffect(() => {
    if (!canvasIdentity || canvasNodes.length === 0 || !nodesInitialized) return;
    if (lastFittedCanvasRef.current === canvasIdentity) return;
    const raf = window.requestAnimationFrame(() => {
      lastFittedCanvasRef.current = canvasIdentity;
      void reactFlow.fitView({ padding: 0.16, maxZoom: 1, duration: 240 });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [canvasIdentity, canvasNodes.length, nodesInitialized, reactFlow]);

  // Keep stage dimensions reactive so anchored overlays re-clamp on window resize
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr) return;
      setStageSize((prev) =>
        Math.abs(prev.w - cr.width) < 1 && Math.abs(prev.h - cr.height) < 1
          ? prev
          : { w: cr.width, h: cr.height },
      );
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Position NodeParamDock cleanly below the selected node using its real measured bounds
  const dockAnchorStyle = useMemo((): React.CSSProperties | undefined => {
    if (!selectedNode || !stageRef.current) return undefined;
    const rect = stageRef.current.getBoundingClientRect();
    const stageW = stageSize.w || rect.width;
    const stageH = stageSize.h || rect.height;
    if (stageW < 360 || stageH < 280) return undefined;
    const dims = measuredRef.current[selectedNode.id];
    const nodeW = dims?.width ?? (selectedNode.type === 'image' || selectedNode.type === 'video' ? 300 : 292);
    const nodeH = dims?.height ?? 240;
    const nodeCenterX = (selectedNode.position.x + nodeW / 2) * viewport.zoom + viewport.x;
    const nodeBottomY = (selectedNode.position.y + nodeH) * viewport.zoom + viewport.y;
    const dockHalfW = Math.min(270, (stageW - 32) / 2);
    const clampedLeft = Math.min(Math.max(nodeCenterX, dockHalfW + 16), stageW - dockHalfW - 16);
    const dockEstHeight = 196;
    const bottomSafeZone = 68;
    const maxTop = Math.max(12, stageH - dockEstHeight - bottomSafeZone);
    const clampedTop = Math.min(Math.max(nodeBottomY + 12, 12), maxTop);
    return {
      left: `${Math.round(clampedLeft)}px`,
      top: `${Math.round(clampedTop)}px`,
      bottom: 'auto',
      transform: 'translateX(-50%)',
    };
  }, [selectedNode, viewport, dimsTick, stageSize]);

  return (
    <div
      ref={stageRef}
      className={`otv-flow-wrap ${spacePanning ? 'otv-space-panning' : ''}`}
      onDoubleClick={(e) => {
        const el = e.target as HTMLElement;
        if (
          el.closest('.react-flow__node') ||
          el.closest('.otv-param-dock-wrap') ||
          el.closest('.otv-dock-popover') ||
          el.closest('.otv-canvas-bottom-bar')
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
        onPaneClick={(e) => {
          setSpawnPicker(null);
          selectNode(null);
          const now = Date.now();
          if (now - lastPaneClickRef.current < 320) {
            openSpawnPickerAt(e.clientX, e.clientY);
            lastPaneClickRef.current = 0;
          } else {
            lastPaneClickRef.current = now;
          }
        }}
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
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--otv-dot-color)" />
      </ReactFlow>

      {/* Empty Canvas Onboarding */}
      {canvasNodes.length === 0 && (
        <div className="otv-empty-canvas-overlay">
          <div className="otv-empty-canvas-box">
            <div className="otv-empty-hint-pill">
              <Play size={12} />
              <span>{isZh ? '双击画布 ▷ 创建节点' : 'Double-click canvas ▷ Create node'}</span>
            </div>

            <div className="otv-empty-cards-4">
              <Button type="button" variant="plain" className="otv-empty-card" onClick={() => openModal('link-folder')}>
                <span className="otv-menu-node-icon">
                  <FolderOpen size={17} aria-hidden="true" />
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>
                    {isZh ? '连接本地文件夹' : 'Link Local Folder'}
                  </span>
                  <span className="otv-subtle" style={{ fontSize: 11.5 }}>
                    {isZh ? '同步本地素材与脚本' : 'Sync local media & scripts'}
                  </span>
                </div>
              </Button>

              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => addNode('image', { position: { x: 240, y: 140 } })}
              >
                <span className="otv-menu-node-icon">
                  <ImageIcon size={17} aria-hidden="true" />
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{isZh ? '生成图片' : 'Generate Image'}</span>
                  <span className="otv-subtle" style={{ fontSize: 11.5 }}>
                    Nano Banana 3 · GPT Image
                  </span>
                </div>
              </Button>

              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => addNode('video', { position: { x: 240, y: 140 } })}
              >
                <span className="otv-menu-node-icon">
                  <Film size={17} aria-hidden="true" />
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{isZh ? '生成视频' : 'Generate Video'}</span>
                  <span className="otv-subtle" style={{ fontSize: 11.5 }}>
                    MiniMax H3 $0.015/s · HappyWan
                  </span>
                </div>
              </Button>

              <Button
                type="button"
                variant="plain"
                className="otv-empty-card"
                onClick={() => addNode('audio', { position: { x: 240, y: 140 } })}
              >
                <span className="otv-menu-node-icon">
                  <Music size={17} aria-hidden="true" />
                </span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{isZh ? '生成音频' : 'Generate Audio'}</span>
                  <span className="otv-subtle" style={{ fontSize: 11.5 }}>
                    TTS · SFX · BGM
                  </span>
                </div>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Double-Click Quick Node Picker */}
      {spawnPicker && (
        <div
          className="otv-popover nowheel"
          style={{
            position: 'absolute',
            left: spawnPicker.screenX,
            top: spawnPicker.screenY,
            width: 220,
            zIndex: 50,
          }}
        >
          <div className="otv-subtle" style={{ fontSize: 11, fontWeight: 600, padding: '4px 6px' }}>
            {isZh ? '在此位置创建节点' : 'Add Node Here'}
          </div>
          {LIBTV_NODE_MENU.map((item) => (
            <Button
              key={item.type}
              type="button"
              variant="plain"
              className="otv-mention-item"
              onClick={() => {
                addNode(item.type, { position: { x: spawnPicker.flowX, y: spawnPicker.flowY } });
                setSpawnPicker(null);
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {item.icon}
                <span>{isZh ? item.labelZh : item.labelEn}</span>
              </span>
              {item.isNew && (
                <span className="otv-badge otv-badge-accent" style={{ height: 18, fontSize: 10 }}>
                  NEW
                </span>
              )}
            </Button>
          ))}
        </div>
      )}

      {/* Floating Node Parameter Dock */}
      {selectedNode && <NodeParamDock key={selectedNode.id} node={selectedNode} anchorStyle={dockAnchorStyle} />}

      {/* Full-Resolution Media Lightbox */}
      <MediaLightbox />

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
