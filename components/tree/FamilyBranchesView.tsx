'use client';

import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Heart, Plus, Users } from 'lucide-react';
import { Avatar } from '@/components/ui';
import type { TreeNode } from '@/types';
import {
  indexFamilyTree,
  getFamilyBranchGroups,
  type FamilyIndex,
} from './family-branches';

interface FamilyBranchesViewProps {
  tree: TreeNode;
  personId: string;
  onBack: () => void;
  onPersonClick: (personId: string) => void;
  onAddChild?: (parentId: string, suggestedSecondParentId?: string) => void;
  onExplorePerson: (personId: string) => void;
}

function recordedParentNames(person: TreeNode, index: FamilyIndex): string {
  const parents = (person.parentIds ?? []).map(id => index.people.get(id)?.name).filter(Boolean);
  return parents.length ? parents.join(' · ') : 'Parent not yet recorded';
}

function ChildBranch({
  person,
  index,
  selectedRootId,
  primaryLineId,
  onPersonClick,
  onExplorePerson,
  onAddChild,
  depth,
  path,
}: {
  person: TreeNode;
  index: FamilyIndex;
  selectedRootId: string;
  primaryLineId: string | null;
  onPersonClick: (id: string) => void;
  onExplorePerson: (id: string) => void;
  onAddChild?: (parentId: string, suggestedSecondParentId?: string) => void;
  depth: number;
  path: Set<string>;
}) {
  const [expanded, setExpanded] = useState(false);
  const family = getFamilyBranchGroups(index, person.id, selectedRootId);
  const canExpand = Boolean(family?.totalChildren && depth < 8 && !path.has(person.id));
  const isPrimary = person.id === primaryLineId;
  const nextPath = new Set([...path, person.id]);

  return (
    <div className="flex min-w-[210px] flex-col items-center gap-2">
      <div className={`relative w-full max-w-[280px] rounded-xl border bg-white p-3 ${isPrimary ? 'border-[#651a1a] ring-1 ring-[#651a1a]/40' : 'border-[#cfe1d8]'}`}>
        {isPrimary && (
          <span className="mb-2 inline-flex rounded-full bg-[#f9efed] px-2 py-0.5 text-[11px] font-semibold text-[#651a1a]">
            Primary lineage
          </span>
        )}
        <button
          type="button"
          onClick={() => onPersonClick(person.id)}
          className="flex w-full items-center gap-2 rounded-lg text-left hover:text-[#14564f] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
          aria-label={`Open ${person.name}'s profile`}
        >
          <Avatar src={person.profileImage} name={person.name} size="sm" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-serif font-semibold text-[#651a1a]">{person.name}</span>
            <span className="block text-[11px] leading-4 text-[#52615c]">
              {person.birthDate ? new Date(person.birthDate).getFullYear() : 'View profile'}
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-[#52615c]" aria-hidden />
        </button>
        <p className="mt-2 text-[11px] leading-4 text-[#52615c]">
          Recorded parents: {recordedParentNames(person, index)}
        </p>
        {canExpand && (
          <button
            type="button"
            onClick={() => setExpanded(value => !value)}
            aria-expanded={expanded}
            className="mt-3 flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#e9f4ee] px-2 text-xs font-semibold text-[#14564f] hover:bg-[#dcece3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
            {expanded ? 'Hide descendants' : `Show descendants (${family?.totalChildren})`}
          </button>
        )}
        {!canExpand && (family?.totalChildren ?? 0) > 0 && (
          <button
            type="button"
            className="mt-2 text-xs font-semibold text-[#14564f] underline underline-offset-2"
            onClick={() => onExplorePerson(person.id)}
          >
            Explore this branch
          </button>
        )}
      </div>

      {expanded && family && (
        <div className="flex w-full flex-col items-center gap-3 border-t border-[#bad7ca] pt-3">
          <NestedDescendants
            family={family}
            index={index}
            selectedRootId={selectedRootId}
            onPersonClick={onPersonClick}
            onExplorePerson={onExplorePerson}
            onAddChild={onAddChild}
            depth={depth + 1}
            path={nextPath}
          />
        </div>
      )}
    </div>
  );
}

function ChildList({
  children: childrenNodes,
  index,
  selectedRootId,
  primaryLineId,
  onPersonClick,
  onExplorePerson,
  onAddChild,
  depth,
  path,
}: {
  children: TreeNode[];
  index: FamilyIndex;
  selectedRootId: string;
  primaryLineId: string | null;
  onPersonClick: (id: string) => void;
  onExplorePerson: (id: string) => void;
  onAddChild?: (parentId: string, suggestedSecondParentId?: string) => void;
  depth: number;
  path: Set<string>;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? childrenNodes : childrenNodes.slice(0, 3);
  return (
    <div className="w-full">
      <div className="flex flex-wrap items-start justify-center gap-3">
        {visible.map(child => (
          <ChildBranch
            key={child.id}
            person={child}
            index={index}
            selectedRootId={selectedRootId}
            primaryLineId={primaryLineId}
            onPersonClick={onPersonClick}
            onExplorePerson={onExplorePerson}
            onAddChild={onAddChild}
            depth={depth}
            path={path}
          />
        ))}
      </div>
      {childrenNodes.length > 3 && (
        <button
          type="button"
          className="mt-3 w-full rounded-lg px-2 py-2 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
          onClick={() => setShowAll(value => !value)}
          aria-expanded={showAll}
        >
          {showAll ? 'Show fewer children' : `Show all ${childrenNodes.length} children`}
        </button>
      )}
    </div>
  );
}

type NestedFamily = NonNullable<ReturnType<typeof getFamilyBranchGroups>>;

function NestedDescendants({
  family,
  index,
  selectedRootId,
  onPersonClick,
  onExplorePerson,
  onAddChild,
  depth,
  path,
}: {
  family: NestedFamily;
  index: FamilyIndex;
  selectedRootId: string;
  onPersonClick: (id: string) => void;
  onExplorePerson: (id: string) => void;
  onAddChild?: (parentId: string, suggestedSecondParentId?: string) => void;
  depth: number;
  path: Set<string>;
}) {
  return (
    <div className="flex w-full flex-col gap-3">
      {family.units.filter(unit => unit.children.length || unit.spouseOnlyChildren.length).map(unit => (
        <div key={unit.id} className="rounded-xl border border-[#d6e5de] bg-[#f8fcfa] p-3">
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#651a1a]">
            <Heart className="h-3.5 w-3.5 text-[#aa822f]" aria-hidden />
            {family.anchor.firstName} + {unit.spouse.name}
          </div>
          {unit.children.length > 0 && (
            <ChildList
              children={unit.children}
              index={index}
              selectedRootId={selectedRootId}
              primaryLineId={family.selectedLineChildId}
              onPersonClick={onPersonClick}
              onExplorePerson={onExplorePerson}
              onAddChild={onAddChild}
              depth={depth}
              path={path}
            />
          )}
          {unit.spouseOnlyChildren.length > 0 && (
            <div className="mt-3 border-t border-[#d6e5de] pt-2">
              <p className="mb-2 text-xs text-[#52615c]">Linked to {unit.spouse.name} only</p>
              <ChildList
                children={unit.spouseOnlyChildren}
                index={index}
                selectedRootId={selectedRootId}
                primaryLineId={family.selectedLineChildId}
                onPersonClick={onPersonClick}
                onExplorePerson={onExplorePerson}
                onAddChild={onAddChild}
                depth={depth}
                path={path}
              />
            </div>
          )}
        </div>
      ))}
      {family.otherChildren.length > 0 && (
        <div className="rounded-xl border border-[#d6e5de] bg-[#f8fcfa] p-3">
          <p className="mb-2 text-xs font-semibold text-[#14564f]">Other recorded children</p>
          <ChildList
            children={family.otherChildren}
            index={index}
            selectedRootId={selectedRootId}
            primaryLineId={family.selectedLineChildId}
            onPersonClick={onPersonClick}
            onExplorePerson={onExplorePerson}
            onAddChild={onAddChild}
            depth={depth}
            path={path}
          />
        </div>
      )}
    </div>
  );
}

export function FamilyBranchesView({
  tree,
  personId,
  onBack,
  onPersonClick,
  onAddChild,
  onExplorePerson,
}: FamilyBranchesViewProps) {
  const index = useMemo(() => indexFamilyTree(tree), [tree]);
  const family = useMemo(
    () => getFamilyBranchGroups(index, personId, tree.id),
    [index, personId, tree.id]
  );

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onBack();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onBack]);

  if (!family) return null;
  const { anchor, units, otherChildren, totalChildren, selectedLineChildId } = family;

  return (
    <section
      className="fixed inset-0 z-[105] flex min-h-0 flex-col bg-white"
      aria-label={`Family branches of ${anchor.name}`}
      role="region"
    >
      <header className="sticky top-0 z-20 flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[#d6e5de] bg-white px-4 py-3 sm:px-8">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            autoFocus
            className="inline-flex min-h-10 items-center gap-2 rounded-lg text-sm font-semibold text-[#14564f] hover:text-[#651a1a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to Classic Tree
          </button>
          <h2 className="font-serif text-xl font-semibold text-[#651a1a] sm:text-2xl">
            {anchor.name}'s family branches
          </h2>
        </div>
        <div className="flex items-center gap-2 text-sm text-[#52615c]">
          <Users className="h-4 w-4" aria-hidden />
          {units.length} {units.length === 1 ? 'marriage' : 'marriages'} · {totalChildren} recorded {totalChildren === 1 ? 'child' : 'children'}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto bg-[#fbfcfb] px-4 py-7 sm:px-8">
        <div className="mx-auto max-w-[1500px]">
          <div className="mb-6 flex flex-col items-center">
            <button
              type="button"
              onClick={() => onPersonClick(anchor.id)}
              className="flex min-h-[74px] items-center gap-3 rounded-xl border border-[#b9d5ca] bg-white px-5 py-3 text-left hover:border-[#14635b] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
            >
              <Avatar src={anchor.profileImage} name={anchor.name} size="md" />
              <span>
                <span className="block font-serif text-lg font-semibold text-[#651a1a]">{anchor.name}</span>
                <span className="block text-xs text-[#52615c]">Select to view profile</span>
              </span>
            </button>
            <div className="h-6 w-px bg-[#8eafa4]" aria-hidden />
            <span className="rounded-full bg-[#e7f3ef] px-3 py-1 text-xs font-semibold text-[#14564f]">
              Marriage-specific descendant branches
            </span>
          </div>

          {units.length > 0 ? (
            <div className="flex snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-6">
              {units.map((unit, i) => {
                const primary = unit.children.some(child => child.id === selectedLineChildId);
                return (
                  <article
                    key={unit.id}
                    className={`w-[min(86vw,350px)] shrink-0 snap-center rounded-xl border bg-white p-4 sm:w-[340px] ${primary ? 'border-[#651a1a]' : 'border-[#d3e4dc]'}`}
                    aria-label={`Family with ${unit.spouse.name}`}
                  >
                    <div className="flex flex-col gap-3 border-b border-[#e0e9e4] pb-4">
                      <div className="flex items-center gap-2">
                        <Heart className="h-4 w-4 text-[#aa822f]" aria-hidden />
                        <span className="text-xs font-semibold text-[#52615c]">
                          {i + 1}{i === 0 ? 'st' : i === 1 ? 'nd' : i === 2 ? 'rd' : 'th'} recorded marriage
                        </span>
                        {primary && (
                          <span className="ml-auto rounded-full bg-[#f9efed] px-2 py-1 text-[11px] font-semibold text-[#651a1a]">
                            Primary lineage
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onPersonClick(unit.spouse.id)}
                        className="flex min-h-12 items-center gap-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                        aria-label={`Open ${unit.spouse.name}'s profile`}
                      >
                        <Avatar src={unit.spouse.profileImage} name={unit.spouse.name} size="sm" />
                        <span className="font-serif font-semibold text-[#651a1a]">{unit.spouse.name}</span>
                        <ChevronRight className="ml-auto h-4 w-4 text-[#52615c]" aria-hidden />
                      </button>
                      <p className="text-xs text-[#52615c]">
                        {unit.children.length} {unit.children.length === 1 ? 'child' : 'children'} linked to both parents
                      </p>
                    </div>

                    <div className="flex flex-col items-center pt-4">
                      <div className="h-5 w-px bg-[#8eafa4]" aria-hidden />
                      {unit.children.length ? (
                        <ChildList
                          children={unit.children}
                          index={index}
                          selectedRootId={tree.id}
                          primaryLineId={selectedLineChildId}
                          onPersonClick={onPersonClick}
                          onExplorePerson={onExplorePerson}
                          onAddChild={onAddChild}
                          depth={1}
                          path={new Set([anchor.id, unit.spouse.id])}
                        />
                      ) : (
                        <p className="rounded-lg bg-[#f3f8f5] px-3 py-4 text-center text-xs text-[#52615c]">
                          No children have both parents recorded yet.
                        </p>
                      )}
                    </div>

                    {unit.spouseOnlyChildren.length > 0 && (
                      <div className="mt-5 border-t border-[#d6e5de] pt-4">
                        <h3 className="mb-2 text-xs font-semibold text-[#14564f]">
                          Children recorded for {unit.spouse.firstName} only
                        </h3>
                        <ChildList
                          children={unit.spouseOnlyChildren}
                          index={index}
                          selectedRootId={tree.id}
                          primaryLineId={selectedLineChildId}
                          onPersonClick={onPersonClick}
                          onExplorePerson={onExplorePerson}
                          onAddChild={onAddChild}
                          depth={1}
                          path={new Set([anchor.id, unit.spouse.id])}
                        />
                        <p className="mt-2 text-xs leading-5 text-[#52615c]">
                          Marriage does not establish another parent-child link.
                        </p>
                      </div>
                    )}

                    {onAddChild && (
                      <button
                        type="button"
                        onClick={() => onAddChild(anchor.id, unit.spouse.id)}
                        className="mt-5 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[#b7d5c8] px-3 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                      >
                        <Plus className="h-4 w-4" aria-hidden /> Add or link child
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <p className="rounded-lg border border-[#d6e5de] bg-white p-5 text-sm text-[#52615c]">
              No marriages are recorded for this person. Children with a recorded parent can still appear below.
            </p>
          )}

          {otherChildren.length > 0 && (
            <section className="mt-5 rounded-xl border border-[#d6e5de] bg-white p-4 sm:p-5" aria-label="Children without a recorded marriage pair">
              <h3 className="font-serif text-lg font-semibold text-[#651a1a]">Other recorded children</h3>
              <p className="mt-1 mb-4 text-sm text-[#52615c]">
                {anchor.firstName} is recorded as a parent. A second parent is not linked to one of the marriages above.
              </p>
              <ChildList
                children={otherChildren}
                index={index}
                selectedRootId={tree.id}
                primaryLineId={selectedLineChildId}
                onPersonClick={onPersonClick}
                onExplorePerson={onExplorePerson}
                onAddChild={onAddChild}
                depth={1}
                path={new Set([anchor.id])}
              />
              {onAddChild && (
                <button
                  type="button"
                  onClick={() => onAddChild(anchor.id)}
                  className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#b7d5c8] px-3 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                >
                  <Plus className="h-4 w-4" aria-hidden /> Add or link child
                </button>
              )}
            </section>
          )}
          <p className="mt-5 text-xs leading-5 text-[#52615c]">
            Each child appears once according to recorded parent-child links. Select a child to view their profile, or expand their descendants to follow later generations.
          </p>
        </div>
      </div>
    </section>
  );
}
