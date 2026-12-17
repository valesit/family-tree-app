import type { TreeNode } from '@/types';
import { getFamilyBranchGroups, type FamilyIndex } from './family-branches';

export function ordinal(position: number): string {
  const tail = position % 100;
  return position + (tail >= 11 && tail <= 13 ? 'th' : (({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[position % 10] ?? 'th'));
}

/** Derive labels from recorded relationships, not from names. */
export function householdBetween(index: FamilyIndex, parentId: string, childId: string) {
  const family = getFamilyBranchGroups(index, parentId, parentId);
  const position = family?.units.findIndex(unit =>
    [...unit.children, ...unit.spouseOnlyChildren].some(child => child.id === childId)) ?? -1;
  if (family && position >= 0) return { id: family.units[position].id, label: ordinal(position + 1) + ' household' };
  if (family?.otherChildren.some(child => child.id === childId)) return { id: 'other:' + parentId, label: 'Other children' };
  return null;
}

export function searchDetails(person: TreeNode, index: FamilyIndex) {
  return [
    person.attributes?.birthYear ?? person.birthDate?.slice(0, 4) ?? 'Birth year unknown',
    (person.parentIds ?? []).map(id => index.people.get(id)?.name).filter((name): name is string => Boolean(name)).sort().join(' / ') || 'Parentage not recorded',
    (person.spouses ?? (person.spouse ? [person.spouse] : [])).map(partner => partner.name).sort().join(' / '),
    person.attributes?.occupation,
  ].filter(Boolean).join(' · ');
}

export function ambiguousMatch(person: TreeNode, candidates: TreeNode[], index: FamilyIndex) {
  const normalize = (value: string) => value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim().toLocaleLowerCase();
  return candidates.some(other => other.id !== person.id &&
    normalize(other.name) === normalize(person.name) &&
    normalize(searchDetails(other, index)) === normalize(searchDetails(person, index)));
}
