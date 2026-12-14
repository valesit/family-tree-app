import type { TreeNode } from '@/types';
import type { FamilyIndex } from './family-branches';

/** A visible relationship, not just a person present somewhere in the payload, counts. */
export function undisplayedParents(index: FamilyIndex, person: TreeNode, represented: readonly string[], visited: readonly string[] = []): TreeNode[] {
  const excluded = new Set([...represented, ...visited, person.id]);
  const ids = new Set([...(person.parentIds ?? []), ...(person.parents ?? []).map(parent => parent.id)]);
  return Array.from(ids).flatMap(id => {
    if (excluded.has(id)) return [];
    const parent = index.people.get(id) ?? person.parents?.find(candidate => candidate.id === id);
    return parent ? [parent] : [];
  });
}
