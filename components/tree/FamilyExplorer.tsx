'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Heart, Plus, Search, Users, X } from 'lucide-react';
import { Avatar } from '@/components/ui';
import type { TreeNode } from '@/types';
import { useTreeNavigation } from './TreeNavigationProvider';
import { InlineTreeAncestry } from './InlineTreeAncestry';
import { useTreeDiscovery } from './useTreeDiscovery';
import { TreeBreadcrumb } from './TreeBreadcrumb';
import { ambiguousMatch, householdBetween, searchDetails, ordinal } from './tree-navigation-utils';
import {
  findFamilyLinePath,
  getFamilyBranchGroups,
  indexFamilyTree,
  type FamilyIndex,
} from './family-branches';

interface FamilyExplorerProps {
  tree: TreeNode;
  onPersonClick: (personId: string) => void;
  onAddChild?: (parentId: string, suggestedSecondParentId?: string) => void;
}

function ChildEntry({
  person,
  index,
  onPersonClick,
  onExplore,
  primary,
}: {
  person: TreeNode;
  index: FamilyIndex;
  onPersonClick: (personId: string) => void;
  onExplore: (personId: string) => void;
  primary: boolean;
}) {
  const parents = (person.parentIds ?? [])
    .map(id => index.people.get(id)?.name)
    .filter((name): name is string => Boolean(name));
  const total = getFamilyBranchGroups(index, person.id, person.id)?.totalChildren ?? 0;

  return (
    <div data-lineage-person={person.id} className={
      'flex min-w-0 items-center gap-2 rounded-xl border bg-white px-3 py-3 transition-colors ' +
      (primary ? 'border-[#a86262] bg-[#fffaf9]' : 'border-[#d4e5dd] hover:border-[#a8ccbb]')
    }>
      <button
        type="button"
        onClick={() => onPersonClick(person.id)}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
        aria-label={'View ' + person.name + "'s profile"}
      >
        <Avatar src={person.profileImage} name={person.name} size="sm" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-serif text-sm font-semibold text-[#651a1a]">{person.name}</span>
          <span className="block text-[11px] leading-4 text-[#52615c]">
            {total ? total + ' recorded ' + (total === 1 ? 'child' : 'children') : 'View profile'}
          </span>
        </span>
      </button>
      {total > 0 && <button
        type="button"
        onClick={() => onExplore(person.id)}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[#14564f] transition-colors hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
        title={'Explore the family of ' + person.name}
        aria-label={'Explore descendants of ' + person.name}
      >
        <ChevronRight className="h-5 w-5" aria-hidden="true" />
      </button>}
      {parents.length > 0 && <span className="sr-only">Recorded parents: {parents.join(', ')}</span>}
    </div>
  );
}

function FamilyChildren({
  children: childrenNodes,
  index,
  onPersonClick,
  onExplore,
  primaryId,
  householdSelected = false,
  onHouseholdSelect,
}: {
  children: TreeNode[];
  index: FamilyIndex;
  onPersonClick: (personId: string) => void;
  onExplore: (personId: string) => void;
  primaryId: string | null;
  householdSelected?: boolean;
  onHouseholdSelect?: () => void;
}) {
  const [showAll, setShowAll] = useState(householdSelected);
  useEffect(() => { if (householdSelected) setShowAll(true); }, [householdSelected]);
  const shown = showAll ? childrenNodes : childrenNodes.slice(0, 3);
  const primary = childrenNodes.find(child => child.id === primaryId);
  if (primary && !shown.includes(primary)) shown.push(primary);
  return (
    <div className="space-y-2">
      {shown.map(child => (
        <ChildEntry
          key={child.id}
          person={child}
          index={index}
          onPersonClick={onPersonClick}
          onExplore={onExplore}
          primary={child.id === primaryId}
        />
      ))}
      {childrenNodes.length > 3 && (
        <button
          type="button"
          onClick={() => { if (!showAll) onHouseholdSelect?.(); setShowAll(value => !value); }}
          aria-expanded={showAll}
          className="min-h-10 w-full rounded-lg px-3 py-2 text-xs font-semibold text-[#14564f] transition-colors hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
        >
          {showAll ? 'Show fewer children' : 'Show all ' + childrenNodes.length + ' children'}
        </button>
      )}
    </div>
  );
}

export function FamilyExplorer({ tree, onPersonClick, onAddChild }: FamilyExplorerProps) {
  const rootId = tree.id;
  const navigation = useTreeNavigation(rootId);
  const discovery = useTreeDiscovery(tree, navigation, navigation.available);
  const fallbackIndex = useMemo(() => indexFamilyTree(tree), [tree]);
  const index = discovery.index ?? fallbackIndex;
  const searchIndex = discovery.searchIndex ?? index;
  const { path } = navigation.state;
  const { setPath } = navigation;
  const currentId = path[path.length - 1] ?? rootId;
  const family = useMemo(
    () => getFamilyBranchGroups(index, currentId, rootId),
    [index, currentId, rootId]
  );
  const { query, setQuery } = discovery;
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return [];
    const matches = new Set(discovery.remoteMatches);
    return Array.from(searchIndex.people.values())
      .filter(person => matches.has(person.id) || person.name.toLocaleLowerCase().includes(needle) || person.attributes?.maidenName?.toLocaleLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 25);
  }, [searchIndex, query, discovery.remoteMatches]);

  const explore = (personId: string) => {
    if (!index.people.has(personId)) return;
    const existing = path.indexOf(personId);
    if (existing >= 0) setPath(path.slice(0, existing + 1));
    else {
      const household = householdBetween(index, currentId, personId);
      if (household) navigation.setHousehold(currentId, household.id, [...path, personId]);
      else setPath([...path, personId]);
    }
    setQuery('');
    setSearchOpen(false);
  };

  const focusSearchResult = async (personId: string) => {
    const trail = findFamilyLinePath(index, path[0] ?? rootId, personId);
    if (trail) setPath(trail);
    else if (index.people.has(personId)) navigation.enterPerspective([personId]);
    else {
      const response = await discovery.load(personId);
      if (!response) return;
      if (response.path && path[0] === rootId) setPath(response.path);
      else navigation.enterPerspective([personId]);
    }
    setQuery('');
    setSearchOpen(false);
  };

  const backToRoot = () => {
    navigation.reset();
    setQuery('');
    setSearchOpen(false);
  };

  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [currentId]);


  useEffect(() => {
    const selected = navigation.state.households[currentId];
    if (!selected || !contentRef.current) return;
    const card = Array.from(contentRef.current.querySelectorAll<HTMLElement>('[data-household-id]')).find(element => element.dataset.householdId === selected);
    card?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [navigation.state.households, currentId]);

  useEffect(() => {
    if (!searchOpen) return;
    const closeOnOutsideClick = (event: PointerEvent) => {
      if (searchRef.current && !searchRef.current.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSearchOpen(false);
    };
    window.addEventListener('pointerdown', closeOnOutsideClick);
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOnOutsideClick);
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [searchOpen]);

  if (!family) {
    return <div className="p-6 text-sm text-[#52615c]"><p role="status">{discovery.pending ? "Loading family branch…" : discovery.error || "This family branch is not available in the current tree."}</p><button type="button" onClick={() => void discovery.load(currentId)} className="min-h-11 text-[#14564f] underline">Retry</button><button type="button" onClick={navigation.reset} className="ml-4 min-h-11 text-[#14564f] underline">Back to Family Root</button></div>;
  }

  const { anchor, units, otherChildren, totalChildren, selectedLineChildId } = family;
  const isRoot = currentId === rootId;
  const selectedHousehold = navigation.state.households[currentId];

  return (
    <section className="flex h-full min-h-0 flex-col bg-white" aria-label="Interactive family explorer">
      <div className="relative z-20 shrink-0 border-b border-[#d6e5de] bg-white px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {navigation.state.history.length > 0 && <button type="button" onClick={navigation.back} className="min-h-11 rounded-lg px-2 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef]">← Previous family view</button>}
              {!isRoot && path.length > 1 && (
                <button
                  type="button"
                  onClick={() => setPath(path.slice(0, -1))}
                  className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Previous generation
                </button>
              )}
              {!isRoot && (
                <button
                  type="button"
                  onClick={backToRoot}
                  className="inline-flex min-h-9 items-center rounded-lg px-2 font-semibold text-[#651a1a] hover:bg-[#f9efed] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#651a1a]"
                >
                  Back to Family Root
                </button>
              )}
              {isRoot && <span className="font-semibold text-[#14564f]">Family root</span>}
            </div>
            <h2 className="truncate font-serif text-xl font-semibold text-[#651a1a] sm:text-2xl">
              {anchor.name}'s family branches
            </h2>
          </div>
          <div ref={searchRef} className="relative w-full sm:w-[min(100%,330px)]">
            <label htmlFor="family-tree-person-search" className="sr-only">Search family members</label>
            <div className="flex min-h-11 items-center rounded-xl border border-[#c7dcd1] bg-white px-3 focus-within:border-[#14635b] focus-within:ring-2 focus-within:ring-[#d4eae0]">
              <Search className="mr-2 h-4 w-4 shrink-0 text-[#52615c]" aria-hidden="true" />
              <input
                id="family-tree-person-search"
                type="search"
                autoComplete="off"
                value={query}
                onChange={event => { setQuery(event.target.value); setSearchOpen(true); }}
                onFocus={() => setSearchOpen(true)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && results.length === 1 && !discovery.searchLoading) focusSearchResult(results[0].id);
                }}
                placeholder="Search family members..."
                className="[&::-webkit-search-cancel-button]:hidden w-full min-w-0 bg-transparent text-sm text-[#183f38] outline-none placeholder:text-[#52615c]"
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear family search"
                  onClick={() => { setQuery(''); setSearchOpen(false); }}
                  className="ml-1 rounded-md p-1 text-[#52615c] hover:text-[#651a1a]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            {searchOpen && query.trim() && (
              <div
                role="listbox"
                aria-label="Matching family members"
                className="absolute left-0 right-0 top-full z-40 mt-1 max-h-72 overflow-y-auto rounded-xl border border-[#c7dcd1] bg-white p-1.5 shadow-lg"
              >
                {results.length === 0 ? (
                  <p className="p-3 text-sm text-[#52615c]">{discovery.searchLoading ? 'Searching the family…' : discovery.searchError ? 'Search unavailable — try again.' : 'No matching family members.'}</p>
                ) : results.map(person => (
                  <div key={person.id} className="flex items-center gap-1 rounded-lg hover:bg-[#f4f8f5]">
                    <button
                      type="button"
                      role="option"
                      aria-selected={currentId === person.id}
                      onClick={() => focusSearchResult(person.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-lg p-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                    >
                      <Avatar src={person.profileImage} name={person.name} size="sm" />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-semibold text-[#651a1a]">{person.name}</span>
                        <span className="block text-[11px] text-[#52615c]">
                          {searchDetails(person, searchIndex)}
                        </span>
                        {ambiguousMatch(person, results, searchIndex) && <span className="block text-xs text-amber-800">Similar identifying details · Record #{person.id.slice(-6)}</span>}
                      </span>
                      <ChevronRight className="ml-auto h-4 w-4 shrink-0 text-[#14564f]" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setSearchOpen(false); onPersonClick(person.id); }}
                      className="shrink-0 rounded-lg px-2 py-2 text-xs font-medium text-[#14564f] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                      aria-label={'View profile of ' + person.name}
                    >
                      Profile
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <TreeBreadcrumb index={index} navigation={navigation} />
        {discovery.pending && <p role="status" className="text-xs text-[#52615c]">Loading branch…</p>}
        {discovery.error && <button type="button" className="text-xs text-amber-800 underline" onClick={() => void discovery.load(currentId)}>{discovery.error}</button>}
      </div>

      <style>{`@keyframes tree-branch-reveal { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: translateY(0) } } @keyframes tree-ancestry-reveal { from { opacity: 0; transform: translateY(10px) } to { opacity: 1; transform: translateY(0) } }`}</style>
      <div data-tree-scroll="explorer" ref={contentRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden bg-[#fbfcfb] px-4 py-6 sm:px-7 sm:py-8">
        <div key={currentId} className="mx-auto w-full max-w-[1360px] motion-safe:animate-[tree-branch-reveal_250ms_ease-out]">
          <div className="mb-6 flex flex-col items-center">
            <button
              type="button"
              data-lineage-person={anchor.id}
              onClick={() => onPersonClick(anchor.id)}
              className="flex min-h-[76px] items-center gap-3 rounded-xl border border-[#c7dcd1] bg-white px-5 py-3 text-left transition-colors hover:border-[#14635b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
            >
              <Avatar src={anchor.profileImage} name={anchor.name} size="md" />
              <span>
                <span className="block font-serif text-base font-semibold text-[#651a1a] sm:text-lg">{anchor.name}</span>
                <span className="block text-xs text-[#52615c]">
                  {isRoot ? 'Family root · View profile' : 'Selected person · View profile'}
                </span>
              </span>
            </button>
            {navigation.available && <InlineTreeAncestry person={anchor} index={index} represented={(anchor.parentIds ?? []).filter(id => path.slice(0,-1).includes(id) || path.slice(0,-1).some(ancestorId => getFamilyBranchGroups(index, ancestorId, rootId)?.units.some(unit => unit.children.some(child => child.id === anchor.id) && unit.spouse.id === id)))} navigation={navigation} onProfile={person => onPersonClick(person.id)} onLoad={id => { void discovery.load(id); }} label />}
            {currentId !== path[0] && <button type="button" onClick={() => navigation.enterPerspective([currentId])} className="min-h-11 rounded-lg px-3 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef]">Start tree here</button>}
            <span className="h-5 w-px bg-[#9dbeb0]" aria-hidden="true" />
            <span className="rounded-full bg-[#e7f3ef] px-3 py-1 text-[11px] font-semibold text-[#14564f]">
              {units.length} {units.length === 1 ? 'recorded marriage' : 'recorded marriages'} · {totalChildren} {totalChildren === 1 ? 'child' : 'children'}
            </span>
          </div>

          {units.length > 0 && (
            <div className="w-full overflow-x-auto pb-5">
              <div className="mx-auto flex w-full flex-col gap-3 sm:w-max sm:min-w-full sm:flex-row sm:snap-x sm:snap-mandatory sm:items-start sm:justify-center sm:gap-4">
              {units.map((unit, i) => (
                <article
                  key={unit.id}
                  aria-label={'Family with ' + unit.spouse.name}
                  data-household-id={unit.id}
                  className={
                    'w-full shrink-0 snap-center rounded-xl border bg-white p-4 sm:w-[330px] ' +
                    (unit.id === selectedHousehold || unit.children.some(child => child.id === selectedLineChildId)
                      ? 'border-[#a76d6d]' : 'border-[#d3e4dc]')
                  }
                >
                  <div className="border-b border-[#e0e9e4] pb-3">
                    <button type="button" aria-pressed={selectedHousehold === unit.id} onClick={() => navigation.setHousehold(currentId, unit.id, path)} className="mb-3 flex min-h-11 w-full items-center gap-2 rounded-lg text-left text-xs font-semibold text-[#52615c] hover:bg-[#e7f3ef]">
                      <Heart className="h-4 w-4 text-[#aa822f]" aria-hidden="true" />
                      {ordinal(i + 1)} household
                    </button>
                    <button
                      type="button"
                      onClick={() => onPersonClick(unit.spouse.id)}
                      className="flex min-h-12 w-full items-center gap-2 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                      data-lineage-person={unit.spouse.id}
                      aria-label={'View ' + unit.spouse.name + "'s profile"}
                    >
                      <Avatar src={unit.spouse.profileImage} name={unit.spouse.name} size="sm" />
                      <span className="min-w-0 flex-1 truncate font-serif text-base font-semibold text-[#651a1a]">{unit.spouse.name}</span>
                    </button>
                    {navigation.available && <InlineTreeAncestry person={unit.spouse} spouse onOpen={() => navigation.setHousehold(currentId, unit.id, path)} index={index} represented={[]} navigation={navigation} onProfile={person => onPersonClick(person.id)} onLoad={id => { void discovery.load(id); }} label />}
                    <p className="mt-1 text-xs text-[#52615c]">
                      {unit.children.length} {unit.children.length === 1 ? 'child' : 'children'} linked to both parents
                    </p>
                  </div>
                  <button type="button" aria-expanded={selectedHousehold === unit.id || (selectedHousehold === undefined && units.length === 1)} onClick={() => navigation.setHousehold(currentId, selectedHousehold === unit.id || (selectedHousehold === undefined && units.length === 1) ? null : unit.id, path)} className="mt-2 flex min-h-11 w-full items-center justify-between rounded-lg border border-[#d6e5de] px-3 text-xs font-semibold text-[#14564f] sm:hidden"><span>{unit.children.length + unit.spouseOnlyChildren.length} recorded children</span><span>{selectedHousehold === unit.id || (selectedHousehold === undefined && units.length === 1) ? 'Hide −' : 'Show +'}</span></button>
                  <div className={selectedHousehold === unit.id || (selectedHousehold === undefined && units.length === 1) ? 'block' : 'hidden sm:block'}>
                  <div className="mx-auto h-5 w-px bg-[#9dbeb0]" aria-hidden="true" />
                  <FamilyChildren
                    key={unit.id + ':' + currentId}
                    children={unit.children}
                    householdSelected={selectedHousehold === unit.id}
                    onHouseholdSelect={() => navigation.setHousehold(currentId, unit.id, path)}
                    index={index}
                    primaryId={selectedLineChildId}
                    onPersonClick={onPersonClick}
                    onExplore={explore}
                  />
                  {unit.children.length === 0 && (
                    <p className="rounded-lg bg-[#f3f8f5] p-3 text-center text-xs text-[#52615c]">
                      No children linked to both parents yet
                    </p>
                  )}
                  {unit.spouseOnlyChildren.length > 0 && (
                    <div className="mt-4 border-t border-dashed border-[#d6e5de] pt-3">
                      <p className="mb-2 text-xs text-[#52615c]">Children linked to {unit.spouse.firstName} only</p>
                      <FamilyChildren
                        key={unit.id + ':spouse-only:' + currentId}
                        children={unit.spouseOnlyChildren}
                        householdSelected={selectedHousehold === unit.id}
                        onHouseholdSelect={() => navigation.setHousehold(currentId, unit.id, path)}
                        index={index}
                        primaryId={selectedLineChildId}
                        onPersonClick={onPersonClick}
                        onExplore={explore}
                      />
                    </div>
                  )}
                  {onAddChild && (
                    <button
                      type="button"
                      onClick={() => onAddChild(anchor.id, unit.spouse.id)}
                      className="mt-4 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#b7d5c8] px-3 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" /> Add or link child
                    </button>
                  )}
                  </div>
                </article>
              ))}
              </div>
            </div>
          )}

          {(otherChildren.length > 0 || units.length === 0) && (
            <section className="mx-auto mt-4 max-w-[750px] rounded-xl border border-[#d6e5de] bg-white p-4 sm:p-5">
              <h3 className="font-serif text-base font-semibold text-[#651a1a]">
                {units.length ? 'Other recorded children' : 'Recorded children'}
              </h3>
              <p className="mb-3 mt-1 text-xs text-[#52615c]">
                {units.length ? 'No second parent is linked to a marriage above.' : 'Children connected to this person.'}
              </p>
              <FamilyChildren
                key={'other:' + currentId}
                householdSelected={selectedHousehold === 'other:' + currentId}
                onHouseholdSelect={() => navigation.setHousehold(currentId, 'other:' + currentId, path)}
                children={otherChildren}
                index={index}
                primaryId={selectedLineChildId}
                onPersonClick={onPersonClick}
                onExplore={explore}
              />
              {otherChildren.length === 0 && (
                <p className="py-3 text-sm text-[#52615c]">No descendants have been recorded for this person yet.</p>
              )}
              {onAddChild && (
                <button
                  type="button"
                  onClick={() => onAddChild(anchor.id)}
                  className="mt-3 flex min-h-10 items-center gap-2 rounded-lg border border-[#b7d5c8] px-3 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" /> Add or link child
                </button>
              )}
            </section>
          )}
          <p className="mx-auto mt-6 max-w-3xl text-center text-xs leading-5 text-[#52615c]">
            Select a name to see their profile, or the arrow to follow their descendants. Family groups use only recorded parent-child relationships.
          </p>
        </div>
      </div>
    </section>
  );
}

