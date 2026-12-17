// A lightweight, read-only relationship projection for interactive tree navigation.
export type NavEdge = {
  type: string; parentId: string | null; childId: string | null;
  spouse1Id: string | null; spouse2Id: string | null;
  startDate?: Date | null; endDate?: Date | null;
};
export function navigationGraph(edges: readonly NavEdge[], active: ReadonlySet<string>) {
  const children = new Map<string, Set<string>>();
  const parents = new Map<string, Set<string>>();
  const spouses = new Map<string, Map<string, NavEdge>>();
  const adjacency = new Map<string, Set<string>>();
  const add = (map: Map<string, Set<string>>, a: string, b: string) => {
    const values = map.get(a) ?? new Set<string>(); values.add(b); map.set(a, values);
  };
  const addSpouse = (a: string, b: string, edge: NavEdge) => {
    const values = spouses.get(a) ?? new Map<string, NavEdge>(); values.set(b, edge); spouses.set(a, values);
  };
  for (const edge of edges) {
    const isParent = edge.type === 'PARENT_CHILD';
    if (!isParent && edge.type !== 'SPOUSE') continue;
    const a = isParent ? edge.parentId : edge.spouse1Id;
    const b = isParent ? edge.childId : edge.spouse2Id;
    if (!a || !b || a === b) continue;
    add(adjacency, a, b); add(adjacency, b, a);
    if (!active.has(a) || !active.has(b)) continue;
    if (isParent) { add(children, a, b); add(parents, b, a); }
    else { addSpouse(a, b, edge); addSpouse(b, a, edge); }
  }
  const scope = (seeds: string[]) => {
    const seen = new Set<string>(seeds), queue = [...seen];
    for (let i = 0; i < queue.length; i++) for (const id of adjacency.get(queue[i]) ?? []) {
      if (!seen.has(id)) { seen.add(id); queue.push(id); }
    }
    return new Set([...seen].filter(id => active.has(id)));
  };
  const offspring = (id: string) => {
    const family = new Set([id, ...(spouses.get(id)?.keys() ?? [])]);
    const result = new Set<string>();
    for (const member of family) for (const child of children.get(member) ?? []) if (!family.has(child)) result.add(child);
    return result;
  };
  const path = (root: string, target: string) => {
    const previous = new Map<string, string | null>([[root, null]]);
    const queue = [root];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      if (id === target) {
        const trail: string[] = [];
        for (let current: string | null = target; current !== null; current = previous.get(current) ?? null) trail.push(current);
        return trail.reverse();
      }
      for (const child of offspring(id)) if (!previous.has(child)) { previous.set(child, id); queue.push(child); }
    }
    return null;
  };
  // Two generations supply truthful child controls on every displayed child.
  // Parents and partners are included without opening their entire ancestry.
  const branch = (anchors: string[]) => {
    const visible = new Set(anchors);
    for (let generation = 0; generation < 2; generation++) {
      for (const id of [...visible]) for (const child of offspring(id)) visible.add(child);
    }
    return neighborhood([...visible]);
  };
  const neighborhood = (ids: string[]) => {
    const visible = new Set(ids);
    for (const id of ids) {
      for (const parent of parents.get(id) ?? []) visible.add(parent);
      for (const spouse of spouses.get(id)?.keys() ?? []) {
        visible.add(spouse);
        for (const parent of parents.get(spouse) ?? []) visible.add(parent);
      }
    }
    return visible;
  };
  return { children, parents, spouses, scope, path, branch, neighborhood };
}
