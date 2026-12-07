'use client';

import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { TreeNode as TreeNodeType } from '@/types';
import { TreeNode } from './TreeNode';
import { TreeControls } from './TreeControls';
import { TreeViewProvider, useTreeViewOptional } from './TreeViewContext';
import useSWR from 'swr';
import { indexFamilyTree } from './family-branches';
import { classicExpansionPath } from './classic-root';
import { Move } from 'lucide-react';
import type { AncestryDisplayMode } from './spouse-ancestry';
import {
  chooseTreeFocusId,
  fitWholeTree,
  preferredTreeView,
  zoomTreeAt,
  clampTreeScale,
  type TreeBounds,
} from './tree-viewport';

interface FamilyTreeProps {
  data: TreeNodeType | null;
  onNodeClick: (node: TreeNodeType) => void;
  onAddChild?: (parentId: string) => void;
  onAddSpouse?: (personId: string) => void;
  onAddParent?: (childId: string) => void;
  /** No-op kept on the prop type only for backwards-compat with existing callers. */
  onViewBirthFamily?: (personId: string, maidenName?: string) => void;
  readOnly?: boolean;
  /** Primary hides extended in-law ancestry; all retains full known links. */
  ancestryMode?: AncestryDisplayMode;
  rootCentric?: boolean;
  savedRootId?: string;
  viewingRootId?: string | null;
  onViewingRootChange?: (id: string | null) => void;
  showExtendedAncestry?: boolean;
  onSetRoot?: (id: string) => void;
  onOpenSpouseAncestry?: (person: TreeNodeType) => void;
  onExploreFamilyBranches?: (personId: string) => void;
}

/** Open first two generations by default (depth 0–1 nodes with children). */
function collectDefaultExpandedIds(node: TreeNodeType | null): Set<string> {
  const ids = new Set<string>();
  if (!node) return ids;

  function walk(n: TreeNodeType, depth: number) {
    if (n.children && n.children.length > 0 && depth < 2) {
      ids.add(n.id);
      for (const c of n.children) {
        walk(c, depth + 1);
      }
    }
  }
  walk(node, 0);
  for (const branch of node.disconnectedBranches ?? []) walk(branch, 0);
  return ids;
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
  data,
  onNodeClick,
  onAddChild,
  onAddSpouse,
  onAddParent,
  onViewBirthFamily,
  readOnly = false,
  ancestryMode = 'all',
  rootCentric = false,
  savedRootId,
  showExtendedAncestry = false,
  onSetRoot,
  onOpenSpouseAncestry,
  onExploreFamilyBranches,
}: FamilyTreeProps) {
  const treeView = useTreeViewOptional();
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
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [resetRevision, setResetRevision] = useState(0);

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
    setExpandedNodes(rootCentric ? new Set([data.id]) : collectDefaultExpandedIds(data));
  }, [data, rootCentric]);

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
    setTransform(fitWholeTree({ width, height, contentWidth, contentHeight }));
  }, []);

  /** Focus a readable family group while keeping every branch pannable. */
  const handleReadableView = useCallback(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content || !data) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    const contentWidth = content.scrollWidth;
    const contentHeight = content.scrollHeight;
    if (width <= 0 || height <= 0 || contentWidth <= 0 || contentHeight <= 0) return;

    const selectedId = rootCentric ? data.id : chooseTreeFocusId(data);
    const focusElement = Array.from(
      content.querySelectorAll<HTMLElement>('[data-lineage-person]')
    ).find((element) => element.dataset.lineagePerson === selectedId);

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
          height: targetRect.height / renderedScale,
        };
      }
    }

    setTransform(preferredTreeView({ width, height, contentWidth, contentHeight }, focus));
  }, [data, rootCentric]);

  /**
   * Auto-fit once for each family/root. Subsequent data updates deliberately
   * do not re-fit — that is what caused the visible snap/re-render experience.
   */
  useEffect(() => {
    if (!data || initialFitDoneRef.current) return;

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
  }, [data, handleReadableView]);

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
        if (viewModeRef.current === 'fit') handleFit();
        else handleReadableView();
      });
    });

    ro.observe(el);
    return () => ro.disconnect();
  }, [handleFit, handleReadableView]);

  const zoomFromCenter = useCallback((increment: number) => {
    const container = containerRef.current;
    if (!container) return;
    userAdjustedViewRef.current = true;
    const point = { x: container.clientWidth / 2, y: container.clientHeight / 2 };
    setTransform((current) => zoomTreeAt(current, current.scale + increment, point));
  }, []);

  const handleZoomIn = useCallback(() => zoomFromCenter(0.15), [zoomFromCenter]);
  const handleZoomOut = useCallback(() => zoomFromCenter(-0.15), [zoomFromCenter]);

  const handleManualFit = useCallback(() => {
    userAdjustedViewRef.current = false;
    viewModeRef.current = 'fit';
    handleFit();
  }, [handleFit]);

  const handleReset = useCallback(() => {
    userAdjustedViewRef.current = false;
    viewModeRef.current = 'readable';
    if (rootCentric && data) {
      setExpandedNodes(new Set([data.id]));
      setResetRevision(current => current + 1);
      window.requestAnimationFrame(() => window.requestAnimationFrame(handleReadableView));
    } else handleReadableView();
  }, [handleReadableView, rootCentric, data]);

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
      setTransform((current) => zoomTreeAt(current, current.scale + delta, point));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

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
  }, []);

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
      const nextScale = clampTreeScale(orig.scale * ratio);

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

  const toggleExpanded = (nodeId: string) => {
    setExpandedNodes((prev) => {
      const newSet = new Set(prev);
      if (newSet.has(nodeId)) {
        newSet.delete(nodeId);
      } else {
        if (rootCentric && data) return new Set(classicExpansionPath(data, nodeId));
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

  return (
    <div
      className="relative w-full h-full overflow-hidden bg-white"
      role="region"
      aria-label="Interactive family tree"
    >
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
          className="absolute"
          style={{
            transform: `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`,
            transformOrigin: '0 0',
            transition: isDragging || pinchRef.current ? 'none' : 'transform 0.15s ease-out',
          }}
        >
          <div className="flex flex-col items-center gap-12">
          <TreeNode
            key={`${data.id}:${resetRevision}`}
            node={data}
            onNodeClick={onNodeClick}
            onAddChild={readOnly ? undefined : onAddChild}
            onAddSpouse={readOnly ? undefined : onAddSpouse}
            onAddParent={readOnly ? undefined : onAddParent}
            onViewBirthFamily={onViewBirthFamily}
            ancestryMode={ancestryMode}
            rootCentric={rootCentric}
            savedRootId={savedRootId}
            showExtendedAncestry={showExtendedAncestry}
            onSetRoot={onSetRoot}
            rootPersonId={rootCentric ? data.id : undefined}
            primaryCoupleId={rootCentric ? undefined : chooseTreeFocusId(data)}
            onOpenSpouseAncestry={onOpenSpouseAncestry}
            onExploreFamilyBranches={onExploreFamilyBranches}
            expandedNodes={expandedNodes}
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
            key={`${branch.id}:${resetRevision}`}
            node={branch}
            onNodeClick={onNodeClick}
            onAddChild={readOnly ? undefined : onAddChild}
            onAddSpouse={readOnly ? undefined : onAddSpouse}
            onAddParent={readOnly ? undefined : onAddParent}
            onViewBirthFamily={onViewBirthFamily}
            ancestryMode={ancestryMode}
            rootCentric={rootCentric}
            savedRootId={savedRootId}
            showExtendedAncestry={showExtendedAncestry}
            onSetRoot={onSetRoot}
            rootPersonId={rootCentric ? data.id : undefined}
            primaryCoupleId={rootCentric ? undefined : chooseTreeFocusId(data)}
            onOpenSpouseAncestry={onOpenSpouseAncestry}
            onExploreFamilyBranches={onExploreFamilyBranches}
            expandedNodes={expandedNodes}
            toggleExpanded={toggleExpanded}
            level={0}
            isRoot={false}
            readOnly={readOnly}
          />
                ))}
              </div>
            </section>}
          </div>
        </div>
      </div>

      {!!data.disconnectedBranches?.length && <div data-tree-controls className="absolute right-3 top-3 z-10 max-w-[240px] rounded-lg border border-amber-200 bg-white p-3 text-xs shadow-sm"><p className="font-medium text-slate-800">{data.disconnectedBranches.length} disconnected branch(es) preserved</p><button type="button" className="mt-1 text-maroon-700 underline" onClick={handleManualFit}>Fit all branches on screen</button></div>}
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
        <span className="hidden sm:inline">Drag to pan · Scroll or pinch to zoom · Tap a person for details</span>
        <span className="sm:hidden">Drag to pan · Pinch to zoom · Tap to view</span>
      </div>
    </div>
  );
}

/** Viewing a different root is local state, not a saved family-root change. */
function ClassicRootTree(props: FamilyTreeProps) {
  const { data } = props;
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const index = useMemo(() => data ? indexFamilyTree(data) : null, [data]);
  const requestedId = props.viewingRootId === undefined ? chosenId : props.viewingRootId;
  const selectedId = requestedId && index?.people.has(requestedId) ? requestedId : data?.id;
  useEffect(() => { setChosenId(null); setSearch(''); }, [data?.id]);
  const url = data && selectedId && selectedId !== data.id
    ? '/api/tree?rootId=' + encodeURIComponent(data.id) + '&viewRootId=' + encodeURIComponent(selectedId)
    : null;
  const { data: result, error, mutate } = useSWR<{ success: boolean; data?: { tree: TreeNodeType | null } }>(
    url, async (key: string) => {
      const response = await fetch(key);
      const json = await response.json();
      if (!response.ok || !json.success) throw new Error(json.error || 'Could not load selected root');
      return json;
    }
  );
  useEffect(() => { if (url) void mutate(); }, [data, url, mutate]);
  const tree = url ? result?.data?.tree ?? null : data;
  const people = Array.from(index?.people.values() ?? []).sort((a, b) => a.name.localeCompare(b.name));
  const query = search.trim().toLowerCase();
  const options = people.filter(person => person.id === selectedId || person.name.toLowerCase().includes(query));
  const selectRoot = (id: string) => { setChosenId(id); setSearch(''); props.onViewingRootChange?.(id); };
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {data && <div data-tree-controls className="flex shrink-0 flex-wrap items-center gap-2 border-b border-[#d6e5de] bg-white px-3 py-2">
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-[#14564f] sm:flex-none">Viewing root
          <input type="search" value={search} onChange={event => setSearch(event.target.value)}
            placeholder="Find a family member" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs sm:max-w-56" />
        </label>
        <select aria-label="Select viewing root" value={selectedId ?? ''} onChange={event => selectRoot(event.target.value)}
          className="min-w-0 max-w-full flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs sm:max-w-72">
          {options.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select>
        {selectedId !== data.id && <button type="button" onClick={() => selectRoot(data.id)}
          className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-[#14564f]">Return to starting root</button>}
      </div>}
      <div className="relative min-h-0 flex-1">
        {url && !tree ? <div role="status" className="flex h-full items-center justify-center p-4 text-sm text-slate-600">
          {error ? 'Unable to load this viewing root. Select another person or return to the starting root.' : 'Loading selected root…'}
        </div> : <FamilyTreeInner {...props} data={tree} savedRootId={data?.id} onSetRoot={selectRoot} />}
      </div>
    </div>
  );
}

export function FamilyTree(props: FamilyTreeProps) {
  return (
    <TreeViewProvider>
      {props.rootCentric ? <ClassicRootTree {...props} /> : <FamilyTreeInner {...props} />}
    </TreeViewProvider>
  );
}
