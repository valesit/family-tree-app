'use client';

import { useState } from 'react';
import { Avatar } from '@/components/ui';
import type { TreeNode } from '@/types';
import { findFamilyLinePath, getFamilyBranchGroups, type FamilyIndex } from './family-branches';
import type { TreeNavigation } from './TreeNavigationProvider';
import { InlineTreeAncestry } from './InlineTreeAncestry';
import { useTreeViewOptional } from './TreeViewContext';

type Actions = {
  onProfile: (person: TreeNode) => void;
  onAddChild?: (id: string) => void;
  onAddSpouse?: (id: string) => void;
  onAddParent?: (id: string) => void;
};

const actionClass = 'min-h-11 rounded-lg px-3 py-2 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline-2 focus-visible:outline-[#14635b]';
const lineClass = 'mx-auto h-5 w-px bg-[#8eafa4]';

function Person({ person, index, navigation, represented, actions }: {
  person: TreeNode; index: FamilyIndex; navigation: TreeNavigation; represented: string[]; actions: Actions;
}) {
  const gesture = useTreeViewOptional();
  const [menu, setMenu] = useState(false);
  const run = (fn: () => void) => { if (!gesture?.consumeIfSuppressClick()) fn(); };
  const parents = (person.parentIds ?? []).filter(id => index.people.has(id));
  const focused = navigation.state.path.at(-1) === person.id;
  return <div className="flex min-w-[185px] flex-col items-center">
    <InlineTreeAncestry person={person} index={index} represented={represented} navigation={navigation} onProfile={actions.onProfile} />
    <div data-lineage-person={person.id} className={`relative flex w-[185px] items-center rounded-xl border bg-white shadow-sm transition-colors ${focused ? 'border-[#a76d6d] ring-1 ring-[#a76d6d]' : 'border-[#d5e3dc]'}`}>
      <button type="button" data-clickable="true" onClick={() => run(() => actions.onProfile(person))} className="flex min-h-[84px] min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left">
        <Avatar src={person.profileImage} name={person.name} size="md" />
        <span className="min-w-0 break-words font-serif text-[15px] font-semibold text-[#651a1a]">{person.name}
          <span className="block font-sans text-xs font-normal text-[#52615c]">{person.attributes?.birthYear ?? (person.birthDate?.slice(0,4) || 'View profile')}</span>
          {person.isVerified === false && <span className="block font-sans text-[10px] font-normal text-amber-700">Unverified</span>}
        </span>
      </button>
      <button type="button" data-clickable="true" aria-label={`Actions for ${person.name}`} aria-expanded={menu} onClick={() => run(() => setMenu(value => !value))} className="absolute right-1 top-1 min-h-8 min-w-8 rounded text-lg text-[#52615c] hover:bg-[#e7f3ef]">⋯</button>
      {menu && <div className="absolute right-0 top-8 z-50 flex w-44 flex-col rounded-lg border border-[#d6e5de] bg-white shadow-xl">
        <button className={actionClass} onClick={() => run(() => { setMenu(false); navigation.enterPerspective([person.id]); })}>Start tree here</button>
        {parents.length > 0 && <button className={actionClass} onClick={() => run(() => { setMenu(false); navigation.enterPerspective([parents[0], person.id]); })}>Explore birth family</button>}
        {actions.onAddChild && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onAddChild?.(person.id); })}>Add or link child</button>}
        {actions.onAddSpouse && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onAddSpouse?.(person.id); })}>Add spouse</button>}
        {actions.onAddParent && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onAddParent?.(person.id); })}>Add or link parent</button>}
      </div>}
    </div>
  </div>;
}

function Branch({ person, index, navigation, actions, trail, represented }: {
  person: TreeNode; index: FamilyIndex; navigation: TreeNavigation; actions: Actions; trail: string[]; represented: string[];
}) {
  const gesture = useTreeViewOptional();
  const family = getFamilyBranchGroups(index, person.id, navigation.state.path[0]);
  const nextId = navigation.state.path[trail.length];
  if (!family) return null;
  const units = family.units.map((unit, i) => ({
    id: unit.id, title: `Household ${i+1} · ${unit.spouse.name}`, spouse: unit.spouse,
    children: unit.children, spouseOnly: unit.spouseOnlyChildren,
  }));
  const groups: { id: string; title: string; spouse?: TreeNode; children: TreeNode[]; spouseOnly: TreeNode[] }[] = [
    ...units,
    ...(family.otherChildren.length ? [{ id: `other:${person.id}`, title: 'Other recorded children', children: family.otherChildren, spouseOnly: [] }] : []),
  ];
  const containing = groups.find(group => [...group.children, ...group.spouseOnly].some(child => child.id === nextId));
  const stored = navigation.state.households[person.id];
  const activeId = containing?.id ?? (stored === undefined && groups.length === 1 ? groups[0].id : stored);
  const active = groups.find(group => group.id === activeId);
  const run = (fn: () => void) => { if (!gesture?.consumeIfSuppressClick()) fn(); };
  const childCard = (child: TreeNode, parents: string[]) => {
    const next = nextId === child.id && !trail.includes(child.id);
    const hasChildren = (getFamilyBranchGroups(index, child.id, navigation.state.path[0])?.totalChildren ?? 0) > 0;
    if (next) return <Branch key={child.id} person={child} index={index} navigation={navigation} actions={actions} trail={[...trail, child.id]} represented={parents} />;
    return <div key={child.id} className="flex flex-col items-center">
      <Person person={child} index={index} navigation={navigation} actions={actions} represented={parents} />
      {hasChildren && !trail.includes(child.id) && <button type="button" className={actionClass} onClick={() => run(() => navigation.setPath([...trail, child.id]))}>Explore children ↓</button>}
    </div>;
  };
  const renderChildren = (children: TreeNode[], parents: string[]) => {
    const valid = children.filter(child => !trail.includes(child.id));
    const selected = valid.find(child => child.id === nextId);
    if (selected) return <div className="flex flex-col items-center gap-3">
      {valid.length > 1 && <div className="flex max-w-[720px] flex-wrap justify-center gap-1 rounded-lg border border-dashed border-[#d6e5de] p-2">
        <span className="basis-full text-center text-xs text-[#52615c]">Other children in this household</span>
        {valid.filter(child => child.id !== selected.id).map(child => <button key={child.id} type="button" className={actionClass} onClick={() => run(() => navigation.setPath([...trail, child.id]))}>{child.name}</button>)}
      </div>}
      {childCard(selected, parents)}
    </div>;
    return <div className="grid grid-cols-2 items-start justify-items-center gap-4 xl:grid-cols-3">{valid.map(child => childCard(child, parents))}</div>;
  };
  return <section className="flex flex-col items-center gap-1" aria-label={`Family branch of ${person.name}`}>
    <Person person={person} index={index} navigation={navigation} actions={actions} represented={represented} />
    {trail.length > 1 && <button type="button" className={actionClass} onClick={() => run(() => navigation.setPath(trail.slice(0,-1)))}>↑ Back to previous generation</button>}
    {groups.length > 0 && <>
      <div className={lineClass} aria-hidden="true" />
      <div className="flex max-w-[820px] flex-wrap justify-center gap-2" aria-label="Recorded households">
        {groups.map(group => <button key={group.id} type="button" aria-expanded={active?.id === group.id} onClick={() => run(() => navigation.setHousehold(person.id, active?.id === group.id ? null : group.id, trail))} className={`min-h-14 max-w-[240px] rounded-xl border px-4 py-2 text-left transition-colors ${active?.id === group.id ? 'border-[#a76d6d] bg-[#fffaf9]' : 'border-[#d6e5de] bg-white'}`}>
          <span className="block text-sm font-semibold text-[#651a1a]">{group.title}</span>
          <span className="text-xs text-[#52615c]">{group.children.length + group.spouseOnly.length} recorded children {active?.id === group.id ? '−' : '+'}</span>
        </button>)}
      </div>
      {active && <div key={active.id} data-focused-household={person.id} className="flex flex-col items-center motion-safe:animate-[tree-branch-reveal_350ms_ease-out]">
        <div className={lineClass} aria-hidden="true" />
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#c7dcd1] bg-[#f8fcfa] p-4">
          <h3 className="text-sm font-semibold text-[#651a1a]">{active.title}</h3>
          {active.spouse && <div className="flex flex-col items-center">
            <p className="text-xs text-[#52615c]">Recorded partner of {person.name}{'divorceDate' in active.spouse && active.spouse.divorceDate ? ' · Former partner' : ''}</p>
            <Person person={active.spouse} index={index} navigation={navigation} actions={actions} represented={[]} />
          </div>}
          {!!active.children.length && <div className="flex flex-col items-center">
            <div className={lineClass} aria-hidden="true" />
            <p className="mb-3 rounded-full bg-white px-3 py-1 text-xs text-[#52615c]">{active.spouse ? 'Children recorded for both parents' : 'Other children recorded for ' + person.name}</p>
            {renderChildren(active.children, active.spouse ? [person.id, active.spouse.id] : [person.id])}
          </div>}
          {!!active.spouseOnly.length && <div className="flex flex-col items-center border-t border-dashed border-[#c7dcd1] pt-3">
            <p className="mb-3 text-xs text-[#52615c]">Children linked to {active.spouse?.name} only</p>
            {renderChildren(active.spouseOnly, active.spouse ? [active.spouse.id] : [])}
          </div>}
          {!active.children.length && !active.spouseOnly.length && <p className="text-xs text-[#52615c]">No recorded children in this household.</p>}
        </div>
      </div>}
    </>}
  </section>;
}

function focusPerson(index: FamilyIndex, rootId: string, id: string, navigation: TreeNavigation) {
  const path = findFamilyLinePath(index, rootId, id);
  if (path) navigation.setPath(path);
  else navigation.enterPerspective([id]);
}

export function ClassicNavigationBar({ tree, index, navigation }: { tree: TreeNode; index: FamilyIndex; navigation: TreeNavigation }) {
  const [query, setQuery] = useState('');
  const root = index.people.get(navigation.state.path[0]) ?? tree;
  const needle = query.trim().toLocaleLowerCase();
  const results = needle ? Array.from(index.people.values()).filter(person => person.name.toLocaleLowerCase().includes(needle) || person.attributes?.maidenName?.toLocaleLowerCase().includes(needle)).sort((a,b) => a.name.localeCompare(b.name)).slice(0,12) : [];
  const select = (id: string) => { focusPerson(index, root.id, id, navigation); setQuery(''); };
  const details = (person: TreeNode) => [person.attributes?.birthYear ?? person.birthDate?.slice(0,4) ?? 'Birth year unknown', (person.parentIds ?? []).map(id => index.people.get(id)?.name).filter(Boolean).join(' / ') || 'Parentage not recorded', (person.spouses ?? (person.spouse ? [person.spouse] : [])).map(partner => partner.name).join(' / ')].filter(Boolean).join(' · ');
  return <div className="relative z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-[#d6e5de] bg-white px-3 py-2" data-tree-controls>
    <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" aria-label="Current family lineage">
      {navigation.state.history.length > 0 && <button type="button" className={actionClass + ' shrink-0'} onClick={navigation.back}>← Previous family view</button>}
      {navigation.state.path.map((id, i) => <button key={id + ':' + i} type="button" aria-current={i === navigation.state.path.length - 1 ? 'location' : undefined} className={actionClass + ' shrink-0'} onClick={() => navigation.setPath(navigation.state.path.slice(0,i+1))}>{i > 0 ? '› ' : ''}{index.people.get(id)?.name ?? 'Unavailable'}</button>)}
      {root.id !== tree.id && <button type="button" className={actionClass + ' shrink-0'} onClick={navigation.reset}>Family root</button>}
    </nav>
    <div className="relative w-full sm:w-[min(100%,300px)]">
      <input aria-label="Search family members in Classic Tree" type="search" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setQuery(''); if (event.key === 'Enter' && results.length === 1) select(results[0].id); }} className="min-h-11 w-full rounded-lg border border-[#c7dcd1] px-3 text-sm" placeholder="Search family members..." />
      {needle && <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-xl border border-[#c7dcd1] bg-white p-1 shadow-lg">{results.length ? results.map(person => <button key={person.id} type="button" className={actionClass + ' block w-full text-left'} onClick={() => select(person.id)}><span className="block font-semibold text-[#651a1a]">{person.name}</span><span className="block font-normal">{details(person)}</span>{results.some(other => other.id !== person.id && other.name === person.name && details(other) === details(person)) && <span className="block font-normal text-amber-700">Similar identifying details — review may be needed</span>}</button>) : <p className="p-3 text-sm">No matching loaded family members.</p>}</div>}
    </div>
  </div>;
}

export function ClassicBranchRenderer({ tree, index, navigation, ...actions }: { tree: TreeNode; index: FamilyIndex; navigation: TreeNavigation } & Actions) {
  const root = index.people.get(navigation.state.path[0]) ?? tree;
  const gesture = useTreeViewOptional();
  const select = (id: string) => { if (!gesture?.consumeIfSuppressClick()) focusPerson(index, root.id, id, navigation); };
  return <div className="flex min-w-[420px] flex-col items-center gap-4 p-5">
    <style>{`@keyframes tree-branch-reveal { from { opacity: 0; transform: translateY(-10px) } to { opacity: 1; transform: translateY(0) } } @keyframes tree-ancestry-reveal { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: translateY(0) } }`}</style>
    <Branch person={root} index={index} navigation={navigation} actions={actions} trail={[root.id]} represented={[]} />
    {!!tree.disconnectedBranches?.length && <div className="rounded-xl border border-dashed border-amber-300 bg-white p-3 text-center text-xs text-[#52615c]">Disconnected branches (no relationship implied)<div className="flex flex-wrap justify-center">{tree.disconnectedBranches.map(person => <button key={person.id} type="button" className={actionClass} onClick={() => select(person.id)}>{person.name}</button>)}</div></div>}
  </div>;
}
