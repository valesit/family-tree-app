import { Person, Relationship } from '@prisma/client';
import { TreeNode, SpouseNode, PersonWithRelations } from '@/types';

/**
 * Collect all node IDs contained in a TreeNode (including spouses).
 * Useful for scoping stats to a single family tree instead of the whole database.
 */
export function collectTreeNodeIds(tree: TreeNode | null): Set<string> {
  const ids = new Set<string>();
  if (!tree) return ids;

  const addNode = (n: TreeNode | null | undefined) => {
    if (!n) return;
    ids.add(n.id);
    n.spouses?.forEach((s) => addNode(s));
    addNode(n.spouse);
    n.parents?.forEach((p) => addNode(p));
    n.children?.forEach((c) => addNode(c));
    n.collateralChildren?.forEach((c) => addNode(c));
    n.disconnectedBranches?.forEach((branch) => addNode(branch));
  };

  addNode(tree);
  return ids;
}

/**
 * Build a tree structure from a list of persons and relationships
 */
export function buildFamilyTree(
  rootPersonId: string,
  persons: PersonWithRelations[],
  relationships: Relationship[],
  direction: 'ancestors' | 'descendants' | 'both' = 'both',
  maxDepth: number = 10
): TreeNode | null {
  const personMap = new Map(persons.map(p => [p.id, p]));
  const visited = new Set<string>();

  function buildNode(personId: string, depth: number = 0): TreeNode | null {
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
      isVerified: (person as any).isVerified ?? true, // Default to true for backward compatibility
      attributes: {
        birthYear: person.birthDate ? new Date(person.birthDate).getFullYear().toString() : undefined,
        deathYear: person.deathDate ? new Date(person.deathDate).getFullYear().toString() : undefined,
        occupation: person.occupation || undefined,
        maidenName: person.maidenName || undefined,
      },
    };

    // 1) Build spouses FIRST so they're attached before we recurse into children (which would
    //    add the spouse to visited as a parent of a child and then we'd skip them as spouse).
    const spouseRelations = relationships
      .filter((r: Relationship) => r.type === 'SPOUSE' && (r.spouse1Id === personId || r.spouse2Id === personId))
      .sort((a: Relationship, b: Relationship) => {
        if (a.startDate && b.startDate) {
          return new Date(a.startDate).getTime() - new Date(b.startDate).getTime();
        }
        return 0;
      });

    const spouses: SpouseNode[] = [];
    const spouseIds = new Set<string>();

    for (let i = 0; i < spouseRelations.length; i++) {
      const spouseRelation = spouseRelations[i];
      const spouseId = spouseRelation.spouse1Id === personId
        ? spouseRelation.spouse2Id
        : spouseRelation.spouse1Id;
      if (!spouseId) continue;
      spouseIds.add(spouseId);
      const spousePerson = personMap.get(spouseId);
      if (spousePerson) {
        spouses.push({
          id: spousePerson.id,
          name: `${spousePerson.firstName} ${spousePerson.lastName}`,
          firstName: spousePerson.firstName,
          lastName: spousePerson.lastName,
          gender: spousePerson.gender || undefined,
          birthDate: spousePerson.birthDate?.toISOString(),
          deathDate: spousePerson.deathDate?.toISOString(),
          profileImage: spousePerson.profileImage?.url,
          isLiving: spousePerson.isLiving,
          isVerified: (spousePerson as any).isVerified ?? true,
          marriageDate: spouseRelation.startDate?.toISOString(),
          divorceDate: spouseRelation.endDate?.toISOString(),
          marriageOrder: i + 1,
          marriageNotes: spouseRelation.notes || undefined,
          attributes: {
            birthYear: spousePerson.birthDate ? new Date(spousePerson.birthDate).getFullYear().toString() : undefined,
            deathYear: spousePerson.deathDate ? new Date(spousePerson.deathDate).getFullYear().toString() : undefined,
            occupation: spousePerson.occupation || undefined,
            maidenName: spousePerson.maidenName || undefined,
          },
        });
      }
    }
    if (spouses.length > 0) {
      node.spouse = spouses[0];
      node.spouses = spouses;
    }

    // 2) Build children, excluding anyone who is already a spouse (show as couple, not parent–child).
    if (direction === 'descendants' || direction === 'both') {
      const childRelations = relationships.filter(
        (r: Relationship) =>
          r.type === 'PARENT_CHILD' &&
          r.parentId === personId &&
          r.childId &&
          !spouseIds.has(r.childId)
      );
      const children = childRelations
        .map((r: Relationship) => buildNode(r.childId!, depth + 1))
        .filter((c): c is TreeNode => c !== null);
      if (children.length > 0) {
        node.children = children;
      }
    }

    return node;
  }

  return buildNode(rootPersonId);
}

/**
 * Get all ancestors of a person
 */
export function getAncestors(
  personId: string,
  relationships: Relationship[],
  maxGenerations: number = 5
): string[] {
  const ancestors: string[] = [];
  const queue: { id: string; generation: number }[] = [{ id: personId, generation: 0 }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id) || current.generation > maxGenerations) continue;
    visited.add(current.id);

    const parentRelations = relationships.filter(
      r => r.type === 'PARENT_CHILD' && r.childId === current.id
    );

    for (const rel of parentRelations) {
      if (rel.parentId && !visited.has(rel.parentId)) {
        ancestors.push(rel.parentId);
        queue.push({ id: rel.parentId, generation: current.generation + 1 });
      }
    }
  }

  return ancestors;
}

/**
 * Get all descendants of a person
 */
export function getDescendants(
  personId: string,
  relationships: Relationship[],
  maxGenerations: number = 5
): string[] {
  const descendants: string[] = [];
  const queue: { id: string; generation: number }[] = [{ id: personId, generation: 0 }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id) || current.generation > maxGenerations) continue;
    visited.add(current.id);

    const childRelations = relationships.filter(
      r => r.type === 'PARENT_CHILD' && r.parentId === current.id
    );

    for (const rel of childRelations) {
      if (rel.childId && !visited.has(rel.childId)) {
        descendants.push(rel.childId);
        queue.push({ id: rel.childId, generation: current.generation + 1 });
      }
    }
  }

  return descendants;
}

/**
 * Get siblings of a person
 */
export function getSiblings(
  personId: string,
  relationships: Relationship[]
): string[] {
  // Find parents
  const parentRelations = relationships.filter(
    r => r.type === 'PARENT_CHILD' && r.childId === personId
  );

  const parentIds = parentRelations.map(r => r.parentId).filter(Boolean) as string[];

  // Find children of those parents (siblings)
  const siblingIds = new Set<string>();
  
  for (const parentId of parentIds) {
    const childRelations = relationships.filter(
      r => r.type === 'PARENT_CHILD' && r.parentId === parentId
    );
    
    for (const rel of childRelations) {
      if (rel.childId && rel.childId !== personId) {
        siblingIds.add(rel.childId);
      }
    }
  }

  return Array.from(siblingIds);
}

/**
 * Get the relationship path between two people
 */
export function findRelationshipPath(
  person1Id: string,
  person2Id: string,
  relationships: Relationship[],
  maxDepth: number = 10
): string[] | null {
  if (person1Id === person2Id) return [person1Id];

  const queue: { id: string; path: string[] }[] = [{ id: person1Id, path: [person1Id] }];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.path.length > maxDepth) continue;
    if (visited.has(current.id)) continue;
    visited.add(current.id);

    // Get all connected people
    const connections = getDirectConnections(current.id, relationships);

    for (const connectedId of connections) {
      if (connectedId === person2Id) {
        return [...current.path, connectedId];
      }
      if (!visited.has(connectedId)) {
        queue.push({ id: connectedId, path: [...current.path, connectedId] });
      }
    }
  }

  return null;
}

/**
 * Get directly connected people (parents, children, spouses)
 */
function getDirectConnections(personId: string, relationships: Relationship[]): string[] {
  const connections = new Set<string>();

  for (const rel of relationships) {
    if (rel.type === 'PARENT_CHILD') {
      if (rel.parentId === personId && rel.childId) {
        connections.add(rel.childId);
      }
      if (rel.childId === personId && rel.parentId) {
        connections.add(rel.parentId);
      }
    }
    if (rel.type === 'SPOUSE') {
      if (rel.spouse1Id === personId && rel.spouse2Id) {
        connections.add(rel.spouse2Id);
      }
      if (rel.spouse2Id === personId && rel.spouse1Id) {
        connections.add(rel.spouse1Id);
      }
    }
  }

  return Array.from(connections);
}

/**
 * Calculate statistics for the family tree
 */
export function calculateTreeStats(persons: Person[], relationships: Relationship[]) {
  const livingCount = persons.filter((p: Person) => p.isLiving).length;
  const deceasedCount = persons.filter((p: Person) => !p.isLiving).length;
  
  const maleCount = persons.filter((p: Person) => p.gender === 'MALE').length;
  const femaleCount = persons.filter((p: Person) => p.gender === 'FEMALE').length;
  
  const marriageCount = relationships.filter((r: Relationship) => r.type === 'SPOUSE').length;
  
  // Find oldest and youngest
  const withBirthDate = persons.filter((p: Person) => p.birthDate);
  const oldest = withBirthDate.reduce((oldest: Person, current: Person) => {
    if (!oldest.birthDate) return current;
    if (!current.birthDate) return oldest;
    return current.birthDate < oldest.birthDate ? current : oldest;
  }, withBirthDate[0]);
  
  const youngestLiving = withBirthDate
    .filter((p: Person) => p.isLiving)
    .reduce((youngest: Person | null, current: Person) => {
      if (!youngest?.birthDate) return current;
      if (!current.birthDate) return youngest;
      return current.birthDate > youngest.birthDate ? current : youngest;
    }, null as Person | null);

  return {
    totalMembers: persons.length,
    livingCount,
    deceasedCount,
    maleCount,
    femaleCount,
    marriageCount,
    oldestMember: oldest ? {
      name: `${oldest.firstName} ${oldest.lastName}`,
      birthYear: oldest.birthDate?.getFullYear(),
    } : null,
    youngestLiving: youngestLiving ? {
      name: `${youngestLiving.firstName} ${youngestLiving.lastName}`,
      birthYear: youngestLiving.birthDate?.getFullYear(),
    } : null,
  };
}

/**
 * Format a person's full name
 */
export function formatPersonName(person: Pick<Person, 'firstName' | 'lastName' | 'middleName' | 'maidenName' | 'nickname'>): string {
  let name = person.firstName;
  
  if (person.middleName) {
    name += ` ${person.middleName}`;
  }
  
  name += ` ${person.lastName}`;
  
  if (person.maidenName) {
    name += ` (née ${person.maidenName})`;
  }
  
  if (person.nickname) {
    name += ` "${person.nickname}"`;
  }
  
  return name;
}

/**
 * A flattened, view-friendly representation of one person in a built tree.
 * Used by the List and Directory views so they share the same relation strings.
 */
export type PersonFlat = {
  id: string;
  firstName: string;
  lastName: string;
  maidenName?: string;
  nickname?: string;
  gender?: 'MALE' | 'FEMALE' | 'OTHER';
  profileImage?: string;
  birthDate?: string;
  deathDate?: string;
  birthYear?: number;
  deathYear?: number;
  isLiving: boolean;
  /** Depth from root (root = 0); spouses inherit their partner's generation. */
  generation: number;
  parentNames: string[];
  spouseNames: string[];
  childCount: number;
  siblingCount: number;
  siblingGroups?: string[];
  household?: string;
};

export function siblingKind(a: string[], b: string[]) {
  const shared = a.filter(id => b.includes(id));
  if (!shared.length) return null;
  if (a.length !== 2 || b.length !== 2) return 'shared parent';
  return shared.length === 2 ? 'full sibling' : 'half-sibling';
}

/**
 * Walk a built TreeNode and produce a deduped, flat list of people enriched
 * with relation summaries. Used by alternate views (List, Directory).
 */
export function flattenTree(tree: TreeNode | null): PersonFlat[] {
  if (!tree) return [];

  // Index every person we see by id so spouse and parent lookups are O(1).
  type Indexed = {
    id: string;
    firstName: string;
    lastName: string;
    maidenName?: string;
    gender?: 'MALE' | 'FEMALE' | 'OTHER';
    profileImage?: string;
    birthDate?: string;
    deathDate?: string;
    isLiving: boolean;
    generation: number;
    parentIds: string[];
    spouseIds: string[];
    childIds: string[];
    /** parent id of this person's siblings — used to count siblings */
    siblingParentIds: string[];
  };

  const byId = new Map<string, Indexed>();

  const ensure = (
    n: TreeNode,
    generation: number,
    parentIds: string[],
    siblingParentIds: string[]
  ): Indexed => {
    const existing = byId.get(n.id);
    if (existing) return existing;
    const rec: Indexed = {
      id: n.id,
      firstName: n.firstName,
      lastName: n.lastName,
      maidenName: n.attributes?.maidenName,
      gender: n.gender,
      profileImage: n.profileImage,
      birthDate: n.birthDate,
      deathDate: n.deathDate,
      isLiving: n.isLiving,
      generation,
      parentIds: [...parentIds],
      spouseIds: [],
      childIds: [],
      siblingParentIds: [...siblingParentIds],
    };
    byId.set(n.id, rec);
    return rec;
  };

  // Include ancestor-only branches in List/Directory and their relationship
  // summaries, without trying to infer parents from the first spouse.
  const indexMissingParents = (
    child: TreeNode,
    generation: number,
    path: Set<string>
  ) => {
    const childRec = byId.get(child.id);
    if (!childRec) return;

    for (const parent of child.parents ?? []) {
      if (path.has(parent.id)) continue;
      const parentRec = ensure(parent, generation - 1, [], []);
      if (!childRec.parentIds.includes(parent.id)) childRec.parentIds.push(parent.id);
      if (!parentRec.childIds.includes(child.id)) parentRec.childIds.push(child.id);

      // Keep ancestor-only couples indexed just like descendant couples. A
      // spouse is a partner, not automatically a parent of the child above.
      const ancestorSpouses = [
        ...(parent.spouses ?? []),
        ...(parent.spouse && !(parent.spouses ?? []).some((s) => s.id === parent.spouse!.id)
          ? [parent.spouse]
          : []),
      ];
      for (const spouse of ancestorSpouses) {
        const spouseRec = ensure(spouse, generation - 1, [], []);
        if (!parentRec.spouseIds.includes(spouse.id)) parentRec.spouseIds.push(spouse.id);
        if (!spouseRec.spouseIds.includes(parent.id)) spouseRec.spouseIds.push(parent.id);
        indexMissingParents(spouse, generation - 1, new Set([...path, parent.id, spouse.id]));
      }

      indexMissingParents(parent, generation - 1, new Set([...path, parent.id]));

      // The selected origin may be a younger descendant. Index the other
      // children of ancestor households as actual family members, not orphans
      // or children of the origin person.
      for (const otherChild of parent.collateralChildren ?? []) {
        // Count a collateral child only for their explicitly recorded parent(s).
        // In particular, do not count a wife's child as Grandpa's child unless
        // Grandpa has his own PARENT_CHILD relationship with that person.
        for (const parentId of otherChild.parentIds ?? []) {
          const recordedParent = byId.get(parentId);
          if (recordedParent && !recordedParent.childIds.includes(otherChild.id)) {
            recordedParent.childIds.push(otherChild.id);
          }
        }
        walk(otherChild, generation, otherChild.parentIds ?? []);
      }
    }
  };

  const households = new Map<string, string>();
  const walk = (n: TreeNode, generation: number, parentIds: string[], household?: string) => {
    if (household) households.set(n.id, household);
    const me = ensure(n, generation, parentIds, parentIds);

    const allSpouses = [
      ...(n.spouses ?? []),
      ...(n.spouse && !(n.spouses ?? []).some((s) => s.id === n.spouse!.id)
        ? [n.spouse]
        : []),
    ];

    for (const s of allSpouses) {
      const spouseRec = ensure(s, generation, [], []);
      if (n.id === tree.id) households.set(s.id, 'Household ' + (allSpouses.indexOf(s) + 1));
      else if (household) households.set(s.id, household);
      if (!me.spouseIds.includes(s.id)) me.spouseIds.push(s.id);
      if (!spouseRec.spouseIds.includes(n.id)) spouseRec.spouseIds.push(n.id);
    }

    indexMissingParents(n, generation, new Set([n.id]));
    for (const spouse of allSpouses) {
      indexMissingParents(spouse, generation, new Set([spouse.id]));
    }

    const children = n.children ?? [];
    for (const c of children) {
      // Children may be rendered under a couple for layout, but their actual
      // parent(s) are exactly the recorded links. Never append a spouse as an
      // assumed co-parent. Legacy trees without parentIds retain only their
      // explicitly traversed parent, not that person's partner.
      const childParents = c.parentIds ?? [n.id];
      for (const parentId of childParents) {
        const parent = byId.get(parentId);
        if (parent && !parent.childIds.includes(c.id)) parent.childIds.push(c.id);
      }
      const partner = allSpouses.findIndex(spouse => childParents.includes(spouse.id));
      const branch = n.id === tree.id && partner >= 0 ? 'Household ' + (partner + 1) : household;
      walk(c, generation + 1, childParents, branch);
    }
  };

  walk(tree, 0, []);
  for (const branch of tree.disconnectedBranches ?? []) walk(branch, 0, []);

  // Derive sibling counts: for each person, find any sibling (another child of any same parent).
  const parentToChildren = new Map<string, Set<string>>();
  for (const rec of byId.values()) {
    for (const pid of rec.parentIds) {
      const set = parentToChildren.get(pid) ?? new Set<string>();
      set.add(rec.id);
      parentToChildren.set(pid, set);
    }
  }

  const out: PersonFlat[] = [];
  for (const rec of byId.values()) {
    const siblingSet = new Set<string>();
    for (const pid of rec.parentIds) {
      const sibs = parentToChildren.get(pid);
      if (!sibs) continue;
      for (const id of sibs) {
        if (id !== rec.id) siblingSet.add(id);
      }
    }
    const counts = { 'full sibling': 0, 'half-sibling': 0, 'shared parent': 0 };
    for (const sibling of siblingSet) {
      const kind = siblingKind(rec.parentIds, byId.get(sibling)?.parentIds ?? []);
      if (kind) counts[kind]++;
    }
    const siblingGroups = Object.entries(counts).filter(([,count]) => count).map(([kind,count]) =>
      kind === 'shared parent' ? count + ' with one recorded parent in common' : count + ' ' + kind + (count === 1 ? '' : 's'));
    const parentNames = rec.parentIds
      .map((id) => byId.get(id))
      .filter((p): p is Indexed => !!p)
      .map((p) => `${p.firstName} ${p.lastName}`);
    const spouseNames = rec.spouseIds
      .map((id) => byId.get(id))
      .filter((p): p is Indexed => !!p)
      .map((p) => `${p.firstName} ${p.lastName}`);
    out.push({
      id: rec.id,
      firstName: rec.firstName,
      lastName: rec.lastName,
      maidenName: rec.maidenName,
      gender: rec.gender,
      profileImage: rec.profileImage,
      birthDate: rec.birthDate,
      deathDate: rec.deathDate,
      birthYear: rec.birthDate ? new Date(rec.birthDate).getFullYear() : undefined,
      deathYear: rec.deathDate ? new Date(rec.deathDate).getFullYear() : undefined,
      isLiving: rec.isLiving,
      generation: rec.generation,
      parentNames,
      spouseNames,
      childCount: rec.childIds.length,
      siblingCount: siblingSet.size,
      siblingGroups,
      household: households.get(rec.id),
    });
  }

  // Stable order: by generation, then by last name, then first name.
  out.sort((a, b) => {
    if (a.generation !== b.generation) return a.generation - b.generation;
    const lastCmp = a.lastName.localeCompare(b.lastName);
    if (lastCmp !== 0) return lastCmp;
    return a.firstName.localeCompare(b.firstName);
  });

  return out;
}

/**
 * Build a short, human-friendly summary of a person's relations.
 * Examples: ["Daughter of Joseph & Mary Sithole", "Married to John Doe", "Mother of 3", "9 siblings"].
 */
export function buildRelationLines(p: PersonFlat): string[] {
  const lines: string[] = [];
  if (p.parentNames.length > 0) {
    const childWord =
      p.gender === 'FEMALE' ? 'Daughter' : p.gender === 'MALE' ? 'Son' : 'Child';
    lines.push(`${childWord} of ${p.parentNames.join(' & ')}`);
  }
  if (p.spouseNames.length === 1) {
    lines.push(`Married to ${p.spouseNames[0]}`);
  } else if (p.spouseNames.length > 1) {
    lines.push(`Spouses: ${p.spouseNames.join(', ')}`);
  }
  if (p.childCount > 0) {
    const parentWord =
      p.gender === 'FEMALE' ? 'Mother' : p.gender === 'MALE' ? 'Father' : 'Parent';
    lines.push(
      `${parentWord} of ${p.childCount} ${p.childCount === 1 ? 'child' : 'children'}`
    );
  }
  if (p.siblingGroups?.length) lines.push(p.siblingGroups.join(' · '));
  else if (p.siblingCount > 0) {
    lines.push(
      `${p.siblingCount} ${p.siblingCount === 1 ? 'sibling' : 'siblings'}`
    );
  }
  return lines;
}

/**
 * Calculate age from birth date
 */
export function calculateAge(birthDate: Date, deathDate?: Date | null): number {
  const endDate = deathDate || new Date();
  let age = endDate.getFullYear() - birthDate.getFullYear();
  const monthDiff = endDate.getMonth() - birthDate.getMonth();
  
  if (monthDiff < 0 || (monthDiff === 0 && endDate.getDate() < birthDate.getDate())) {
    age--;
  }
  
  return age;
}

