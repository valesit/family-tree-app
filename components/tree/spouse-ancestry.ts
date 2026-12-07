import type { TreeNode } from '@/types';

export type AncestryDisplayMode = 'primary' | 'all';

/**
 * Collapse married-in ancestry in the compact view. A spouse who is a
 * recorded parent on the selected root's direct ancestor path is not in-law
 * ancestry and remains visible.
 * This changes presentation only, never the stored parent-child links.
 */
export function shouldCollapseSpouseAncestors(
  person: TreeNode,
  descendantNodeId: string,
  lineageParentIds: readonly string[] | undefined,
  mode: AncestryDisplayMode
): boolean {
  return (
    mode === 'primary' &&
    person.id !== descendantNodeId &&
    !lineageParentIds?.includes(person.id) &&
    Boolean(person.parents?.length)
  );
}

export type AncestorGeneration = { depth: number; people: TreeNode[] };

/** Group already-recorded ancestors without inventing links from surnames. */
export function collectAncestorGenerations(person: TreeNode): AncestorGeneration[] {
  const generations = new Map<number, TreeNode[]>();
  const visited = new Set([person.id]);
  let current: TreeNode[] = [person];

  for (let depth = 1; depth <= 10; depth++) {
    const parents: TreeNode[] = [];
    for (const child of current) {
      for (const parent of child.parents ?? []) {
        if (visited.has(parent.id)) continue;
        visited.add(parent.id);
        parents.push(parent);
      }
    }
    if (!parents.length) break;
    generations.set(depth, parents);
    current = parents;
  }

  return Array.from(generations, ([depth, people]) => ({ depth, people }))
    .sort((a, b) => b.depth - a.depth);
}

/** Open at most two generations, but never open a multi-spouse household by default. */
export function collectDefaultExpandedIds(root: TreeNode | null): Set<string> {
  const expanded = new Set<string>();
  if (!root) return expanded;
  function walk(node: TreeNode, depth: number) {
    const spouseCount = node.spouses?.length ?? (node.spouse ? 1 : 0);
    if (depth >= 2 || !node.children?.length || spouseCount > 1) return;
    expanded.add(node.id);
    node.children.forEach(child => walk(child, depth + 1));
  }
  walk(root, 0);
  for (const branch of root.disconnectedBranches ?? []) walk(branch, 0);
  return expanded;
}
