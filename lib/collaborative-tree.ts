import type { Relationship } from '@prisma/client';
import type { PersonWithRelations, SpouseNode, TreeNode } from '@/types';

/**
 * Build the visible genealogy tree from relationship records.
 *
 * The important distinction from a simple parent->children traversal is that a
 * married couple is treated as one visual household. Children linked to either
 * spouse are collected, de-duplicated, and rendered beneath the couple. This
 * prevents a contribution from appearing to replace existing children merely
 * because it was attached through the other parent.
 */
export function buildCollaborativeFamilyTree(
  rootPersonId: string,
  persons: PersonWithRelations[],
  relationships: Relationship[],
  direction: 'ancestors' | 'descendants' | 'both' = 'both',
  maxDepth = 10
): TreeNode | null {
  const personMap = new Map(persons.map((person) => [person.id, person]));
  const visited = new Set<string>();

  // Parentage is a separate explicit relationship. Never derive it from
  // SPOUSE, including when a household's children are shown together.
  const parentsByChild = new Map<string, Set<string>>();
  for (const relationship of relationships) {
    if (
      relationship.type !== 'PARENT_CHILD' ||
      !relationship.parentId ||
      !relationship.childId
    ) continue;
    const parents = parentsByChild.get(relationship.childId) ?? new Set<string>();
    parents.add(relationship.parentId);
    parentsByChild.set(relationship.childId, parents);
  }

  const spouseRelationsFor = (personId: string) =>
    relationships
      .filter(
        (relationship) =>
          relationship.type === 'SPOUSE' &&
          (relationship.spouse1Id === personId || relationship.spouse2Id === personId)
      )
      .sort((a, b) => {
        const aStart = a.startDate?.getTime() ?? 0;
        const bStart = b.startDate?.getTime() ?? 0;
        return aStart - bStart;
      });

  function toSpouseNode(
    person: PersonWithRelations,
    relationship: Relationship,
    marriageOrder: number
  ): SpouseNode {
    return {
      id: person.id,
      name: `${person.firstName} ${person.lastName}`,
      firstName: person.firstName,
      lastName: person.lastName,
      gender: person.gender || undefined,
      birthDate: person.birthDate?.toISOString(),
      deathDate: person.deathDate?.toISOString(),
      profileImage: person.profileImage?.url,
      isLiving: person.isLiving,
      isVerified: person.isVerified ?? true,
      parentIds: Array.from(parentsByChild.get(person.id) ?? []),
      marriageDate: relationship.startDate?.toISOString(),
      divorceDate: relationship.endDate?.toISOString(),
      marriageOrder,
      marriageNotes: relationship.notes || undefined,
      attributes: {
        birthYear: person.birthDate
          ? new Date(person.birthDate).getFullYear().toString()
          : undefined,
        deathYear: person.deathDate
          ? new Date(person.deathDate).getFullYear().toString()
          : undefined,
        occupation: person.occupation || undefined,
        maidenName: person.maidenName || undefined,
      },
    };
  }

  function buildNode(personId: string, depth = 0): TreeNode | null {
    if (depth > maxDepth || visited.has(personId)) return null;

    const person = personMap.get(personId);
    if (!person) return null;

    visited.add(personId);

    const node: TreeNode = {
      id: person.id,
      name: `${person.firstName} ${person.lastName}`,
      firstName: person.firstName,
      lastName: person.lastName,
      gender: person.gender || undefined,
      birthDate: person.birthDate?.toISOString(),
      deathDate: person.deathDate?.toISOString(),
      profileImage: person.profileImage?.url,
      isLiving: person.isLiving,
      isVerified: person.isVerified ?? true,
      parentIds: Array.from(parentsByChild.get(person.id) ?? []),
      attributes: {
        birthYear: person.birthDate
          ? new Date(person.birthDate).getFullYear().toString()
          : undefined,
        deathYear: person.deathDate
          ? new Date(person.deathDate).getFullYear().toString()
          : undefined,
        occupation: person.occupation || undefined,
        maidenName: person.maidenName || undefined,
      },
    };

    const spouseRelations = spouseRelationsFor(personId);
    const spouses: SpouseNode[] = [];
    const spouseIds = new Set<string>();

    spouseRelations.forEach((relationship, index) => {
      const spouseId =
        relationship.spouse1Id === personId
          ? relationship.spouse2Id
          : relationship.spouse1Id;
      if (!spouseId) return;

      const spouse = personMap.get(spouseId);
      if (!spouse) return;

      spouseIds.add(spouseId);
      spouses.push(toSpouseNode(spouse, relationship, index + 1));
    });

    if (spouses.length > 0) {
      node.spouse = spouses[0];
      node.spouses = spouses;
    }

    if (direction === 'descendants' || direction === 'both') {
      // Treat the couple as one household for descendant rendering. A child may
      // have been contributed through either parent, or correctly linked to
      // both. Either way it appears exactly once beneath the couple.
      const householdParentIds = new Set([personId, ...spouseIds]);
      const childIds = new Set<string>();

      for (const relationship of relationships) {
        if (
          relationship.type === 'PARENT_CHILD' &&
          relationship.parentId &&
          householdParentIds.has(relationship.parentId) &&
          relationship.childId &&
          !spouseIds.has(relationship.childId)
        ) {
          childIds.add(relationship.childId);
        }
      }

      const sortedChildIds = Array.from(childIds).sort((a, b) => {
        const aDate = personMap.get(a)?.birthDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const bDate = personMap.get(b)?.birthDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return aDate - bDate;
      });

      const children = sortedChildIds
        .map((childId) => buildNode(childId, depth + 1))
        .filter((child): child is TreeNode => child !== null);

      if (children.length > 0) node.children = children;
    }

    return node;
  }

  const tree = buildNode(rootPersonId);
  if (!tree || direction === 'descendants') return tree;

  // The canonical family root remains stable when new grandparents are added.
  // Descendant-only traversal cannot show parents above that root or above a
  // spouse who married into the family. Preserve the descendant hierarchy and
  // attach all as-yet-unrepresented ancestral branches to their actual children.
  const displayedIds = new Set<string>();
  function collectDisplayed(node: TreeNode): void {
    displayedIds.add(node.id);
    for (const spouse of node.spouses ?? (node.spouse ? [node.spouse] : [])) {
      displayedIds.add(spouse.id);
    }
    node.children?.forEach(collectDisplayed);
  }
  collectDisplayed(tree);

  // Ancestors are rendered above the selected root, but their other children
  // were previously never traversed. Keep those connected branches visible
  // without duplicating the root or any direct ancestors.
  const mainLineageIds = new Set(displayedIds);
  const lineageQueue = Array.from(displayedIds);
  for (let cursor = 0; cursor < lineageQueue.length; cursor++) {
    for (const parentId of parentsByChild.get(lineageQueue[cursor]) ?? []) {
      if (mainLineageIds.has(parentId)) continue;
      mainLineageIds.add(parentId);
      lineageQueue.push(parentId);
    }
  }

  function otherChildrenOfAncestor(
    parent: TreeNode,
    directChildId: string,
    ancestorDepth: number,
    ancestryPath: Set<string>
  ): TreeNode[] {
    if (direction !== 'both') return [];

    // A spouse's children may be related through that spouse alone. Including
    // them here does NOT assign the ancestor as an additional parent.
    const householdIds = new Set([
      parent.id,
      ...(parent.spouses ?? (parent.spouse ? [parent.spouse] : [])).map((spouse) => spouse.id),
    ]);
    const childIds = new Set<string>();
    for (const relationship of relationships) {
      if (
        relationship.type !== 'PARENT_CHILD' ||
        !relationship.parentId ||
        !householdIds.has(relationship.parentId) ||
        !relationship.childId
      ) continue;
      const childId = relationship.childId;
      if (
        childId !== directChildId &&
        !mainLineageIds.has(childId) &&
        !ancestryPath.has(childId) &&
        !visited.has(childId) &&
        !householdIds.has(childId) &&
        personMap.has(childId)
      ) childIds.add(childId);
    }

    return Array.from(childIds)
      .sort((firstId, secondId) => {
        const first = personMap.get(firstId);
        const second = personMap.get(secondId);
        const yearDifference =
          (first?.birthDate?.getTime() ?? Number.MAX_SAFE_INTEGER) -
          (second?.birthDate?.getTime() ?? Number.MAX_SAFE_INTEGER);
        if (yearDifference !== 0) return yearDifference;
        return firstId.localeCompare(secondId);
      })
      .map((childId) => buildNode(childId, ancestorDepth + 1))
      .filter((child): child is TreeNode => child !== null);
  }

  function ancestorNode(person: PersonWithRelations): TreeNode {
    // Ancestors must carry their real spouse relationships too. The ordinary
    // descendant builder already does this; omitting them here left a spouse
    // visible in the directory but absent beside an ancestor on the canvas.
    const spouseNodes = spouseRelationsFor(person.id)
      .map((relationship, index) => {
        const spouseId = relationship.spouse1Id === person.id
          ? relationship.spouse2Id
          : relationship.spouse1Id;
        const spousePerson = spouseId ? personMap.get(spouseId) : undefined;
        return spousePerson ? toSpouseNode(spousePerson, relationship, index + 1) : null;
      })
      .filter((spouse): spouse is SpouseNode => spouse !== null);

    return {
      id: person.id,
      name: `${person.firstName} ${person.lastName}`,
      firstName: person.firstName,
      lastName: person.lastName,
      gender: person.gender || undefined,
      birthDate: person.birthDate?.toISOString(),
      deathDate: person.deathDate?.toISOString(),
      profileImage: person.profileImage?.url,
      isLiving: person.isLiving,
      isVerified: person.isVerified ?? true,
      parentIds: Array.from(parentsByChild.get(person.id) ?? []),
      ...(spouseNodes.length > 0 ? {
        spouse: spouseNodes[0],
        spouses: spouseNodes,
      } : {}),
      attributes: {
        birthYear: person.birthDate
          ? String(person.birthDate.getFullYear()) : undefined,
        deathYear: person.deathDate
          ? String(person.deathDate.getFullYear()) : undefined,
        occupation: person.occupation || undefined,
        maidenName: person.maidenName || undefined,
      },
    };
  }

  function missingAncestors(
    childId: string,
    ancestorDepth: number,
    path: Set<string>
  ): TreeNode[] {
    if (ancestorDepth >= maxDepth) return [];

    return Array.from(parentsByChild.get(childId) ?? [])
      .filter((parentId) => !displayedIds.has(parentId) && !path.has(parentId))
      .map((parentId) => {
        const person = personMap.get(parentId);
        if (!person) return null;

        const parent = ancestorNode(person);
        const nextPath = new Set(path);
        nextPath.add(parentId);
        const grandparents = missingAncestors(parentId, ancestorDepth + 1, nextPath);
        if (grandparents.length > 0) parent.parents = grandparents;

        // A spouse attached to an ancestor can also have their own recorded
        // ancestral branch. Preserve it for the optional spouse ancestry
        // explorer, without assuming the spouse is this child's parent.
        for (const spouse of parent.spouses ?? []) {
          if (nextPath.has(spouse.id) || displayedIds.has(spouse.id)) continue;
          const spousePath = new Set(nextPath);
          spousePath.add(spouse.id);
          const spouseParents = missingAncestors(spouse.id, ancestorDepth + 1, spousePath);
          if (spouseParents.length > 0) spouse.parents = spouseParents;
        }

        const directChild = personMap.get(childId);
        if (directChild) {
          parent.lineageChild = {
            id: childId,
            name: `${directChild.firstName} ${directChild.lastName}`,
            parentIds: Array.from(parentsByChild.get(childId) ?? []),
          };
        }

        const otherChildren = otherChildrenOfAncestor(parent, childId, ancestorDepth + 1, nextPath);
        if (otherChildren.length > 0) parent.collateralChildren = otherChildren;
        return parent;
      })
      .filter((parent): parent is TreeNode => parent !== null);
  }

  function attachAncestors(node: TreeNode): void {
    const parents = missingAncestors(node.id, 0, new Set([node.id]));
    if (parents.length > 0) node.parents = parents;

    // Spouse ancestry is independent: Richard's new grandparents must not
    // hide Mercy's parents (and vice versa).
    for (const spouse of node.spouses ?? (node.spouse ? [node.spouse] : [])) {
      const spouseParents = missingAncestors(spouse.id, 0, new Set([spouse.id]));
      if (spouseParents.length > 0) spouse.parents = spouseParents;
    }
    node.children?.forEach(attachAncestors);
  }
  attachAncestors(tree);

  return tree;
}


/** Historical links establish family scope only; never render archived people or
 * turn a disconnected branch into a child of the founder. */
export function buildFamilyTreeWithDisconnectedBranches(
  rootId: string,
  persons: PersonWithRelations[],
  activeRelationships: Relationship[],
  historicalRelationships: Relationship[],
  explicitMemberIds: readonly string[] = [],
  direction: 'ancestors' | 'descendants' | 'both' = 'both',
  maxDepth = 10
): TreeNode | null {
  const tree = buildCollaborativeFamilyTree(rootId, persons, activeRelationships, direction, maxDepth);
  if (!tree || direction !== 'both') return tree;
  const activeIds = new Set(persons.map(p => p.id));
  function adjacency(relationships: Relationship[]) {
    const map = new Map<string, Set<string>>();
    for (const r of relationships) {
      const a = r.type === 'PARENT_CHILD' ? r.parentId : r.type === 'SPOUSE' ? r.spouse1Id : null;
      const b = r.type === 'PARENT_CHILD' ? r.childId : r.type === 'SPOUSE' ? r.spouse2Id : null;
      if (!a || !b) continue;
      if (!map.has(a)) map.set(a, new Set());
      if (!map.has(b)) map.set(b, new Set());
      map.get(a)!.add(b); map.get(b)!.add(a);
    }
    return map;
  }
  function reachable(seeds: readonly string[], map: Map<string, Set<string>>) {
    const visited = new Set<string>();
    const queue = [...seeds];
    while (queue.length) {
      const id = queue.pop()!;
      if (visited.has(id)) continue;
      visited.add(id);
      for (const other of map.get(id) ?? []) if (!visited.has(other)) queue.push(other);
    }
    return visited;
  }
  const scope = reachable([rootId, ...explicitMemberIds], adjacency(historicalRelationships));
  const activeGraph = adjacency(activeRelationships);
  const connectedToRoot = reachable([rootId], activeGraph);
  const remaining = new Set([...scope].filter(id => activeIds.has(id) && !connectedToRoot.has(id)));
  const branches: TreeNode[] = [];
  function markDisplayed(n: TreeNode) {
    remaining.delete(n.id);
    for (const s of n.spouses ?? (n.spouse ? [n.spouse] : [])) markDisplayed(s);
    for (const p of n.parents ?? []) markDisplayed(p);
    for (const c of n.children ?? []) markDisplayed(c);
    for (const c of n.collateralChildren ?? []) markDisplayed(c);
  }
  while (remaining.size) {
    const candidates = [...remaining].sort();
    // Prefer the highest surviving ancestor rather than an arbitrary descendant.
    const root = candidates.find(id => !activeRelationships.some(r => r.type === 'PARENT_CHILD' && r.childId === id && r.parentId && remaining.has(r.parentId))) ?? candidates[0];
    const branchPeople = persons.filter(p => remaining.has(p.id));
    const branch = buildCollaborativeFamilyTree(root, branchPeople, activeRelationships, 'both', maxDepth);
    if (!branch) { remaining.delete(root); continue; }
    branches.push(branch);
    markDisplayed(branch);
  }
  if (branches.length) tree.disconnectedBranches = branches;
  return tree;
}
