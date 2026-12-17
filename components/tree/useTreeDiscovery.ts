'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TreeNode } from '@/types';
import { indexFamilyTree, type FamilyIndex } from './family-branches';
import type { TreeNavigation } from './TreeNavigationProvider';

type BranchResponse = { success: boolean; nodes: TreeNode[]; matches: string[]; path: string[] | null };
type Cache = { nodes: Map<string, TreeNode>; responses: Map<string, { at: number; response: BranchResponse }> };
const caches = new WeakMap<TreeNode, Cache>();
const ttl = 30_000;

function cacheFor(tree: TreeNode): Cache {
  let cache = caches.get(tree);
  if (!cache) { cache = { nodes: new Map(), responses: new Map() }; caches.set(tree, cache); }
  return cache;
}

export function mergeNavigationNodes(base: FamilyIndex, nodes: Iterable<TreeNode>): FamilyIndex {
  const people = new Map(base.people);
  const childIdsByParent = new Map<string, Set<string>>([...base.childIdsByParent].map(([id, children]) => [id, new Set(children)]));
  for (const node of nodes) {
    const previous = people.get(node.id);
    const partners = new Map((previous?.spouses ?? (previous?.spouse ? [previous.spouse] : [])).map(p => [p.id, p]));
    for (const spouse of node.spouses ?? []) partners.set(spouse.id, { ...partners.get(spouse.id), ...spouse });
    people.set(node.id, { ...previous, ...node, spouses: [...partners.values()], spouse: [...partners.values()][0] });
    for (const parent of node.parentIds ?? []) {
      const children = childIdsByParent.get(parent) ?? new Set<string>();
      children.add(node.id); childIdsByParent.set(parent, children);
    }
  }
  return { people, childIdsByParent };
}

async function request(tree: TreeNode, params: Record<string, string>, signal?: AbortSignal): Promise<BranchResponse> {
  const response = await fetch('/api/tree/navigation?' + new URLSearchParams({ rootId: tree.id, ...params }), { signal });
  const data = await response.json() as BranchResponse;
  if (!response.ok || !data.success) throw new Error('Family data could not be loaded.');
  return data;
}

/** The overview/export tree remains intact. Additional branch reads are bounded,
 * cached against this exact tree snapshot and shared between both interactive views. */
export function useTreeDiscovery(tree: TreeNode | null, navigation: TreeNavigation, enabled: boolean) {
  const currentId = navigation.state.path.at(-1);
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(0);
  const [error, setError] = useState('');
  const [remote, setRemote] = useState<{ query: string; nodes: TreeNode[]; matches: string[] }>({ query: '', nodes: [], matches: [] });
  const [searchError, setSearchError] = useState(false);
  const [query, setQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const scope = useRef(tree);
  scope.current = tree;
  const base = useMemo(() => tree ? indexFamilyTree(tree) : null, [tree]);
  const index = useMemo(() => base && tree ? mergeNavigationNodes(base, cacheFor(tree).nodes.values()) : null, [base, tree, revision]);

  const load = useCallback(async (id: string, signal?: AbortSignal) => {
    if (!tree || !enabled) return null;
    const cache = cacheFor(tree);
    const cached = cache.responses.get(id);
    if (cached && Date.now() - cached.at < ttl) return cached.response;
    setPending(p => p + 1);
    setError('');
    try {
      const response = await request(tree, { personId: id }, signal);
      if (signal?.aborted || scope.current !== tree) return null;
      cache.responses.set(id, { at: Date.now(), response });
      for (const node of response.nodes) cache.nodes.set(node.id, node);
      setRevision(value => value + 1);
      return response;
    } catch {
      if (!signal?.aborted && scope.current === tree) setError('Could not load this branch. Try again.');
      return null;
    } finally { setPending(p => Math.max(0, p - 1)); }
  }, [tree, enabled]);

  useEffect(() => {
    if (!enabled || !currentId) return;
    const controller = new AbortController();
    void load(currentId, controller.signal);
    return () => controller.abort();
  }, [currentId, enabled, load]);

  useEffect(() => {
    if (!tree || !enabled || !query.trim()) { setSearchLoading(false); return; }
    const controller = new AbortController();
    setSearchError(false); setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void request(tree, { q: query.trim() }, controller.signal).then(data => {
        if (!controller.signal.aborted) setRemote({ query, nodes: data.nodes, matches: data.matches });
      }).catch(() => { if (!controller.signal.aborted) setSearchError(true); }).finally(() => {
        if (!controller.signal.aborted) setSearchLoading(false);
      });
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [tree, enabled, query]);

  const searchIndex = useMemo(() => index && remote.query === query ? mergeNavigationNodes(index, remote.nodes) : index, [index, remote, query]);
  const remoteMatches = remote.query === query ? remote.matches : [];
  return { index, searchIndex, remoteMatches, query, setQuery, load, pending: pending > 0, error, searchLoading, searchError };
}
