'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { TreeNode } from '@/types';
import { useTreeNavigation } from './TreeNavigationProvider';
import { findFamilyLinePath, indexFamilyTree } from './family-branches';

export type VisitView = 'explorer' | 'classic' | 'diagram' | 'list' | 'directory';

export function updateTreeUrl(change: (params: URLSearchParams) => void) {
  const url = new URL(location.href);
  if (!/^\/tree(?:\/|$)/.test(url.pathname)) return;
  change(url.searchParams);
  if (url.href !== location.href) history.replaceState(history.state, '', url);
}
export function treeReturnLink(value: string | null) {
  return value && /^\/tree(?:\/[\w-]+)?(?:\?[^#]*)?$/.test(value) ? value : '/tree';
}
export function profileFromTree(id: string) {
  return (
    '/person/' +
    encodeURIComponent(id) +
    '?fromTree=' +
    encodeURIComponent(location.pathname + location.search)
  );
}

// Store only identifiers in links. Scroll and camera positions stay in this tab.
export function useTreeVisit(
  tree: TreeNode | null | undefined,
  view: VisitView,
  selected: string | undefined,
  restoreView: (v: VisitView) => void,
  open: (id: string) => void,
) {
  const root = tree?.id ?? '';
  const index = useMemo(() => (tree ? indexFamilyTree(tree) : null), [tree]);
  const { state, restore } = useTreeNavigation(root);
  const initialized = useRef('');
  const [ready, setReady] = useState('');
  useEffect(() => {
    if (!root || !index || initialized.current === root) return;
    initialized.current = root;
    const params = new URLSearchParams(location.search);
    const v = params.get('view');
    if (v === 'classic' || v === 'diagram' || v === 'list' || v === 'directory' || v === 'explorer')
      restoreView(v);
    const focus = params.get('focus') || params.get('person') || root;
    const start = params.get('start') ?? root;
    const path =
      findFamilyLinePath(index, index.people.has(start) ? start : root, focus) ??
      (index.people.has(focus) ? [focus] : [root]);
    const households: Record<string, string> = {};
    for (const key of params.getAll('open').slice(0, 40)) {
      const [type, id, spouse] = key.split(':');
      if (index.people.has(id) && (type === 'other' || (type === 'marriage' && index.people.has(spouse))))
        households[id] = key;
    }
    const ancestry = Object.fromEntries(
      params
        .getAll('ancestor')
        .slice(0, 40)
        .filter((key) => key.split(':').every((id) => index.people.has(id)))
        .map((key) => [key, true]),
    );
    restore({ path, households, ancestry });
    const person = params.get('person');
    if (person && index.people.has(person)) open(person);
    setReady(root);
  }, [index, root, open, restore, restoreView]);

  useEffect(() => {
    if (!root || ready !== root) return;
    updateTreeUrl((params) => {
      for (const key of ['focus', 'start', 'view', 'person', 'open', 'ancestor']) params.delete(key);
      if (view !== 'explorer' || selected || state.path.length > 1) params.set('view', view);
      if (state.path[0] !== root) params.set('start', state.path[0]);
      if (selected || state.path.at(-1) !== root) params.set('focus', state.path.at(-1) ?? root);
      if (selected) params.set('person', selected);
      for (const key of Object.values(state.households).filter(Boolean).slice(-40))
        if (key) params.append('open', key);
      for (const key of Object.keys(state.ancestry)
        .filter((k) => state.ancestry[k])
        .slice(-40))
        params.append('ancestor', key);
      if (view !== 'list' && view !== 'directory') {
        params.delete('status');
        params.delete('generation');
        params.delete('household');
      }
      if (view !== 'diagram') {
        params.delete('node');
        params.delete('expanded');
      }
    });
  }, [root, ready, state, view, selected]);
  useEffect(() => {
    if (!root || ready !== root) return;
    const key = ['tree-scroll', root, view, ...state.path].join('/');
    const el = document.querySelector<HTMLElement>('[data-tree-scroll="' + view + '"]');
    if (!el) return;
    const save = () => {
      try {
        sessionStorage.setItem(key, String(el.scrollTop));
      } catch {}
    };
    const frame = requestAnimationFrame(() => {
      try {
        const previous = sessionStorage.getItem(key);
        if (previous !== null) el.scrollTo({ top: Number(previous), behavior: 'instant' });
      } catch {}
      el.addEventListener('scroll', save, { passive: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', save);
    };
  }, [root, ready, view, state.path]);
  return index;
}
