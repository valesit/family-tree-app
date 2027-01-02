'use client';

import { DiagramControls } from './DiagramControls';
import { TraceOverlay } from './TraceOverlay';
import { updateTreeUrl } from './useTreeVisit';
import { useLayoutEffect, useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { TreeNode as TreeNodeType } from '@/types';
import { TreeNode } from './TreeNode';
import { ClassicBranchRenderer, ClassicNavigationBar } from './ClassicBranchRenderer';
import { useTreeNavigation } from './TreeNavigationProvider';
import { useTreeDiscovery } from './useTreeDiscovery';
import { TreeControls } from './TreeControls';
import { TreeViewProvider, useTreeViewOptional } from './TreeViewContext';
import { Move } from 'lucide-react';
import { collectDefaultExpandedIds, type AncestryDisplayMode } from './spouse-ancestry';
import {
  centerDiagramPerson, diagramPathTo, diagramOverview, DIAGRAM_MIN_SCALE,
  classicHouseholdView,
  fitWholeTree,
  preferredTreeView,
  zoomTreeAt,
  clampTreeScale,
  type TreeBounds,
} from './tree-viewport';

interface FamilyTreeProps {
  trace?: string[];
  traceTarget?: string;
  data: TreeNodeType | null;
  onNodeClick: (node: TreeNodeType) => void;
  onAddChild?: (parentId: string) => void;
  onAddSpouse?: (personId: string) => void;
  onAddParent?: (childId: string) => void;
  /** No-op kept on the prop type only for backwards-compat with existing callers. */
  onViewBirthFamily?: (personId: string, maidenName?: string) => void;
  readOnly?: boolean;
  /** Compact hides in-law ancestry; all retains full known links. */
  ancestryMode?: AncestryDisplayMode;
  onOpenSpouseAncestry?: (person: TreeNodeType) => void;
  onExploreFamilyBranches?: (personId: string) => void;
}

type Transform = { x: number; y: number; scale: number };

type PanSession = {
  pointerId: number;
  startX: number;
  startY: number;
  origX: number;
  origY: number;
  moved: boolean;
  captureActive: boolean;
  /** Pointer started on a button/link — suppress click after pan */
  startOnInteractive: boolean;
};

type PinchSession = {
  /** Initial distance between the two pointers in client coords */
  startDistance: number;
  /** Initial midpoint between the two pointers in client coords */
  startMidpointX: number;
  startMidpointY: number;
  /** Transform when the pinch began */
  origTransform: Transform;
};

function FamilyTreeInner({
  data, trace, traceTarget,
  onNodeClick,
  onAddChild,
  onAddSpouse,
  onAddParent,
  onViewBirthFamily,
  readOnly = false,
  ancestryMode = 'primary',
  onOpenSpouseAncestry,
  onExploreFamilyBranches,
}: FamilyTreeProps) {
  const treeView = useTreeViewOptional();
  const navigation = useTreeNavigation(data?.id ?? '');
  const focusedClassic = navigation.available && ancestryMode !== 'all';
  const discovery = useTreeDiscovery(data, navigation, focusedClassic);
  const classicIndex = discovery.index;
  const [mobileClassic, setMobileClassic] = useState(false);
  const [wholeOverview, setWholeOverview] = useState(false);
  const wholeOverviewRef = useRef(false);
  wholeOverviewRef.current = wholeOverview;
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)');
    const sync = () => setMobileClassic(media.matches);
    sync(); media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  const focusId = focusedClassic ? navigation.state.path.at(-1) : data?.id;
  const diagram = ancestryMode === 'all';
  const [diagramId, setDiagramId] = useState('');
  const [mapOpen, setMapOpen] = useState(false);
  const desiredId = navigation.state.path.at(-1) || data?.id;
  const diagramPath = useMemo(() => {
    if (!data || !classicIndex || !diagram) return [];
    const id = traceTarget || diagramId || desiredId || data.id;
    return diagramPathTo(data, id);
  }, [data, classicIndex, desiredId, diagramId, diagram, traceTarget]);
  const focusKey = focusedClassic ? JSON.stringify([navigation.state.path, navigation.state.households, navigation.state.ancestry]) : '';
  const containerRef = useRef<HTMLDivElement>(null);
  /** Inner positioned wrapper around the tree (used for bbox / fit) */
  const contentRef = useRef<HTMLDivElement>(null);

  const [transform, setTransform] = useState<Transform>({ x: 0, y: 0, scale: 0.85 });
  const transformRef = useRef(transform);
  const panSessionRef = useRef<PanSession | null>(null);
  const pinchRef = useRef<PinchSession | null>(null);
  /** Active pointers, tracked for pinch detection */
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());

  const [isDragging, setIsDragging] = useState(false);
  const [isPinching, setIsPinching] = useState(false);
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  /**
   * View state is intentionally independent from tree data. When a background
   * refresh returns a new data object for the same family, the user's pan,
   * zoom, and expanded/collapsed branches must stay exactly where they are.
   */
  const activeRootIdRef = useRef<string | null>(null);
  const initialFitDoneRef = useRef(false);
  const userAdjustedViewRef = useRef(false);
  const viewModeRef = useRef<'readable' | 'fit'>('readable');
  const lastContainerSizeRef = useRef<{ width: number; height: number } | null>(null);

  useEffect(() => {
    transformRef.current = transform;
  }, [transform]);

  /**
   * Initialize default branch expansion only when switching to a genuinely
   * different tree. Data updates within the same family preserve the viewer's
   * current expanded/collapsed state.
   */
  useEffect(() => {
    if (!data) return;
    if (activeRootIdRef.current === data.id) return;

    activeRootIdRef.current = data.id;
    initialFitDoneRef.current = false;
    userAdjustedViewRef.current = false;
    viewModeRef.current = 'readable';
    setExpandedNodes(collectDefaultExpandedIds(data));
  }, [data]);

  const jumpTo = useCallback((id: string) => {
    if (!classicIndex || !data) return;
    const path = diagramPathTo(data, id);
    setExpandedNodes(previous => new Set([...previous, ...path.slice(0,-1)]));
    setDiagramId(id);
    setMapOpen(false);
    userAdjustedViewRef.current = false;
  }, [classicIndex, data]);

  const entered = useRef('');
  useEffect(() => {
    if (!diagram || !data || !desiredId || !classicIndex) { entered.current = ''; return; }
    if (entered.current === data.id) return;
    entered.current = data.id;
    const params = new URLSearchParams(location.search);
    const target = params.get('node');
    if (params.has('expanded')) {
      setExpandedNodes(new Set((params.get('expanded') ?? '').split(',').filter(id => classicIndex.people.has(id))));
    }
    jumpTo(target && classicIndex.people.has(target) ? target : desiredId);
  }, [diagram, data, desiredId, jumpTo, classicIndex]);

  useEffect(() => {
    if (!diagram || !diagramId || !data || entered.current !== data.id) return;
    updateTreeUrl(params => {
      params.set('node', diagramId);
      params.set('expanded', [...expandedNodes].slice(-60).join(','));
    });
  }, [diagram, diagramId, expandedNodes, data]);

  const cameraKey = diagram && !trace && data && diagramId ? ['diagram',data.id,diagramId,...expandedNodes].join('/') : '';
  const restoredRoot = useRef('');
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!cameraKey || mapOpen || !el || !data) return;
    const key = cameraKey + ':' + el.clientWidth + ':' + el.clientHeight;
    if (restoredRoot.current !== data.id) {
      restoredRoot.current = data.id;
      try {
        const camera = JSON.parse(sessionStorage.getItem(key) ?? 'null');
        if (camera && [camera.x,camera.y,camera.scale].every(Number.isFinite) && camera.scale >= DIAGRAM_MIN_SCALE && camera.scale <= 2) {
          userAdjustedViewRef.current = true;
          setTransform(camera);
        }
      } catch {}
    }
    const save = () => { try { sessionStorage.setItem(key, JSON.stringify(transformRef.current)); } catch {} };
    window.addEventListener('pagehide',save);
    return () => { save(); window.removeEventListener('pagehide',save); };
  }, [cameraKey, mapOpen, data]);

  /** Show the whole family on demand; it may be small at this scale. */
  const handleFit = useCallback(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    const contentWidth = content.scrollWidth;
    const contentHeight = content.scrollHeight;
    if (width <= 0 || height <= 0 || contentWidth <= 0 || contentHeight <= 0) return;
    setTransform((diagram ? diagramOverview : fitWholeTree)({ width, height, contentWidth, contentHeight }));
  }, [diagram]);

  /** Focus a readable family group while keeping every branch pannable. */
  const handleReadableView = useCallback((ancestryId?: string) => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content || !data) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    const contentWidth = content.scrollWidth;
    const contentHeight = content.scrollHeight;
    if (width <= 0 || height <= 0 || contentWidth <= 0 || contentHeight <= 0) return;

    const selectedId = focusId ?? data.id;
    const householdElement = focusedClassic ? Array.from(content.querySelectorAll<HTMLElement>('[data-focused-household]')).find(element => element.dataset.focusedHousehold === selectedId) : undefined;
    const ancestryElement = ancestryId ? Array.from(content.querySelectorAll<HTMLElement>('[data-ancestry-open]')).find(element => element.dataset.ancestryOpen === ancestryId) : undefined;
    const personElement = Array.from(content.querySelectorAll<HTMLElement>('[data-lineage-person]')).find(element => element.dataset.lineagePerson === (diagram ? traceTarget || diagramId || selectedId : selectedId))
      ?? (diagram ? content.querySelector<HTMLElement>('[data-lineage-person]') : null);
    const focusElement = ancestryElement ?? householdElement ?? personElement;

    let focus: TreeBounds | null = null;
    if (focusElement) {
      const contentRect = content.getBoundingClientRect();
      const targetRect = focusElement.getBoundingClientRect();
      const renderedScale = content.offsetWidth > 0
        ? contentRect.width / content.offsetWidth
        : transformRef.current.scale;

      if (renderedScale > 0) {
        focus = {
          x: (targetRect.left - contentRect.left) / renderedScale,
          y: (targetRect.top - contentRect.top) / renderedScale,
          width: targetRect.width / renderedScale,
          height: householdElement && !ancestryElement ? targetRect.height / renderedScale : Math.min(targetRect.height / renderedScale, height * 0.75),
        };
      }
    }

    const view = { width, height, contentWidth, contentHeight };
    if (diagram && focus) {
      setTransform(centerDiagramPerson(width, height, focus, ancestryId === 'keep-zoom' ? Math.max(1, transformRef.current.scale) : 1));
      return;
    }
    setTransform(householdElement && !ancestryElement && focus && contentHeight > height - 48
      ? classicHouseholdView(view, focus)
      : preferredTreeView(view, focus));
  }, [data, focusId, focusedClassic, diagram, diagramId, traceTarget]);

  useLayoutEffect(() => {
    if (!diagram) return;
    if (mapOpen) handleFit();
    else if (traceTarget || !userAdjustedViewRef.current) handleReadableView('keep-zoom');
  }, [diagram, diagramId, traceTarget, mapOpen, expandedNodes, handleFit, handleReadableView]);

  const fitBranch = useCallback(() => {
    userAdjustedViewRef.current = false;
    setMapOpen(false);
    handleReadableView();
  }, [handleReadableView]);

  /**
   * Auto-fit once for each family/root. Subsequent data updates deliberately
   * do not re-fit — that is what caused the visible snap/re-render experience.
   */
  useEffect(() => {
    if (!data || diagram || focusedClassic || initialFitDoneRef.current) return;

    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        handleReadableView();
        initialFitDoneRef.current = true;
      });
    });

    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [data, diagram, focusedClassic, handleReadableView]);

  /**
   * Keep the initial view responsive to a meaningful container resize, but
   * once the user pans or zooms we preserve their exact viewport. They can use
   * the Fit/Reset controls whenever they want to recenter.
   */
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;

      const width = entry.contentRect.width;
      const height = entry.contentRect.height;
      const previous = lastContainerSizeRef.current;
      lastContainerSizeRef.current = { width, height };

      if (!previous || userAdjustedViewRef.current) return;
      if (Math.abs(previous.width - width) < 2 && Math.abs(previous.height - height) < 2) return;

      window.requestAnimationFrame(() => {
        if (diagram ? mapOpen : viewModeRef.current === 'fit') handleFit();
        else handleReadableView();
      });
    });

    ro.observe(el);
    return () => ro.disconnect();
  }, [handleFit, handleReadableView, mobileClassic, diagram, mapOpen]);

  const previousFocusKey = useRef('');
  const previousAncestry = useRef<Record<string, boolean>>({});
  const { readCamera, saveCamera } = navigation;
  useEffect(() => {
    if (!focusedClassic || mobileClassic) {
      previousFocusKey.current = '';
      return;
    }
    const opened = Object.keys(navigation.state.ancestry).find(key => navigation.state.ancestry[key] && !previousAncestry.current[key]);
    previousAncestry.current = navigation.state.ancestry;
    if (previousFocusKey.current === focusKey) return;
    if (previousFocusKey.current && !wholeOverview) saveCamera(previousFocusKey.current, transformRef.current);
    if (wholeOverview) setWholeOverview(false);
    userAdjustedViewRef.current = false;
    viewModeRef.current = 'readable';
    const restored = readCamera(focusKey);
    const frame = window.requestAnimationFrame(() => {
      previousFocusKey.current = focusKey;
      if (restored) setTransform(restored);
      else handleReadableView(opened?.split(':')[0]);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusKey, focusedClassic, mobileClassic, handleReadableView, navigation.state.ancestry, readCamera, saveCamera, wholeOverview]);
  useEffect(() => () => {
    if (focusedClassic && !wholeOverviewRef.current && previousFocusKey.current) saveCamera(previousFocusKey.current, transformRef.current);
  }, [focusedClassic, saveCamera]);
  useEffect(() => {
    if (!mobileClassic || !focusedClassic || !focusId) return;
    const scroller = contentRef.current;
    if (!scroller) return;
    const household = scroller.querySelector<HTMLElement>('[data-focused-household]');
    const top = household ? household.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
    scroller.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
  }, [focusId, focusedClassic, mobileClassic, navigation.state.households]);

  const zoomFromCenter = useCallback((increment: number) => {
    const container = containerRef.current;
    if (!container) return;
    userAdjustedViewRef.current = true;
    const point = { x: container.clientWidth / 2, y: container.clientHeight / 2 };
    if (diagram && mapOpen) { fitBranch(); return; }
    const card = container.querySelector('[data-diagram-selected]')?.getBoundingClientRect();
    const bounds = container.getBoundingClientRect();
    if (diagram && card && card.left < bounds.right && card.right > bounds.left && card.top < bounds.bottom && card.bottom > bounds.top) {
      point.x = card.left + card.width/2 - bounds.left;
      point.y = card.top + card.height/2 - bounds.top;
    }
    setTransform(current => zoomTreeAt(current, Math.max(diagram ? DIAGRAM_MIN_SCALE : 0, current.scale + increment), point));
  }, [diagram, mapOpen, fitBranch]);

  const handleZoomIn = useCallback(() => zoomFromCenter(0.15), [zoomFromCenter]);
  const handleZoomOut = useCallback(() => zoomFromCenter(-0.15), [zoomFromCenter]);

  const handleManualFit = useCallback(() => {
    userAdjustedViewRef.current = false;
    viewModeRef.current = 'fit';
    if (focusedClassic && classicIndex && !wholeOverview) {
      saveCamera(focusKey, transformRef.current);
      setExpandedNodes(new Set(classicIndex.people.keys()));
      setWholeOverview(true);
    } else handleFit();
  }, [handleFit, focusedClassic, classicIndex, wholeOverview, saveCamera, focusKey]);

  useEffect(() => {
    if (!wholeOverview) return;
    const frame = window.requestAnimationFrame(() => handleFit());
    return () => window.cancelAnimationFrame(frame);
  }, [wholeOverview, handleFit]);

  const handleReset = useCallback(() => {
    userAdjustedViewRef.current = false;
    viewModeRef.current = 'readable';
    if (wholeOverview) {
      setWholeOverview(false);
      window.requestAnimationFrame(() => handleReadableView());
    } else handleReadableView();
  }, [handleReadableView, wholeOverview]);

  // Wheel zoom for desktop (mobile uses pinch). Attach once so data refreshes
  // never tear down/rebuild the gesture listener.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      userAdjustedViewRef.current = true;
      const delta = e.deltaY > 0 ? -0.08 : 0.08;
      const rect = el.getBoundingClientRect();
      const point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      setTransform((current) => zoomTreeAt(current, Math.max(diagram && !mapOpen ? DIAGRAM_MIN_SCALE : 0, current.scale + delta), point));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [mobileClassic, focusedClassic, diagram, mapOpen]);

  // ---------- Pointer / pan / pinch handling ----------

  const startPinchIfNeeded = useCallback(() => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return;
    const [a, b] = pts;
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    pinchRef.current = {
      startDistance: Math.hypot(dx, dy) || 1,
      startMidpointX: (a.x + b.x) / 2,
      startMidpointY: (a.y + b.y) / 2,
      origTransform: { ...transformRef.current },
    };
    userAdjustedViewRef.current = true;
    // Cancel any single-finger pan so the gesture switches cleanly to pinch.
    panSessionRef.current = null;
    setIsDragging(false);
    setIsPinching(true);
    treeView?.markPanEnded();
  }, [treeView]);

  const handlePointerDownCapture = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-tree-controls]')) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size >= 2) {
      startPinchIfNeeded();
      return;
    }

    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const startOnInteractive = !!(e.target as HTMLElement).closest(
      'button, a[href], [role="button"]'
    );

    const t = transformRef.current;
    panSessionRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origX: t.x,
      origY: t.y,
      moved: false,
      captureActive: false,
      startOnInteractive,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size >= 2 && pinchRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const [a, b] = pts;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const dist = Math.hypot(dx, dy) || 1;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;

      const orig = pinchRef.current.origTransform;
      const ratio = dist / pinchRef.current.startDistance;
      const nextScale = clampTreeScale(Math.max(diagram && !mapOpen ? DIAGRAM_MIN_SCALE : 0, orig.scale * ratio));

      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();

      const cx = pinchRef.current.startMidpointX - rect.left;
      const cy = pinchRef.current.startMidpointY - rect.top;
      const contentX = (cx - orig.x) / orig.scale;
      const contentY = (cy - orig.y) / orig.scale;

      const mx = midX - rect.left;
      const my = midY - rect.top;
      const nextX = mx - contentX * nextScale;
      const nextY = my - contentY * nextScale;

      userAdjustedViewRef.current = true;
      setTransform({ x: nextX, y: nextY, scale: nextScale });
      return;
    }

    const s = panSessionRef.current;
    if (!s || e.pointerId !== s.pointerId) return;

    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;

    if (Math.hypot(dx, dy) > 6) {
      s.moved = true;
      if (!s.captureActive) {
        s.captureActive = true;
        userAdjustedViewRef.current = true;
        setIsDragging(true);
        if (s.startOnInteractive && treeView) {
          treeView.markPanEnded();
        }
        try {
          containerRef.current?.setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }
      setTransform({
        scale: transformRef.current.scale,
        x: s.origX + dx,
        y: s.origY + dy,
      });
    }
  };

  const endPan = (e: React.PointerEvent) => {
    activePointersRef.current.delete(e.pointerId);

    if (activePointersRef.current.size < 2 && pinchRef.current) {
      pinchRef.current = null;
      setIsPinching(false);
    }

    const s = panSessionRef.current;
    if (s && e.pointerId === s.pointerId) {
      panSessionRef.current = null;
      setIsDragging(false);
      if (s.captureActive) {
        try {
          if (containerRef.current?.hasPointerCapture?.(e.pointerId)) {
            containerRef.current.releasePointerCapture(e.pointerId);
          }
        } catch {
          /* ignore */
        }
      }
    }
  };

  const shownNodes = useMemo(() => {
    if (!diagram || !data || !classicIndex) return expandedNodes;
    if (mapOpen) return new Set(classicIndex.people.keys());
    if (!trace) return expandedNodes;
    const expanded = new Set(expandedNodes);
    for (const id of trace) {
      for (const parent of diagramPathTo(data, id).slice(0,-1)) expanded.add(parent);
    }
    return expanded;
  }, [diagram, mapOpen, trace, expandedNodes, data, classicIndex]);

  const toggleExpanded = (nodeId: string) => {
    if (diagram) {
      setDiagramId(nodeId);
      userAdjustedViewRef.current = false;
    }
    setExpandedNodes((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(nodeId)) {
        newSet.delete(nodeId);
      } else {
        newSet.add(nodeId);
      }
      return newSet;
    });
  };

  if (!data) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-slate-500" role="status">
        <div className="w-24 h-24 mb-6 bg-slate-100 rounded-full flex items-center justify-center" aria-hidden>
          <Move className="w-12 h-12 text-slate-300" />
        </div>
        <h3 className="text-xl font-semibold text-slate-700 mb-2">No Family Tree Yet</h3>
        <p className="text-sm max-w-md text-center px-4">
          Start building your family tree by adding the first person.
          Tap &ldquo;Add Person&rdquo; to get started.
        </p>
      </div>
    );
  }

  if (focusedClassic && classicIndex && mobileClassic) return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-white" aria-label="Interactive family tree">
      <ClassicNavigationBar tree={data} index={classicIndex} navigation={navigation} discovery={discovery} />
      <div ref={contentRef} data-tree-scroll="classic" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#fbfcfb]">
        <ClassicBranchRenderer tree={data} index={classicIndex} navigation={navigation} onProfile={onNodeClick} onAddChild={readOnly ? undefined : onAddChild} onAddSpouse={readOnly ? undefined : onAddSpouse} onAddParent={readOnly ? undefined : onAddParent} onLoad={id => { void discovery.load(id); }} mobile />
      </div>
    </div>
  );

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-white"
      role="region"
      aria-label="Interactive family tree"
    >
      {diagram && <style>{`[data-diagram-selected] > div:first-child { outline: 2px solid #126356; outline-offset: 2px; }`}</style>}
      {diagram && classicIndex && <DiagramControls root={data} index={classicIndex} path={diagramPath}
        expanded={shownNodes} scale={transform.scale} overview={mapOpen} focus={jumpTo} toggle={toggleExpanded}
        zoom={zoomFromCenter} fit={fitBranch} showOverview={() => setMapOpen(true)} />}
      {focusedClassic && classicIndex && <ClassicNavigationBar tree={data} index={classicIndex} navigation={navigation} discovery={discovery} />}
      <div className="relative min-h-0 flex-1">
      {wholeOverview && <div className="absolute right-3 top-3 z-10 rounded-lg bg-white px-3 py-2 text-xs shadow-sm">Whole-tree overview · <button type="button" className="font-semibold text-[#14564f] underline" onClick={handleReset}>Return to selected branch</button></div>}
      <div
        className="absolute inset-0 opacity-[0.04] pointer-events-none"
        style={{
          backgroundImage: `
            linear-gradient(to right, #94a3b8 1px, transparent 1px),
            linear-gradient(to bottom, #94a3b8 1px, transparent 1px)
          `,
          backgroundSize: '40px 40px',
        }}
        aria-hidden="true"
      />

      <div
        ref={containerRef}
        className={`absolute inset-0 touch-none select-none ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDownCapture={handlePointerDownCapture}
        onPointerMove={handlePointerMove}
        onPointerUp={endPan}
        onPointerCancel={endPan}
        onLostPointerCapture={endPan}
      >
        <div
          ref={contentRef}
          className={diagram ? 'absolute w-max' : 'absolute motion-reduce:!transition-none'}
          onClickCapture={diagram && mapOpen ? event => {
            const id = (event.target as HTMLElement).closest<HTMLElement>('[data-lineage-person]')?.dataset.lineagePerson;
            event.preventDefault();
            event.stopPropagation();
            if (id) jumpTo(id);
          } : undefined}
          style={{
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            transformOrigin: '0 0',
            transition: diagram || isDragging || isPinching ? 'none' : 'transform 0.35s cubic-bezier(.2,.8,.2,1)',
          }}
        >
          {diagram && trace && <TraceOverlay path={trace} />}
          {focusedClassic && classicIndex && !wholeOverview ? <ClassicBranchRenderer tree={data} index={classicIndex} navigation={navigation} onProfile={onNodeClick} onAddChild={readOnly ? undefined : onAddChild} onAddSpouse={readOnly ? undefined : onAddSpouse} onAddParent={readOnly ? undefined : onAddParent} onLoad={id => { void discovery.load(id); }} /> : <div className="flex flex-col items-center gap-12">
          <TreeNode
            node={data}
            onNodeClick={onNodeClick}
            onAddChild={readOnly ? undefined : onAddChild}
            onAddSpouse={readOnly ? undefined : onAddSpouse}
            onAddParent={readOnly ? undefined : onAddParent}
            onViewBirthFamily={onViewBirthFamily}
            ancestryMode={wholeOverview ? 'all' : ancestryMode}

            onOpenSpouseAncestry={onOpenSpouseAncestry}
            onExploreFamilyBranches={onExploreFamilyBranches}
            diagramSelection={diagram ? traceTarget || diagramId : undefined}
            expandedNodes={shownNodes}
            toggleExpanded={toggleExpanded}
            level={0}
            isRoot={true}
            readOnly={readOnly}
          />
            {!!data.disconnectedBranches?.length && <section className="w-full min-w-[420px] rounded-2xl border border-dashed border-amber-300 bg-amber-50/30 p-6" aria-label="Disconnected family branches">
              <h2 className="mb-1 text-center text-lg font-semibold text-slate-800">Branches requiring reconnection</h2>
              <p className="mb-6 text-center text-sm text-slate-600">These family members are preserved. No parental connection to the main tree is implied.</p>
              <div className="flex items-start justify-center gap-12">
                {data.disconnectedBranches.map(branch => (
          <TreeNode
            key={branch.id}
            node={branch}
            onNodeClick={onNodeClick}
            onAddChild={readOnly ? undefined : onAddChild}
            onAddSpouse={readOnly ? undefined : onAddSpouse}
            onAddParent={readOnly ? undefined : onAddParent}
            onViewBirthFamily={onViewBirthFamily}
            ancestryMode={wholeOverview ? 'all' : ancestryMode}

            onOpenSpouseAncestry={onOpenSpouseAncestry}
            onExploreFamilyBranches={onExploreFamilyBranches}
            diagramSelection={diagram ? traceTarget || diagramId : undefined}
            expandedNodes={shownNodes}
            toggleExpanded={toggleExpanded}
            level={0}
            isRoot={false}
            readOnly={readOnly}
          />
                ))}
              </div>
            </section>}
          </div>}
        </div>
      </div>

      {!diagram && <>
      {!focusedClassic && !!data.disconnectedBranches?.length && <div data-tree-controls className="absolute right-3 top-3 z-10 max-w-[240px] rounded-lg border border-amber-200 bg-white p-3 text-xs shadow-sm"><p className="font-medium text-slate-800">{data.disconnectedBranches.length} disconnected branch(es) preserved</p><button type="button" className="mt-1 text-maroon-700 underline" onClick={handleManualFit}>Fit all branches on screen</button></div>}
      <TreeControls
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onReset={handleReset}
        onFit={handleManualFit}
        scale={transform.scale}
      />

      <div
        className="pointer-events-none absolute bottom-3 left-3 max-w-[min(100%,20rem)] rounded-full border border-slate-200/80 bg-white/90 px-3 py-1.5 text-[11px] text-slate-500 shadow-sm backdrop-blur-sm sm:bottom-4 sm:left-4 sm:text-xs"
        role="note"
      >
        <span className="hidden sm:inline">{focusedClassic && !wholeOverview ? 'Drag to pan · Scroll to zoom · ↓ opens a branch' : 'Drag to pan · Scroll or pinch to zoom · Tap a person for details'}</span>
        <span className="sm:hidden">Drag to pan · Pinch to zoom · Tap to view</span>
      </div>
      </>}
      </div>
    </div>
  );
}

export function FamilyTree(props: FamilyTreeProps) {
  return (
    <TreeViewProvider>
      <FamilyTreeInner {...props} />
    </TreeViewProvider>
  );
}
