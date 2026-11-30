import type { TreeNode } from '@/types';

/** Read-only projection over existing parent-child and spouse relationships. */
export interface FamilyIndex {
  people: Map<string, TreeNode>;
  childIdsByParent: Map<string, Set<string>>;
}

export interface MarriageFamilyUnit {
  id: string;
  spouse: TreeNode;
  /** Both this ancestor and this spouse are recorded as parents. */
  children: TreeNode[];
  /** Only this spouse is recorded as a parent within this household. */
  spouseOnlyChildren: TreeNode[];
}

export interface FamilyBranchGroups {
  anchor: TreeNode;
  units: MarriageFamilyUnit[];
  /** This ancestor is recorded as a parent but no displayed spouse is. */
  otherChildren: TreeNode[];
  totalChildren: number;
  /** Child on the path from the selected tree origin toward this ancestor. */
  selectedLineChildId: string | null;
}

function nodeCompleteness(person: TreeNode): number {
  return (person.children?.length ?? 0) * 4 +
    (person.collateralChildren?.length ?? 0) * 4 +
    (person.parents?.length ?? 0) * 2 +
    (person.spouses?.length ?? (person.spouse ? 1 : 0));
}

/** Index visible tree nodes without duplicating people represented as spouses. */
export function indexFamilyTree(root: TreeNode): FamilyIndex {
  const people = new Map<string, TreeNode>();
  const childIdsByParent = new Map<string, Set<string>>();
  const seen = new Set<TreeNode>();

  const walk = (person: TreeNode): void => {
    if (seen.has(person)) return;
    seen.add(person);
    const previous = people.get(person.id);
    if (!previous || nodeCompleteness(person) > nodeCompleteness(previous)) {
      people.set(person.id, person);
    }
    for (const parentId of person.parentIds ?? []) {
      const children = childIdsByParent.get(parentId) ?? new Set<string>();
      children.add(person.id);
      childIdsByParent.set(parentId, children);
    }
    for (const relative of [
      ...(person.children ?? []),
      ...(person.collateralChildren ?? []),
      ...(person.parents ?? []),
      ...(person.spouses ?? (person.spouse ? [person.spouse] : [])),
    ]) walk(relative);
  };
  walk(root);
  for (const branch of root.disconnectedBranches ?? []) walk(branch);
  return { people, childIdsByParent };
}

function byBirthThenName(a: TreeNode, b: TreeNode): number {
  const aTime = a.birthDate ? Date.parse(a.birthDate) : Number.POSITIVE_INFINITY;
  const bTime = b.birthDate ? Date.parse(b.birthDate) : Number.POSITIVE_INFINITY;
  if (aTime !== bTime) return aTime - bTime;
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/** Find the child that leads from an ancestor toward the currently selected root. */
function selectedLineChild(
  index: FamilyIndex,
  ancestorId: string,
  rootId: string
): string | null {
  const queue = [rootId];
  const visited = new Set<string>();
  for (let i = 0; i < queue.length; i++) {
    const childId = queue[i];
    if (visited.has(childId)) continue;
    visited.add(childId);
    const child = index.people.get(childId);
    for (const parentId of child?.parentIds ?? []) {
      if (parentId === ancestorId) return childId;
      if (!visited.has(parentId)) queue.push(parentId);
    }
  }
  return null;
}

/** Group children by explicit parent pairs, not by surname or marriage alone. */
export function getFamilyBranchGroups(
  index: FamilyIndex,
  ancestorId: string,
  selectedRootId: string
): FamilyBranchGroups | null {
  const anchor = index.people.get(ancestorId);
  if (!anchor) return null;
  const spouses = anchor.spouses ?? (anchor.spouse ? [anchor.spouse] : []);
  const spouseIds = new Set(spouses.map(person => person.id));
  const householdIds = [ancestorId, ...spouseIds];
  const uniqueChildren = new Map<string, TreeNode>();
  for (const parentId of householdIds) {
    for (const childId of index.childIdsByParent.get(parentId) ?? []) {
      if (householdIds.includes(childId)) continue;
      const child = index.people.get(childId);
      if (child) uniqueChildren.set(childId, child);
    }
  }

  const assigned = new Set<string>();
  const units: MarriageFamilyUnit[] = spouses.map((spouse) => {
    const pairChildren: TreeNode[] = [];
    const spouseOnlyChildren: TreeNode[] = [];
    for (const child of uniqueChildren.values()) {
      if (assigned.has(child.id) || !child.parentIds?.includes(spouse.id)) continue;
      if (child.parentIds.includes(anchor.id)) pairChildren.push(child);
      else spouseOnlyChildren.push(child);
      assigned.add(child.id);
    }
    return {
      id: `marriage:${anchor.id}:${spouse.id}`,
      spouse,
      children: pairChildren.sort(byBirthThenName),
      spouseOnlyChildren: spouseOnlyChildren.sort(byBirthThenName),
    };
  });
  const otherChildren = Array.from(uniqueChildren.values())
    .filter(child => !assigned.has(child.id))
    .sort(byBirthThenName);

  return {
    anchor,
    units,
    otherChildren,
    totalChildren: uniqueChildren.size,
    selectedLineChildId: selectedLineChild(index, ancestorId, selectedRootId),
  };
}


/**
 * Find the shortest recorded descendant trail to a person, including children
 * linked to one spouse only. The navigation path is visual state, not parentage.
 * Unconnected people return null and can still be opened directly by search.
 */
export function findFamilyLinePath(
  index: FamilyIndex,
  rootId: string,
  targetId: string
): string[] | null {
  if (!index.people.has(rootId) || !index.people.has(targetId)) return null;
  const paths: string[][] = [[rootId]];
  const visited = new Set<string>();
  for (let cursor = 0; cursor < paths.length; cursor++) {
    const path = paths[cursor];
    const currentId = path[path.length - 1];
    if (currentId === targetId) return path;
    if (visited.has(currentId)) continue;
    visited.add(currentId);
    const family = getFamilyBranchGroups(index, currentId, rootId);
    if (!family) continue;
    const children = [
      ...family.units.flatMap(unit => [...unit.children, ...unit.spouseOnlyChildren]),
      ...family.otherChildren,
    ];
    for (const child of children) {
      if (!visited.has(child.id)) paths.push([...path, child.id]);
    }
  }
  return null;
}
