import type { TreeNode } from '@/types';

/** Group children by recorded parent IDs; never infer parentage from marriage. */
export function groupClassicChildren(node: TreeNode, children: TreeNode[]) {
  const spouses = node.spouses ?? (node.spouse ? [node.spouse] : []);
  const people = [node, ...spouses];
  const groups = new Map<string, { id: string; label: string; children: TreeNode[] }>();
  const add = (ids: string[]) => {
    const id = ids.slice().sort().join(':') || 'unrecorded';
    let group = groups.get(id);
    if (!group) {
      const names = ids.map(parentId => people.find(person => person.id === parentId)?.name ?? 'Other recorded parent');
      group = { id, label: names.length === 1 ? 'Recorded parent: ' + names[0] : names.length ? names.join(' & ') : 'Parent links not specified in this household', children: [] };
      groups.set(id, group);
    }
    return group;
  };
  for (const spouse of spouses) add([node.id, spouse.id]);
  for (const child of children) {
    const recorded = child.parentIds ?? [];
    const known = people.filter(person => recorded.includes(person.id)).map(person => person.id);
    add(known).children.push(child);
  }
  return [...groups.values()];
}

/** Open the chosen branch and collapse unrelated descendant paths. */
export function classicExpansionPath(root: TreeNode, targetId: string): string[] {
  const seen = new Set<TreeNode>();
  function visit(node: TreeNode, path: string[]): string[] | null {
    if (seen.has(node)) return null;
    seen.add(node);
    if (node.id === targetId) return [...path, node.id];
    for (const child of node.children ?? []) {
      const found = visit(child, [...path, node.id]);
      if (found) return found;
    }
    for (const relative of [...(node.parents ?? []), ...(node.spouses ?? (node.spouse ? [node.spouse] : [])),
      ...(node.collateralChildren ?? []), ...(node.disconnectedBranches ?? [])]) {
      const found = visit(relative, path);
      if (found) return found;
    }
    return null;
  }
  return visit(root, []) ?? [targetId];
}
