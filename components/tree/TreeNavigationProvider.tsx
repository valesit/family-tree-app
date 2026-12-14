'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

type Snapshot = {
  path: string[];
  households: Record<string, string | null>;
  ancestry: Record<string, boolean>;
};
type Navigation = Snapshot & { history: Snapshot[] };
type Update = (previous: Navigation) => Navigation;
type Store = { states: Record<string, Navigation>; update: (root: string, fn: Update) => void };
const Context = createContext<Store | null>(null);

function initial(root: string): Navigation {
  return { path: [root], households: {}, ancestry: {}, history: [] };
}

export function TreeNavigationProvider({ children }: { children: ReactNode }) {
  const [states, setStates] = useState<Record<string, Navigation>>({});
  const update = useCallback((root: string, fn: Update) => {
    setStates(previous => ({ ...previous, [root]: fn(previous[root] ?? initial(root)) }));
  }, []);
  return <Context.Provider value={{ states, update }}>{children}</Context.Provider>;
}

/** Navigation is scoped to a canonical family root; no write to stored relationships. */
export function useTreeNavigation(root: string) {
  const context = useContext(Context);
  const [local, setLocal] = useState<Record<string, Navigation>>({});
  const fallback = useMemo(() => initial(root), [root]);
  const state = (context ? context.states[root] : local[root]) ?? fallback;
  const storeUpdate = context?.update;
  const update = useCallback((fn: Update) => {
    if (storeUpdate) storeUpdate(root, fn);
    else setLocal(previous => ({ ...previous, [root]: fn(previous[root] ?? initial(root)) }));
  }, [root, storeUpdate]);
  const setPath = useCallback((path: string[]) => update(previous => ({
    ...previous, path: path.length ? path : [root],
  })), [root, update]);
  const setHousehold = useCallback((personId: string, householdId: string | null, path: string[]) =>
    update(previous => ({ ...previous, path, households: { ...previous.households, [personId]: householdId } })), [update]);
  const toggleAncestry = useCallback((key: string) => update(previous => ({
    ...previous, ancestry: { ...previous.ancestry, [key]: !previous.ancestry[key] },
  })), [update]);
  const enterPerspective = useCallback((path: string[]) => update(previous => ({
    path, households: {}, ancestry: {}, history: [...previous.history, {
      path: previous.path, households: previous.households, ancestry: previous.ancestry,
    }],
  })), [update]);
  const back = useCallback(() => update(previous => {
    const snapshot = previous.history[previous.history.length - 1];
    return snapshot ? { ...snapshot, history: previous.history.slice(0, -1) } : initial(root);
  }), [root, update]);
  const reset = useCallback(() => update(() => initial(root)), [root, update]);
  return { available: Boolean(context), state, setPath, setHousehold, toggleAncestry, enterPerspective, back, reset };
}
export type TreeNavigation = ReturnType<typeof useTreeNavigation>;
