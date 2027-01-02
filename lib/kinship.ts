import { siblingKind } from './tree-utils';
import type { TreeNode } from '@/types';
type Kind = 'parent' | 'child' | 'spouse' | 'former partner';
type Edge = { id: string; kind: Kind };
export type Connection = { label: string; path: string[]; steps: Kind[] };

function directLabel(person: TreeNode, distance: number, up: boolean) {
  const word = (male: string, female: string, neutral: string) =>
    person.gender === 'MALE' ? male : person.gender === 'FEMALE' ? female : neutral;
  const term = up ? word('father', 'mother', 'parent') : word('son', 'daughter', 'child');
  if (distance === 1) return term;
  return (distance > 5 ? distance - 2 + '× great-' : 'great-'.repeat(distance - 2)) + 'grand' + term;
}

// Household membership alone does not establish parentage.
export function familyConnections(people: Map<string, TreeNode>) {
  const edges = new Map<string, Edge[]>();
  const add = (a: string, id: string, kind: Kind) => {
    if (a === id || !people.has(a) || !people.has(id)) return;
    const list = edges.get(a) ?? [];
    if (!list.some((e) => e.id === id && e.kind === kind)) list.push({ id, kind });
    edges.set(a, list);
  };
  for (const p of people.values()) {
    for (const id of p.parentIds ?? []) {
      add(p.id, id, 'parent');
      add(id, p.id, 'child');
    }
    for (const partner of p.spouses ?? (p.spouse ? [p.spouse] : [])) {
      const kind = 'divorceDate' in partner && partner.divorceDate ? 'former partner' : 'spouse';
      add(p.id, partner.id, kind);
      add(partner.id, p.id, kind);
    }
  }
  const direct = (id: string, kind: Kind) =>
    (edges.get(id) ?? []).filter((e) => e.kind === kind).map((e) => e.id);
  const parents = (id: string) => direct(id, 'parent');
  const siblings = (id: string) => {
    const shared = new Set(parents(id).flatMap((p) => direct(p, 'child')));
    shared.delete(id);
    return [...shared].map((other) => ({ id: other, kind: siblingKind(parents(id), parents(other))! }));
  };
  function walk(start: string, ancestorsOnly: boolean) {
    const seen = new Map<string, { prev: string; depth: number; kind?: Kind }>([
      [start, { prev: '', depth: 0 }],
    ]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i];
      for (const edge of edges.get(id) ?? []) {
        if (seen.has(edge.id) || (ancestorsOnly && edge.kind !== 'parent')) continue;
        seen.set(edge.id, { prev: id, depth: seen.get(id)!.depth + 1, kind: edge.kind });
        queue.push(edge.id);
      }
    }
    return seen;
  }
  function trail(visited: ReturnType<typeof walk>, end: string) {
    const path: string[] = [];
    for (let id = end; id; id = visited.get(id)!.prev) path.push(id);
    return path.reverse();
  }
  // Describe the first person relative to the second. Prefer a common ancestor
  // over a shorter marital path and keep the individual steps for the UI.
  function compare(from: string, to: string): Connection | null {
    const subject = people.get(from);
    if (!subject || !people.has(to)) return null;
    if (from === to) return { label: 'same person', path: [from], steps: [] };
    const left = walk(from, true),
      right = walk(to, true);
    let common = '',
      distance = Infinity;
    for (const [id, item] of left) {
      const length = item.depth + (right.get(id)?.depth ?? Infinity);
      if (length < distance) {
        common = id;
        distance = length;
      }
    }
    if (common) {
      const a = trail(left, common),
        b = trail(right, common);
      const u = a.length - 1,
        d = b.length - 1;
      const path = [...a, ...b.slice(0, -1).reverse()];
      const steps: Kind[] = [...Array(u).fill('parent'), ...Array(d).fill('child')];
      let label = 'connected through ' + people.get(common)!.name;
      if (!u || !d) label = directLabel(subject, u + d, !u);
      else {
        const kind = siblingKind(parents(a[u - 1]), parents(b[d - 1]));
        if (u === 1 && d === 1)
          label = kind === 'shared parent' ? 'sibling through ' + people.get(common)!.name : kind!;
        else if (u === 2 && d === 2)
          label =
            kind === 'half-sibling'
              ? 'half first cousin'
              : kind === 'full sibling'
                ? 'first cousin'
                : 'cousin through ' + people.get(common)!.name;
        else if (Math.min(u, d) === 1 && Math.max(u, d) === 2) {
          const term =
            u === 1 ? ['uncle', 'aunt', 'parent’s sibling'] : ['nephew', 'niece', 'sibling’s child'];
          label =
            (kind === 'half-sibling' && subject.gender && subject.gender !== 'OTHER' ? 'half-' : '') +
            term[subject.gender === 'MALE' ? 0 : subject.gender === 'FEMALE' ? 1 : 2];
        }
      }
      return { label, path, steps };
    }
    const all = walk(from, false);
    if (!all.has(to)) return null;
    const path = trail(all, to);
    const steps = path.slice(1).map((id) => all.get(id)!.kind!);
    return {
      path,
      steps,
      label:
        steps.length === 1
          ? steps[0]
          : steps.includes('former partner')
            ? 'connected through a former partner'
            : steps.includes('spouse')
              ? 'connected by marriage'
              : 'connected through family',
    };
  }
  return { compare, direct, siblings };
}
