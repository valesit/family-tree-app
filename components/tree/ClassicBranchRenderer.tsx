'use client';

import { useEffect, useRef, useState } from 'react';
import { useTreeDiscovery } from './useTreeDiscovery';
import { TreeBreadcrumb } from './TreeBreadcrumb';
import { ambiguousMatch, searchDetails, ordinal } from './tree-navigation-utils';
import { undisplayedParents } from './ancestry-visibility';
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
  onLoad?: (id: string) => void;
  mobile?: boolean;
};

const actionClass = 'min-h-11 rounded-lg px-3 py-2 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline-2 focus-visible:outline-[#14635b]';
const lineClass = 'mx-auto h-5 w-px bg-[#8eafa4]';

function Person({ compact, onExplore, expanded, person, index, navigation, represented, actions }: {
  compact?: boolean;
  onExplore?: () => void;
  expanded?: boolean;
  person: TreeNode; index: FamilyIndex; navigation: TreeNavigation; represented: string[]; actions: Actions;
}) {
  const gesture = useTreeViewOptional();
  const [menu, setMenu] = useState(false);
  const run = (fn: () => void) => { if (!gesture?.consumeIfSuppressClick()) fn(); };
  const parents = undisplayedParents(index, person, represented);
  const focused = navigation.state.path.at(-1) === person.id;
  return <div className="flex min-w-[185px] flex-col items-center">
    <InlineTreeAncestry person={person} index={index} represented={represented} navigation={navigation} onProfile={actions.onProfile} onLoad={actions.onLoad} />
    <div data-lineage-person={person.id} className={`relative flex ${compact ? 'w-[min(340px,calc(100vw-72px))]' : 'w-[185px]'} items-center rounded-xl border bg-white shadow-sm transition-colors ${focused ? 'border-[#a76d6d] ring-1 ring-[#a76d6d]' : 'border-[#d5e3dc]'}`}>
      <button type="button" data-clickable="true" aria-expanded={onExplore ? !!expanded : undefined}
        aria-label={expanded ? 'Collapse descendants of ' + person.name : onExplore ? 'Explore descendants of ' + person.name : 'View profile of ' + person.name}
        onClick={() => run(onExplore ?? (() => actions.onProfile(person)))}
        className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl pl-2 pr-8 text-left hover:bg-[#f0f8f5] focus-visible:outline-[#14635b] ${compact ? 'min-h-16 py-1' : 'min-h-[84px] py-2'}`}>
        <Avatar src={person.profileImage} name={person.name} size="md" />
        <span className="min-w-0 break-words font-serif text-[15px] font-semibold text-[#651a1a]">{person.name}
          {(!compact || person.attributes?.birthYear || person.birthDate) && <span className="block font-sans text-xs font-normal text-[#52615c]">{person.attributes?.birthYear ?? person.birthDate?.slice(0,4) ?? 'Birth year unknown'}</span>}
          <span className="block font-sans text-xs font-normal text-[#14564f]">{expanded ? 'Collapse branch ↑' : onExplore ? 'Explore branch ↓' : 'View profile'}</span>
          {person.isVerified === false && <span className="block font-sans text-[10px] font-normal text-amber-700">Unverified</span>}
        </span>
      </button>
      <button type="button" data-clickable="true" aria-label={`Actions for ${person.name}`} aria-expanded={menu} onClick={() => run(() => setMenu(value => !value))} className="absolute right-1 top-1 min-h-8 min-w-8 rounded text-lg text-[#52615c] hover:bg-[#e7f3ef]">⋯</button>
      {menu && <div className="absolute right-0 top-8 z-50 flex w-44 flex-col rounded-lg border border-[#d6e5de] bg-white shadow-xl">
        {onExplore && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onProfile(person); })}>View profile</button>}
        <button className={actionClass} onClick={() => run(() => { setMenu(false); navigation.enterPerspective([person.id]); })}>Start tree here</button>
        {parents.length > 0 && <button className={actionClass} onClick={() => run(() => { setMenu(false); navigation.enterPerspective([parents[0].id, person.id]); })}>Explore birth family</button>}
        {actions.onAddChild && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onAddChild?.(person.id); })}>Add or link child</button>}
        {actions.onAddSpouse && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onAddSpouse?.(person.id); })}>Add spouse</button>}
        {actions.onAddParent && <button className={actionClass} onClick={() => run(() => { setMenu(false); actions.onAddParent?.(person.id); })}>Add or link parent</button>}
      </div>}
    </div>
  </div>;
}

function SiblingList({ siblings, mobile, onSelect }: {
  siblings: TreeNode[]; mobile?: boolean; onSelect: (id: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const gesture = useTreeViewOptional();
  const title = siblings.length === 1 ? 'Sibling' : 'Siblings';
  const names = <div className="flex flex-col">
    {siblings.slice(0, showAll ? undefined : 4).map(sibling =>
      <button type="button" key={sibling.id} className="min-h-9 break-words rounded-md px-2 py-1 text-left font-serif text-sm text-[#651a1a] hover:bg-white max-sm:min-h-11"
        onClick={() => { if (!gesture?.consumeIfSuppressClick()) onSelect(sibling.id); }}>
        {sibling.name}
      </button>)}
    {siblings.length > 4 && <button type="button" className={actionClass} aria-expanded={showAll}
      onClick={() => { if (!gesture?.consumeIfSuppressClick()) setShowAll(value => !value); }}>
      {showAll ? 'Show fewer' : '+' + (siblings.length - 4) + ' more'}
    </button>}
  </div>;
  if (mobile) return <details className="w-full rounded-lg bg-[#edf6f3] px-3 text-sm text-[#14564f]">
    <summary className="min-h-11 cursor-pointer py-3">{title} ({siblings.length})</summary>{names}
  </details>;
  return <aside aria-label={title} className="w-[185px] rounded-xl bg-[#edf6f3] p-2">
    <p className="px-2 pt-1 text-xs font-semibold text-[#14564f]">{title}</p>{names}
  </aside>;
}

// The path can include a spouse-only child. Keep each recorded parent set separate.
function householdGroups(index: FamilyIndex, person: TreeNode, origin: string) {
  const family = getFamilyBranchGroups(index, person.id, origin);
  if (!family) return [];
  const units = family.units.map((unit, i) => ({
    id: unit.id, title: family.units.length === 1 ? unit.spouse.name : `${ordinal(i+1)} household · ${unit.spouse.name}`, spouse: unit.spouse,
    children: unit.children, spouseOnly: unit.spouseOnlyChildren,
  }));
  const groups: { id: string; title: string; spouse?: TreeNode; children: TreeNode[]; spouseOnly: TreeNode[] }[] = [
    ...units,
    ...(family.otherChildren.length ? [{ id: `other:${person.id}`, title: 'Other recorded children', children: family.otherChildren, spouseOnly: [] }] : []),
  ];
  return groups;
}

type Household = ReturnType<typeof householdGroups>[number];

function Branch({ person, index, navigation, actions, trail, previous, groups, selected }: {
  person: TreeNode; index: FamilyIndex; navigation: TreeNavigation; actions: Actions; trail: string[];
  previous?: Household; groups: Household[]; selected?: Household;
}) {
  const gesture = useTreeViewOptional();
  const [shownCount, setShownCount] = useState(12);
  const parentId = trail.at(-2);
  const represented = (person.parentIds ?? []).filter(id => id === parentId || id === previous?.spouse?.id);
  const peers = previous?.children.some(child => child.id === person.id) ? previous.children : previous?.spouseOnly;
  const siblings = (peers ?? []).filter(child => !trail.includes(child.id));
  const stored = navigation.state.households[person.id];
  const fallback = groups.length === 1 || groups.filter(group => group.spouse).length === 1 ? groups[0] : undefined;
  const active = selected ?? (stored === undefined ? fallback : groups.find(group => group.id === stored));
  const partner = active?.spouse;
  const focused = trail.length === navigation.state.path.length;
  const run = (fn: () => void) => { if (!gesture?.consumeIfSuppressClick()) fn(); };
  const childCard = (child: TreeNode, parents: string[]) => {
    const family = getFamilyBranchGroups(index, child.id, navigation.state.path[0]);
    const canExplore = family && (family.totalChildren > 0 || family.units.length > 0);
    return <Person compact={actions.mobile} key={child.id} person={child} index={index} navigation={navigation} actions={actions}
      represented={parents} onExplore={canExplore ? () => navigation.setPath([...trail, child.id]) : undefined} />;
  };
  const renderChildren = (children: TreeNode[], parents: string[]) => {
    const valid = children.filter(child => !trail.includes(child.id));
    const columns = actions.mobile ? 'grid-cols-1 gap-2' : valid.length === 1 ? 'grid-cols-1'
      : valid.length === 2 ? 'grid-cols-2' : valid.length === 3 ? 'grid-cols-2 lg:grid-cols-3'
      : 'grid-cols-2 lg:grid-cols-4';
    return <><div className={'grid items-start justify-items-center sm:gap-4 ' + columns}>{valid.slice(0, shownCount).map(child => childCard(child, parents))}</div>{valid.length > shownCount && <button type="button" className={actionClass} onClick={() => setShownCount(count => count + 12)}>Show more children ({valid.length - shownCount} remaining)</button>}</>;
  };
  const siblingList = siblings.length > 0 && <SiblingList siblings={siblings} mobile={actions.mobile}
    onSelect={id => navigation.setPath([...trail.slice(0, -1), id])} />;
  const toggleBranch = () => navigation.setHousehold(person.id, active ? null : groups[0].id, trail);
  const anchor = <Person person={person} index={index} navigation={navigation} actions={actions} represented={represented}
    expanded={!!active} onExplore={active || groups.length === 1 ? toggleBranch : undefined} />;
  const spouse = partner && <div className="flex flex-col items-center gap-1">
    <span className="text-xs font-medium text-[#52615c]">{'divorceDate' in partner && partner.divorceDate ? 'Former partner' : 'Spouse'}</span>
    <Person person={partner} index={index} navigation={navigation} actions={actions} represented={[]} />
  </div>;
  return <section data-focused-household={focused ? person.id : undefined}
    className="flex max-w-full flex-col items-center gap-1" aria-label={`Family branch of ${person.name}`}>
    {actions.mobile ? <>{siblingList}{anchor}{spouse}</> : (
      <div className="grid w-max grid-cols-[1fr_auto_1fr] items-center gap-x-6">
        <div className="relative justify-self-end">
          {siblingList && <span className="absolute top-1/2 -right-6 h-px w-6 bg-[#8eafa4]" aria-hidden="true" />}
          {siblingList}
        </div>
        {anchor}
        <div className="relative justify-self-start">
          {partner && <span className="absolute top-1/2 -left-6 h-px w-6 bg-[#8eafa4]" aria-hidden="true" />}
          {spouse}
        </div>
      </div>
    )}
    {!focused && selected && <>
      <button type="button" className={actionClass} onClick={() => run(() => navigation.setHousehold(person.id, selected.id, trail))}>
        {selected.spouseOnly.some(child => child.id === navigation.state.path[trail.length])
          ? 'Children linked to ' + partner?.name + ' only' : selected.title} · Show children
      </button>
      <div className={lineClass} aria-hidden="true" />
    </>}
    {focused && trail.length > 1 && <button type="button" className={actionClass} onClick={() => run(() => navigation.setPath(trail.slice(0,-1)))}>↑ Back to previous generation</button>}
    {focused && groups.length > 0 && <>
      {groups.length > 1 && <div className={'flex max-w-[820px] justify-center gap-2 ' + (actions.mobile ? 'w-full flex-col' : 'flex-wrap')} aria-label="Recorded households">
        {groups.map(group => <button key={group.id} type="button" aria-expanded={active?.id === group.id} onClick={() => run(() => navigation.setHousehold(person.id, active?.id === group.id ? null : group.id, trail))} className={`min-h-14 w-full sm:w-auto sm:max-w-[240px] rounded-xl border px-4 py-2 text-left transition-colors ${active?.id === group.id ? 'border-[#a76d6d] bg-[#fffaf9]' : 'border-[#d6e5de] bg-white'}`}>
          <span className="block text-sm font-semibold text-[#651a1a]">{group.title}</span>
          <span className="text-xs text-[#52615c]">{group.children.length + group.spouseOnly.length} recorded children {active?.id === group.id ? '−' : '+'}</span>
        </button>)}
      </div>}
      {active && <div key={active.id} className="flex flex-col items-center motion-safe:animate-[tree-branch-reveal_350ms_ease-out]">
        <div className={lineClass} aria-hidden="true" />
        <div className="flex max-w-full flex-col items-center gap-3 rounded-2xl border border-[#c7dcd1] bg-[#f8fcfa] p-3 sm:p-4">
          {!!active.children.length && <div className="flex flex-col items-center">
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

export function ClassicNavigationBar({ tree, index, navigation, discovery }: { tree: TreeNode; index: FamilyIndex; navigation: TreeNavigation; discovery: ReturnType<typeof useTreeDiscovery> }) {
  const { query, setQuery } = discovery;
  const lineage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const nav = lineage.current?.querySelector('nav');
    if (nav) nav.scrollLeft = nav.scrollWidth;
  }, [navigation.state.path, navigation.state.households]);
  const root = index.people.get(navigation.state.path[0]) ?? tree;
  const needle = query.trim().toLocaleLowerCase();
  const searchIndex = discovery.searchIndex ?? index;
  const matches = new Set(discovery.remoteMatches);
  const results = needle ? Array.from(searchIndex.people.values()).filter(person => matches.has(person.id) || person.name.toLocaleLowerCase().includes(needle) || person.attributes?.maidenName?.toLocaleLowerCase().includes(needle)).sort((a,b) => a.name.localeCompare(b.name)).slice(0,25) : [];
  const select = async (id: string) => {
    if (index.people.has(id)) focusPerson(index, root.id, id, navigation);
    else {
      const response = await discovery.load(id);
      if (!response) return;
      if (response.path && root.id === tree.id) navigation.setPath(response.path);
      else navigation.enterPerspective([id]);
    }
    setQuery('');
  };
  return <div className="relative z-20 flex shrink-0 flex-wrap items-center gap-2 border-b border-[#d6e5de] bg-white px-3 py-2" data-tree-controls>
    <div ref={lineage} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
      {navigation.state.history.length > 0 && <button type="button" className={actionClass + ' shrink-0'} onClick={navigation.back}>← Previous family view</button>}
      <TreeBreadcrumb index={index} navigation={navigation} />
      {root.id !== tree.id && <button type="button" className={actionClass + ' shrink-0'} onClick={navigation.reset}>Family root</button>}
    </div>
    <div className="relative w-full sm:w-[min(100%,300px)]">
      <input aria-label="Search family members in Classic Tree" type="search" value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setQuery(''); if (event.key === 'Enter' && results.length === 1 && !discovery.searchLoading) void select(results[0].id); }} className="min-h-11 w-full rounded-lg border border-[#c7dcd1] px-3 text-sm" placeholder="Search family members..." />
      {needle && <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-auto rounded-xl border border-[#c7dcd1] bg-white p-1 shadow-lg">{results.length ? results.map(person => <button key={person.id} type="button" className={actionClass + ' block w-full text-left'} onClick={() => void select(person.id)}><span className="block font-semibold text-[#651a1a]">{person.name}</span><span className="block font-normal">{searchDetails(person, searchIndex)}</span>{ambiguousMatch(person, results, searchIndex) && <span className="block font-normal text-amber-700">Similar identifying details · Record #{person.id.slice(-6)}</span>}</button>) : <p className="p-3 text-sm">{discovery.searchLoading ? 'Searching the family…' : discovery.searchError ? 'Search unavailable — try again.' : 'No matching family members.'}</p>}</div>}
    </div>
    {discovery.pending && <p role="status" className="basis-full text-xs text-[#52615c]">Loading branch…</p>}
    {discovery.error && <button type="button" onClick={() => void discovery.load(navigation.state.path.at(-1) ?? tree.id)} className="text-xs text-amber-800 underline">{discovery.error}</button>}
  </div>;
}

export function ClassicBranchRenderer({ tree, index, navigation, ...actions }: { tree: TreeNode; index: FamilyIndex; navigation: TreeNavigation } & Actions) {
  const trail = navigation.state.path.length ? navigation.state.path : [tree.id];
  const root = index.people.get(trail.at(-1) ?? tree.id);
  const gesture = useTreeViewOptional();
  const select = (id: string) => { if (!gesture?.consumeIfSuppressClick()) focusPerson(index, root?.id ?? tree.id, id, navigation); };
  if (!root) return <div className="p-6 text-sm text-[#52615c]">Loading selected family branch… <button type="button" onClick={navigation.reset} className={actionClass}>Family root</button></div>;
  const steps = trail.map((id, depth) => {
    const person = index.people.get(id);
    if (!person) return null;
    const groups = householdGroups(index, person, trail[0]);
    const nextId = trail[depth + 1];
    const selected = groups.find(group => group.children.some(child => child.id === nextId)
      || group.spouseOnly.some(child => child.id === nextId));
    return { person, groups, selected };
  });
  return <div className={'flex flex-col items-center gap-4 p-3 sm:p-5 ' + (actions.mobile ? 'w-full' : 'min-w-[420px]')}>
    <style>{`@keyframes tree-branch-reveal { from { opacity: 0 } to { opacity: 1 } } @keyframes tree-ancestry-reveal { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: translateY(0) } }`}</style>
    {steps.map((step, depth) => {
      if (!step || (depth < steps.length - 1 && (actions.mobile || !step.selected))) return null;
      return <Branch key={step.person.id} {...step} index={index} navigation={navigation} actions={actions}
        trail={trail.slice(0, depth + 1)} previous={steps[depth - 1]?.selected} />;
    })}
    {!!tree.disconnectedBranches?.length && <div className="rounded-xl border border-dashed border-amber-300 bg-white p-3 text-center text-xs text-[#52615c]">Disconnected branches (no relationship implied)<div className="flex flex-wrap justify-center">{tree.disconnectedBranches.map(person => <button key={person.id} type="button" className={actionClass} onClick={() => select(person.id)}>{person.name}</button>)}</div></div>}
  </div>;
}
