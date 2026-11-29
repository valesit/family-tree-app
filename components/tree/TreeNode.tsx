'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { TreeNode as TreeNodeType, SpouseNode } from '@/types';
import { Avatar } from '@/components/ui';
import { clsx } from 'clsx';
import { useTreeViewOptional } from './TreeViewContext';
import { shouldCollapseSpouseAncestors, type AncestryDisplayMode } from './spouse-ancestry';
import { getFamilyBranchGroups, indexFamilyTree } from './family-branches';
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Crown,
  Heart,
  Plus,
  UserPlus,
  Users,
  GitBranch,
} from 'lucide-react';

export interface TreeNodeExportFields {
  photo?: boolean;
  dates?: boolean;
  birthplace?: boolean;
  occupation?: boolean;
}

interface TreeNodeProps {
  node: TreeNodeType;
  onNodeClick: (node: TreeNodeType) => void;
  onAddChild?: (parentId: string) => void;
  onAddSpouse?: (personId: string) => void;
  onAddParent?: (childId: string) => void;
  onSetRoot?: (personId: string) => void;
  rootPersonId?: string;
  onViewBirthFamily?: (personId: string, maidenName?: string) => void;
  expandedNodes: Set<string>;
  toggleExpanded: (nodeId: string) => void;
  level: number;
  isRoot?: boolean;
  readOnly?: boolean;
  exportMode?: boolean;
  exportFields?: TreeNodeExportFields;
  maxLevels?: number;
  ancestryMode?: AncestryDisplayMode;
  primaryCoupleId?: string;
  onOpenSpouseAncestry?: (person: TreeNodeType) => void;
  onExploreFamilyBranches?: (personId: string) => void;
}

type VisualPartner = {
  person: TreeNodeType | SpouseNode;
  spouseCard: boolean;
  marriageOrder?: number;
};

type LineageGeometry = {
  startX: number;
  elbowY: number;
  targetX: number;
  targetY: number;
};

/**
 * Draw the incoming parent-child line to the canonical child card, not to the
 * visual centre of a married couple. The branch wrapper remains centred on the
 * sibling rail, while the measured endpoint follows the actual child even when
 * spouse ordering places that child on the left or right side of the couple.
 */
function ChildLineageConnector({ personId }: { personId: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [geometry, setGeometry] = useState<LineageGeometry | null>(null);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const container = svg?.parentElement;
    if (!svg || !container) return;

    let resizeObserver: ResizeObserver | null = null;

    const update = () => {
      const target = container.querySelector<HTMLElement>(`[data-lineage-person="${personId}"]`);
      if (!target) {
        setGeometry(null);
        return;
      }

      resizeObserver?.observe(target);

      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const naturalWidth = container.offsetWidth;
      const naturalHeight = container.offsetHeight;
      if (!naturalWidth || !naturalHeight || !containerRect.width || !containerRect.height) return;

      // FamilyTree can be zoomed with a CSS transform, so convert measured
      // viewport pixels back into this SVG's unscaled local coordinates.
      const scaleX = containerRect.width / naturalWidth || 1;
      const scaleY = containerRect.height / naturalHeight || scaleX || 1;
      const startX = naturalWidth / 2;
      const targetX = (targetRect.left - containerRect.left) / scaleX + targetRect.width / (2 * scaleX);
      const targetY = (targetRect.top - containerRect.top) / scaleY;
      const elbowY = Math.max(8, Math.min(15, targetY * 0.55));

      setGeometry((current) => {
        const next = { startX, elbowY, targetX, targetY };
        if (
          current &&
          Math.abs(current.startX - next.startX) < 0.25 &&
          Math.abs(current.elbowY - next.elbowY) < 0.25 &&
          Math.abs(current.targetX - next.targetX) < 0.25 &&
          Math.abs(current.targetY - next.targetY) < 0.25
        ) {
          return current;
        }
        return next;
      });
    };

    resizeObserver = new ResizeObserver(update);
    resizeObserver.observe(container);

    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(container, { childList: true, subtree: true });

    update();
    window.addEventListener('resize', update);

    return () => {
      resizeObserver?.disconnect();
      mutationObserver.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [personId]);

  return (
    <svg
      ref={svgRef}
      className="pointer-events-none absolute inset-0 z-0 h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {geometry && (
        <path
          d={`M ${geometry.startX} 0 V ${geometry.elbowY} H ${geometry.targetX} V ${geometry.targetY}`}
          fill="none"
          stroke="#8eafa4"
          strokeWidth="1"
          strokeLinecap="square"
          strokeLinejoin="miter"
        />
      )}
    </svg>
  );
}


type AncestorLine = {
  parentId: string;
  startX: number;
  startY: number;
  midY: number;
  targetX: number;
  targetY: number;
};

/** Connect only recorded parents to their child, never the married household. */
function ExplicitAncestorConnector({
  childId,
  parentIds,
}: {
  childId: string;
  parentIds: string[];
}) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [lines, setLines] = useState<AncestorLine[]>([]);
  const key = parentIds.join('|');

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const wrapper = svg?.parentElement;
    if (!svg || !wrapper) return;
    const resizeObserver = new ResizeObserver(() => update());
    const findCard = (id: string) => Array.from(
      wrapper.querySelectorAll<HTMLElement>('[data-lineage-person]')
    ).find((element) => element.dataset.lineagePerson === id);

    const update = () => {
      const child = findCard(childId);
      const wrapperRect = wrapper.getBoundingClientRect();
      if (!child || !wrapper.offsetWidth || !wrapper.offsetHeight || !wrapperRect.width || !wrapperRect.height) return;
      const scaleX = wrapperRect.width / wrapper.offsetWidth;
      const scaleY = wrapperRect.height / wrapper.offsetHeight;
      if (!scaleX || !scaleY) return;
      const childRect = child.getBoundingClientRect();
      const targetX = (childRect.left - wrapperRect.left + childRect.width / 2) / scaleX;
      const targetY = (childRect.top - wrapperRect.top) / scaleY;
      resizeObserver.observe(child);
      const recordedParentIds = key.split('|').filter(Boolean);
      const drawnCouples = new Set<HTMLElement>();
      const next: AncestorLine[] = recordedParentIds.flatMap((parentId) => {
        const parent = findCard(parentId);
        if (!parent) return [];
        resizeObserver.observe(parent);

        // Both cards can be visually grouped as one marriage. Only attach
        // the child's line to that group's base when BOTH people have
        // explicit parent-child links to this child. Marriage alone never
        // qualifies somebody to be a parent or draws a shared lineage line.
        const couple = parent.closest<HTMLElement>('[data-primary-couple]');
        const recordedParentsInCouple = couple
          ? recordedParentIds.filter((id) => {
              const other = findCard(id);
              return other?.closest('[data-primary-couple]') === couple;
            })
          : [];
        const useCoupleConnector = Boolean(couple && recordedParentsInCouple.length >= 2);
        if (couple && useCoupleConnector) {
          if (drawnCouples.has(couple)) return [];
          drawnCouples.add(couple);
          resizeObserver.observe(couple);
        }

        const source = useCoupleConnector ? couple! : parent;
        const parentRect = source.getBoundingClientRect();
        const startX = (parentRect.left - wrapperRect.left + parentRect.width / 2) / scaleX;
        const startY = (parentRect.bottom - wrapperRect.top) / scaleY;
        if (startY >= targetY) return [];
        return [{
          parentId,
          startX,
          startY,
          midY: startY + Math.min(20, (targetY - startY) / 2),
          targetX,
          targetY,
        }];
      });
      setLines((current) => {
        if (current.length === next.length && current.every((line, index) =>
          line.parentId === next[index].parentId &&
          Math.abs(line.startX - next[index].startX) < 0.25 &&
          Math.abs(line.startY - next[index].startY) < 0.25 &&
          Math.abs(line.midY - next[index].midY) < 0.25 &&
          Math.abs(line.targetX - next[index].targetX) < 0.25 &&
          Math.abs(line.targetY - next[index].targetY) < 0.25
        )) return current;
        return next;
      });
    };

    const mutationObserver = new MutationObserver(update);
    mutationObserver.observe(wrapper, { childList: true, subtree: true });
    resizeObserver.observe(wrapper);
    update();
    window.addEventListener('resize', update);
    return () => {
      mutationObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('resize', update);
    };
  }, [childId, key]);

  return (
    <svg
      ref={svgRef}
      className="pointer-events-none absolute inset-0 z-0 h-full w-full overflow-visible"
      aria-hidden="true"
    >
      {lines.map((line) => (
        <path
          key={line.parentId}
          d={`M ${line.startX} ${line.startY} V ${line.midY} H ${line.targetX} V ${line.targetY}`}
          stroke="#8eafa4"
          strokeWidth="1.5"
          strokeLinejoin="round"
          fill="none"
        />
      ))}
    </svg>
  );
}

/**
 * Display ancestors outside the root-down descendant hierarchy using the
 * exact same interactive card as every other family member. Ancestors can
 * therefore open profiles, edit details and add new relationships.
 */
function MissingAncestors({
  person,
  ...nodeProps
}: { person: TreeNodeType } & Omit<TreeNodeProps, 'node' | 'isRoot'>) {
  if (!person.parents?.length) return null;

  // Both explicit parents can also be married to each other. Keep both parent
  // relationships in the data, but show their shared household once rather
  // than drawing the same two people twice as separate ancestor cards.
  const parentIds = new Set(person.parents.map((parent) => parent.id));
  const representedAsSpouse = new Set<string>();
  // When both recorded parents are married to one another, use the parent
  // with the fuller marriage history as the household anchor. This keeps
  // Grandpa's three marriages accessible even if 3rd Wife is returned first.
  const parentCandidates = [...person.parents].sort((first, second) =>
    (second.spouses?.length ?? (second.spouse ? 1 : 0)) -
    (first.spouses?.length ?? (first.spouse ? 1 : 0))
  );
  const visibleParents = parentCandidates.filter((parent) => {
    if (representedAsSpouse.has(parent.id)) return false;
    for (const spouse of parent.spouses ?? (parent.spouse ? [parent.spouse] : [])) {
      if (parentIds.has(spouse.id)) representedAsSpouse.add(spouse.id);
    }
    return true;
  });

  return (
    <div className="flex flex-col items-center" aria-label={`Parents of ${person.name}`}>
      {nodeProps.level >= 0 && (
        <span className="mb-3 rounded-full border border-[#c6ddd3] bg-[#f2f9f5] px-3 py-1 font-sans text-xs font-medium text-[#14564f]">
          {person.firstName}&apos;s ancestors
        </span>
      )}
      <div className="flex items-end gap-4">
        {visibleParents.map((parent) => (
          <TreeNode
            key={parent.id}
            {...nodeProps}
            node={parent}
            level={nodeProps.level - 1}
          />
        ))}
      </div>
      <span className="h-7 w-px" aria-hidden />
    </div>
  );
}

export function TreeNode({
  node,
  onNodeClick,
  onAddChild,
  onAddSpouse,
  onAddParent,
  onSetRoot,
  rootPersonId,
  onViewBirthFamily,
  expandedNodes,
  toggleExpanded,
  level,
  isRoot = false,
  readOnly = false,
  exportMode = false,
  exportFields,
  maxLevels,
  ancestryMode = 'all',
  primaryCoupleId,
  onOpenSpouseAncestry,
  onExploreFamilyBranches,
}: TreeNodeProps) {
  const treeView = useTreeViewOptional();
  const [branchMenuFor, setBranchMenuFor] = useState<string | null>(null);
  const [collateralOpen, setCollateralOpen] = useState<boolean | null>(null);
  const [collapsedMarriageIds, setCollapsedMarriageIds] = useState<Set<string>>(new Set());
  const [showAllMarriageChildrenIds, setShowAllMarriageChildrenIds] = useState<Set<string>>(new Set());

  const exportLevelOk = typeof maxLevels !== 'number' || level + 1 < maxLevels;
  const hasChildren = Boolean(node.children?.length) && (!exportMode || exportLevelOk);
  const isExpanded = exportMode ? true : expandedNodes.has(node.id);
  const effectiveReadOnly = exportMode || readOnly;
  const showPhoto = exportMode ? exportFields?.photo !== false : true;
  const showDates = exportMode ? exportFields?.dates === true : true;
  const effectiveRootPersonId = rootPersonId ?? (isRoot ? node.id : undefined);

  const defaultSetRoot = !effectiveReadOnly
    ? async (personId: string) => {
        const people = [node, ...(node.spouses || (node.spouse ? [node.spouse] : []))];
        const candidate = people.find((person) => person.id === personId);
        const candidateName = candidate ? `${candidate.firstName} ${candidate.lastName}` : 'this person';
        if (!window.confirm(`Set ${candidateName} as the root person for this family tree?`)) return;

        try {
          const response = await fetch('/api/family/root', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ personId }),
          });
          const result = await response.json();
          if (!result.success) {
            window.alert(result.error || 'Failed to set the family root.');
            return;
          }

          const url = new URL(window.location.href);
          if (url.pathname.startsWith('/tree')) {
            url.searchParams.set('rootId', personId);
            window.location.assign(url.toString());
          } else {
            window.location.reload();
          }
        } catch (error) {
          console.error('Failed to set family root', error);
          window.alert('Failed to set the family root. Please try again.');
        }
      }
    : undefined;

  const effectiveSetRoot = onSetRoot ?? defaultSetRoot;
  const allSpouses = node.spouses || (node.spouse ? [node.spouse] : []);
  const hasMultipleSpouses = allSpouses.length > 1;
  // Main descendants of a multi-marriage ancestor must not use the generic
  // household child row. It mixes children from every recorded marriage.
  const groupedDescendantsView = !exportMode && ancestryMode === 'primary' &&
    Boolean(onExploreFamilyBranches) && hasMultipleSpouses && hasChildren;
  const familyGroups = groupedDescendantsView
    ? getFamilyBranchGroups(indexFamilyTree(node), node.id, effectiveRootPersonId ?? node.id)
    : null;
  const compactMarriageView = !exportMode && ancestryMode === 'primary' &&
    Boolean(onExploreFamilyBranches) && hasMultipleSpouses && !groupedDescendantsView;
  const collateralChildren = node.collateralChildren ?? [];
  // A couple of newly added siblings should be visible immediately. Large
  // extended branches stay compact until the visitor chooses to expand them.
  const showCollateralChildren = exportMode ||
    (collateralOpen ?? (collateralChildren.length <= 3));

  const maleSpouseIndex = node.gender === 'MALE'
    ? -1
    : allSpouses.findIndex((spouse) => spouse.gender === 'MALE');

  const visualAnchor: TreeNodeType | SpouseNode =
    maleSpouseIndex >= 0 ? allSpouses[maleSpouseIndex] : node;

  const visualPartners: VisualPartner[] = visualAnchor.id === node.id
    ? allSpouses.map((spouse, index) => ({
        person: spouse,
        spouseCard: true,
        marriageOrder:
          'marriageOrder' in spouse && typeof spouse.marriageOrder === 'number'
            ? spouse.marriageOrder
            : index + 1,
      }))
    : [
        {
          person: node,
          spouseCard: true,
          marriageOrder:
            'marriageOrder' in visualAnchor && typeof visualAnchor.marriageOrder === 'number'
              ? visualAnchor.marriageOrder
              : 1,
        },
        ...allSpouses
          .filter((spouse) => spouse.id !== visualAnchor.id)
          .map((spouse, index) => ({
            person: spouse,
            spouseCard: true,
            marriageOrder:
              'marriageOrder' in spouse && typeof spouse.marriageOrder === 'number'
                ? spouse.marriageOrder
                : index + 2,
          })),
      ];

  const compactPartners = compactMarriageView
    ? visualPartners.filter(({ person }) => node.lineageChild?.parentIds.includes(person.id))
    : visualPartners;

  const runAction = (action: ((id: string) => void) | undefined, personId: string) => {
    setBranchMenuFor(null);
    action?.(personId);
  };

  const PersonCard = ({
    person,
    spouse = false,
    marriageOrder,
    totalSpouses,
  }: {
    person: TreeNodeType | SpouseNode;
    spouse?: boolean;
    marriageOrder?: number;
    totalSpouses?: number;
  }) => {
    const menuOpen = branchMenuFor === person.id;
    const personIsRoot = effectiveRootPersonId === person.id;
    const birthYear = person.attributes?.birthYear;
    const deathYear = person.attributes?.deathYear;
    const maidenName = spouse && person.attributes?.maidenName && person.attributes.maidenName !== person.lastName
      ? person.attributes.maidenName
      : null;
    const marriageLabel = marriageOrder && totalSpouses && totalSpouses > 1
      ? `${marriageOrder}${marriageOrder === 1 ? 'st' : marriageOrder === 2 ? 'nd' : marriageOrder === 3 ? 'rd' : 'th'}`
      : null;

    const openQuickView = () => {
      if (treeView?.consumeIfSuppressClick()) return;
      onNodeClick(person);
    };

    return (
      <div className="relative" data-lineage-person={person.id}>
        <div
          role="button"
          tabIndex={0}
          data-clickable="true"
          onClick={(event) => {
            event.stopPropagation();
            openQuickView();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              openQuickView();
            }
          }}
          className={clsx(
            'relative flex min-h-[126px] min-w-[232px] cursor-pointer items-center gap-3.5 rounded-xl border bg-white px-4 py-3.5 text-left shadow-[0_10px_26px_-18px_rgba(20,86,79,0.30)] transition-all duration-200',
            'hover:-translate-y-0.5 hover:border-[#14635b] hover:shadow-[0_12px_28px_-18px_rgba(20,86,79,0.40)]',
            personIsRoot ? 'border-maroon-500/70 ring-1 ring-maroon-500/10' : 'border-[#d5e3dc]'
          )}
        >
          {personIsRoot && (
            <span className="absolute -top-2.5 left-4 rounded-md bg-maroon-500 px-3 py-1 text-[8px] font-bold uppercase tracking-[0.08em] text-white shadow-sm">
              Tree origin
            </span>
          )}

          {person.isVerified === false && !exportMode && (
            <span
              className="absolute -left-1.5 -top-1.5 grid h-4 w-4 place-items-center rounded-full bg-[#fffdf9] text-amber-600 ring-1 ring-amber-300"
              title="Recently added — pending review"
              aria-label="Recently added"
            >
              <AlertCircle className="h-3 w-3" />
            </span>
          )}

          {spouse && marriageLabel && (
            <span className="absolute -right-2 -top-2 rounded-full bg-[#b68862] px-1.5 py-0.5 text-[8px] font-bold text-white">
              {marriageLabel}
            </span>
          )}

          {showPhoto && (
            <div className="relative shrink-0">
              <Avatar
                src={person.profileImage}
                name={person.name}
                size="lg"
                className="ring-[3px] ring-[#e7f3ef] shadow-sm"
              />
              {!exportMode && (
                <span
                  className={clsx(
                    'absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-[#fffefa]',
                    person.isLiving ? 'bg-emerald-500' : 'bg-[#9d958f]'
                  )}
                  title={person.isLiving ? 'Living' : 'Deceased'}
                />
              )}
            </div>
          )}

          <div className="min-w-0 flex-1">
            {exportMode ? (
              <>
                <p className="font-serif text-[17px] font-semibold leading-tight text-[#382a24]">{person.firstName}</p>
                <p className="mt-0.5 font-serif text-[15px] text-[#52615c]">{person.lastName}</p>
              </>
            ) : (
              <Link
                href={`/person/${person.id}`}
                data-clickable="true"
                onClick={(event) => {
                  event.stopPropagation();
                  if (treeView?.consumeIfSuppressClick()) event.preventDefault();
                }}
                className="group/name block rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-maroon-400"
                title={`View ${person.firstName} ${person.lastName}'s profile`}
              >
                <p className="font-serif text-[17px] font-semibold leading-tight text-[#382a24] underline-offset-2 group-hover/name:text-maroon-700 group-hover/name:underline">{person.firstName}</p>
                <p className="mt-0.5 font-serif text-[15px] text-[#52615c] underline-offset-2 group-hover/name:text-maroon-700 group-hover/name:underline">{person.lastName}</p>
              </Link>
            )}
            {showDates && birthYear && (
              <p className="mt-2 text-xs text-[#52615c]">
                {birthYear}{deathYear ? ` – ${deathYear}` : ' –'}
              </p>
            )}
            {spouse && 'marriageDate' in person && person.marriageDate && (
              <p className="mt-0.5 text-[11px] text-[#52615c]">m. {new Date(person.marriageDate).getFullYear()}</p>
            )}
            {maidenName && (
              <p className="mt-1 truncate text-[11px] italic text-[#52615c]">née {maidenName}</p>
            )}
            {exportMode && exportFields?.occupation && person.attributes?.occupation && (
              <p className="mt-1 text-[11px] italic text-[#52615c]">{person.attributes.occupation}</p>
            )}
          </div>
        </div>

        {!effectiveReadOnly && (onAddChild || onAddSpouse || onAddParent || effectiveSetRoot) && (
          <div className="absolute -bottom-3 -right-3 z-40" data-clickable="true">
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setBranchMenuFor((current) => current === person.id ? null : person.id);
              }}
              className="grid h-8 w-8 place-items-center rounded-full border-2 border-[#fffdf9] bg-maroon-500 text-white shadow-md transition hover:bg-maroon-600"
              aria-label={`Add or manage a family branch from ${person.firstName}`}
              title="Family branch actions"
            >
              <Plus className="h-4 w-4" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 top-10 z-50 w-44 overflow-hidden rounded-xl border border-[#dfd2c6] bg-[#fffdf9] p-1.5 shadow-xl">
                {onAddChild && (
                  <BranchAction icon={<UserPlus className="h-3.5 w-3.5" />} label="Add or link child" onClick={() => runAction(onAddChild, person.id)} />
                )}
                {onAddSpouse && (
                  <BranchAction icon={<Heart className="h-3.5 w-3.5" />} label="Add spouse" onClick={() => runAction(onAddSpouse, person.id)} />
                )}
                {onAddParent && (
                  <BranchAction icon={<Users className="h-3.5 w-3.5" />} label="Add or link parent" onClick={() => runAction(onAddParent, person.id)} />
                )}
                {effectiveSetRoot && effectiveRootPersonId !== person.id && (
                  <>
                    <div className="my-1 h-px bg-[#eee4dc]" />
                    <BranchAction icon={<Crown className="h-3.5 w-3.5" />} label="Set as family root" onClick={() => runAction(effectiveSetRoot, person.id)} />
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const ancestorProps = {
    onNodeClick,
    onAddChild,
    onAddSpouse,
    onAddParent,
    onSetRoot: effectiveSetRoot,
    rootPersonId: effectiveRootPersonId,
    onViewBirthFamily,
    expandedNodes,
    toggleExpanded,
    level,
    readOnly,
    exportMode,
    exportFields,
    maxLevels,
    ancestryMode,
    primaryCoupleId,
    onOpenSpouseAncestry,
    onExploreFamilyBranches,
  };

  // In-law ancestors remain in the tree data but are available on demand
  // rather than inserted above every married-in partner in the primary view.
  const ancestryFor = (person: TreeNodeType | SpouseNode) => {
    const collapsed = !exportMode && Boolean(onOpenSpouseAncestry) &&
      shouldCollapseSpouseAncestors(person, node.id, primaryCoupleId, ancestryMode);

    if (collapsed) {
      return (
        <button
          type="button"
          data-clickable="true"
          onClick={(event) => {
            event.stopPropagation();
            onOpenSpouseAncestry?.(person);
          }}
          className="mb-2 inline-flex min-h-8 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#b5d6c8] bg-[#eef7f2] px-3 py-1 text-[11px] font-medium text-[#14564f] transition hover:border-[#14635b] hover:bg-[#dbefe4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
          aria-label={`View ${person.firstName} ${person.lastName}'s ancestral family`}
          title={`View ${person.lastName} family ancestry`}
        >
          <Users className="h-3.5 w-3.5" aria-hidden />
          View {person.lastName} ancestry
          <ChevronRight className="h-3 w-3" aria-hidden />
        </button>
      );
    }

    return <MissingAncestors person={person} {...ancestorProps} />;
  };

  const toggleMarriageGroup = (id: string) => {
    setCollapsedMarriageIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleMarriageChildren = (id: string) => {
    setShowAllMarriageChildrenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Reuse the normal interactive person cards and descendant expansion. The
  // difference is which family unit contains them, not how profiles work.
  const renderMarriageChildren = (children: TreeNodeType[]) => (
    <div className="flex flex-col items-center gap-4">
      {children.map((child) => (
        <div key={child.id} className="flex flex-col items-center">
          <span className="h-4 w-px bg-[#8eafa4]" aria-hidden="true" />
          <TreeNode
            node={child}
            onNodeClick={onNodeClick}
            onAddChild={onAddChild}
            onAddSpouse={onAddSpouse}
            onAddParent={onAddParent}
            onSetRoot={effectiveSetRoot}
            rootPersonId={effectiveRootPersonId}
            onViewBirthFamily={onViewBirthFamily}
            ancestryMode={ancestryMode}
            primaryCoupleId={primaryCoupleId}
            onOpenSpouseAncestry={onOpenSpouseAncestry}
            onExploreFamilyBranches={onExploreFamilyBranches}
            expandedNodes={expandedNodes}
            toggleExpanded={toggleExpanded}
            level={level + 1}
            readOnly={readOnly}
            exportMode={exportMode}
            exportFields={exportFields}
            maxLevels={maxLevels}
          />
        </div>
      ))}
    </div>
  );

  return (
    <div className="group/tree flex flex-col items-center">
      {groupedDescendantsView ? (
        <div className="relative flex flex-col items-center">
          {ancestryFor(node)}
          <PersonCard person={node} />
        </div>
      ) : compactMarriageView ? (
        <div className="relative flex flex-col items-center">
          {visualAnchor.parents?.length && !(
            !exportMode && onOpenSpouseAncestry &&
            shouldCollapseSpouseAncestors(visualAnchor, node.id, primaryCoupleId, ancestryMode)
          ) && (
            <ExplicitAncestorConnector
              childId={visualAnchor.id}
              parentIds={visualAnchor.parents.map((parent) => parent.id)}
            />
          )}
          {ancestryFor(visualAnchor)}

          <div
            data-primary-couple="true"
            role="group"
            aria-label={`Family of ${visualAnchor.name}: the marriage on the selected family line`}
            className="relative z-10 mt-12 rounded-2xl border border-[#c7dcd1] bg-[#f9fcfa] px-4 py-4 shadow-[0_8px_25px_-20px_rgba(20,86,79,0.5)]"
          >
            <button
              type="button"
              data-clickable="true"
              onClick={(event) => {
                event.stopPropagation();
                onExploreFamilyBranches?.(node.id);
              }}
              className="absolute -top-11 right-0 inline-flex min-h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-[#b4d3c5] bg-[#e7f3ef] px-3 py-1.5 text-xs font-semibold text-[#14564f] transition hover:border-[#14635b] hover:bg-[#d8eee2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
              aria-label={`Explore all ${allSpouses.length} family branches of ${node.firstName}`}
            >
              <GitBranch className="h-4 w-4" aria-hidden />
              Explore all {allSpouses.length} family branches
              <ChevronRight className="h-4 w-4" aria-hidden />
            </button>

            <div className="flex items-center gap-3">
              <PersonCard person={visualAnchor} />
              {compactPartners.map(({ person, spouseCard, marriageOrder }, index) => (
                <div key={person.id} className="flex items-center gap-3">
                  <div className="flex items-center" aria-label={`Marriage ${marriageOrder ?? index + 1}`}>
                    <span className="h-px w-4 bg-[#c99b43]" aria-hidden />
                    <span className="mx-1.5 flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#e4ca91] bg-[#fff8e8] px-2.5 py-1 text-[11px] font-semibold text-[#651a1a]">
                      <Heart className="h-3.5 w-3.5" fill="currentColor" aria-hidden />
                      {marriageOrder === 1 ? '1st' : marriageOrder === 2 ? '2nd' : marriageOrder === 3 ? '3rd' : `${marriageOrder ?? index + 1}th`} marriage
                    </span>
                    <span className="h-px w-4 bg-[#c99b43]" aria-hidden />
                  </div>
                  <div className="relative flex flex-col items-center">
                    {ancestryFor(person)}
                    <PersonCard
                      person={person}
                      spouse={spouseCard}
                      marriageOrder={marriageOrder}
                      totalSpouses={allSpouses.length}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-end gap-4">
          <div className="relative flex flex-col items-center">
            {visualAnchor.parents?.length && !(
              !exportMode && onOpenSpouseAncestry &&
              shouldCollapseSpouseAncestors(visualAnchor, node.id, primaryCoupleId, ancestryMode)
            ) && (
              <ExplicitAncestorConnector
                childId={visualAnchor.id}
                parentIds={visualAnchor.parents.map((parent) => parent.id)}
              />
            )}
            {ancestryFor(visualAnchor)}
            <PersonCard person={visualAnchor} />
          </div>

          {compactPartners.map(({ person, spouseCard, marriageOrder }, index) => (
            <div key={person.id} className="flex items-end">
              <div className="mb-[49px] flex items-center" aria-label="Spouse relationship">
                <span className="h-px w-6 bg-[#c99b43]" aria-hidden />
                <span className="mx-2 flex items-center gap-1.5 rounded-full border border-[#e4ca91] bg-[#fff8e8] px-2.5 py-1 text-[#651a1a]">
                  <Heart className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true" />
                  <span className="text-[11px] font-semibold">Spouses</span>
                  {hasMultipleSpouses && <span className="sr-only">Marriage {index + 1}</span>}
                </span>
                <span className="h-px w-6 bg-[#c99b43]" aria-hidden />
              </div>
              <div className="relative flex flex-col items-center">
                {person.parents?.length && !(
                  !exportMode && onOpenSpouseAncestry &&
                  shouldCollapseSpouseAncestors(person, node.id, primaryCoupleId, ancestryMode)
                ) && (
                  <ExplicitAncestorConnector
                    childId={person.id}
                    parentIds={person.parents.map((parent) => parent.id)}
                  />
                )}
                {ancestryFor(person)}
                <PersonCard
                  person={person}
                  spouse={spouseCard}
                  marriageOrder={marriageOrder}
                  totalSpouses={allSpouses.length}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {!compactMarriageView && !groupedDescendantsView && !exportMode && onExploreFamilyBranches &&
        (allSpouses.length > 1 || collateralChildren.length > 0) && (
          <button
            type="button"
            data-clickable="true"
            onClick={(event) => {
              event.stopPropagation();
              onExploreFamilyBranches(node.id);
            }}
            className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#b4d3c5] bg-[#e7f3ef] px-4 py-2 text-xs font-semibold text-[#14564f] transition hover:border-[#14635b] hover:bg-[#d8eee2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
            aria-label={`Explore ${node.firstName}'s marriage-specific family branches`}
          >
            <GitBranch className="h-4 w-4" aria-hidden />
            Explore family branches
            <span className="rounded-full bg-white px-2 py-0.5 text-[11px]">
              {allSpouses.length} marriages
            </span>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </button>
        )}

      {collateralChildren.length > 0 && (!onExploreFamilyBranches || exportMode) && (
        <div className="mt-4 flex min-w-[235px] max-w-[min(90vw,960px)] flex-col items-center rounded-xl border border-dashed border-[#bad7ca] bg-[#f8fcfa] px-3 py-3 shadow-sm">
          {!exportMode && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setCollateralOpen((current) => !(current ?? (collateralChildren.length <= 3)));
              }}
              aria-expanded={showCollateralChildren}
              aria-controls={`other-children-${node.id}`}
              className="flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs font-semibold text-[#14564f] transition hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#14635b]"
            >
              <Users className="h-4 w-4" aria-hidden />
              Other children in this family branch ({collateralChildren.length})
              {showCollateralChildren
                ? <ChevronDown className="h-4 w-4" aria-hidden />
                : <ChevronRight className="h-4 w-4" aria-hidden />}
            </button>
          )}
          {showCollateralChildren && (
            <div id={`other-children-${node.id}`} className="mt-2 flex w-full flex-col gap-3">
              <p className="text-center text-[11px] leading-5 text-[#52615c]">
                These children are linked to a recorded parent in this household.
                Marriage does not automatically establish parentage.
              </p>
              <div className="flex flex-wrap items-start justify-center gap-5">
                {collateralChildren.map((child) => {
                  const recordedParents = [node, ...allSpouses].filter((parent) =>
                    child.parentIds?.includes(parent.id)
                  );
                  return (
                    <div key={child.id} className="flex flex-col items-center gap-2">
                      <TreeNode
                        node={child}
                        onNodeClick={onNodeClick}
                        onAddChild={onAddChild}
                        onAddSpouse={onAddSpouse}
                        onAddParent={onAddParent}
                        onSetRoot={effectiveSetRoot}
                        rootPersonId={effectiveRootPersonId}
                        onViewBirthFamily={onViewBirthFamily}
                        ancestryMode={ancestryMode}
                        primaryCoupleId={primaryCoupleId}
                        onOpenSpouseAncestry={onOpenSpouseAncestry}
                        onExploreFamilyBranches={onExploreFamilyBranches}
                        expandedNodes={expandedNodes}
                        toggleExpanded={toggleExpanded}
                        level={level + 1}
                        readOnly={readOnly}
                        exportMode={exportMode}
                        exportFields={exportFields}
                        maxLevels={maxLevels}
                      />
                      <p className="max-w-[250px] text-center text-[11px] leading-4 text-[#52615c]">
                        {recordedParents.length > 0
                          ? `Recorded parent${recordedParents.length > 1 ? 's' : ''}: ${recordedParents.map((parent) => parent.name).join(', ')}`
                          : 'Parent relationship recorded elsewhere'}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {hasChildren && (
        <div className="flex flex-col items-center">
          <div className="relative h-10 w-10">
            <span className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-[#8eafa4]" aria-hidden />
            {!exportMode && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  toggleExpanded(node.id);
                }}
                className="absolute left-1/2 top-1/2 ml-2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full border border-[#bed8ce] bg-white text-[#14564f] shadow-sm opacity-80 transition hover:border-[#14635b] hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#14635b]"
                aria-expanded={isExpanded}
                aria-label={isExpanded ? `Collapse ${node.firstName}'s descendants` : `Expand ${node.firstName}'s descendants`}
                title={isExpanded ? 'Collapse branch' : 'Expand branch'}
              >
                {isExpanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>

          {isExpanded && familyGroups ? (
            <div
              className="flex w-full max-w-[1200px] flex-col items-center gap-5 px-3 pb-6"
              aria-label={`Marriage-specific descendants of ${node.name}`}
            >
              <p className="rounded-full bg-[#e7f3ef] px-3 py-1.5 text-xs font-semibold text-[#14564f]">
                {allSpouses.length} recorded marriages · {familyGroups.totalChildren} children
              </p>
              <div className="flex flex-wrap items-start justify-center gap-5">
                {familyGroups.units.map((unit, index) => {
                  const count = unit.children.length + unit.spouseOnlyChildren.length;
                  const collapsed = collapsedMarriageIds.has(unit.id);
                  const showAll = showAllMarriageChildrenIds.has(unit.id);
                  const visibleJointChildren = showAll ? unit.children : unit.children.slice(0, 2);
                  const visibleSpouseOnly = showAll
                    ? unit.spouseOnlyChildren
                    : unit.spouseOnlyChildren.slice(0, Math.max(0, 2 - visibleJointChildren.length));
                  const ordinal = index + 1;
                  const ordinalLabel = ordinal === 1 ? '1st' : ordinal === 2 ? '2nd' :
                    ordinal === 3 ? '3rd' : `${ordinal}th`;

                  return (
                    <section
                      key={unit.id}
                      className="flex w-[280px] shrink-0 flex-col items-center gap-3 rounded-2xl border border-[#cfe1d8] bg-[#f9fcfa] p-4 shadow-[0_8px_22px_-20px_rgba(20,86,79,0.35)]"
                      aria-label={`${node.firstName} and ${unit.spouse.name}: ${ordinalLabel} marriage`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#651a1a]">
                          <Heart className="h-3.5 w-3.5 text-[#aa822f]" aria-hidden="true" />
                          {ordinalLabel} marriage
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleMarriageGroup(unit.id)}
                          aria-expanded={!collapsed}
                          aria-controls={`marriage-children-${node.id}-${index}`}
                          className="flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                        >
                          {count} {count === 1 ? 'child' : 'children'}
                          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                      </div>
                      <p className="text-center text-[11px] leading-4 text-[#52615c]">
                        {node.firstName} + {unit.spouse.name}
                      </p>
                      <PersonCard
                        person={unit.spouse}
                        spouse={true}
                        marriageOrder={ordinal}
                        totalSpouses={allSpouses.length}
                      />

                      {!collapsed && (
                        <div id={`marriage-children-${node.id}-${index}`} className="flex w-full flex-col items-center gap-3">
                          {unit.children.length > 0 ? (
                            <>
                              <p className="w-full border-t border-[#d3e4dc] pt-3 text-center text-[11px] font-medium text-[#14564f]">
                                Children of {node.firstName} + {unit.spouse.firstName}
                              </p>
                              {renderMarriageChildren(visibleJointChildren)}
                            </>
                          ) : (
                            <p className="w-full rounded-lg bg-white px-3 py-3 text-center text-xs text-[#52615c]">
                              No children recorded with both parents yet
                            </p>
                          )}

                          {unit.spouseOnlyChildren.length > 0 && (
                            <div className="flex w-full flex-col items-center gap-2 border-t border-dashed border-[#d3e4dc] pt-3">
                              <p className="text-center text-[11px] leading-4 text-[#52615c]">
                                Children linked to {unit.spouse.firstName} only · no parentage inferred
                              </p>
                              {renderMarriageChildren(visibleSpouseOnly)}
                            </div>
                          )}

                          {count > 2 && (
                            <button
                              type="button"
                              onClick={() => toggleMarriageChildren(unit.id)}
                              aria-expanded={showAll}
                              className="min-h-9 w-full rounded-lg border border-[#b7d5c8] bg-white px-3 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
                            >
                              {showAll ? 'Show fewer children' : `Show all ${count} children`}
                            </button>
                          )}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>

              {familyGroups.otherChildren.length > 0 && (
                <section className="flex w-full max-w-[600px] flex-col items-center gap-3 rounded-xl border border-dashed border-[#cfe1d8] bg-white p-4" aria-label="Children with no recorded spouse as parent">
                  <h3 className="text-xs font-semibold text-[#14564f]">Other recorded children of {node.firstName}</h3>
                  <p className="text-center text-[11px] leading-5 text-[#52615c]">
                    No second parent is linked to one of the marriages above.
                  </p>
                  {renderMarriageChildren(
                    showAllMarriageChildrenIds.has(`other:${node.id}`)
                      ? familyGroups.otherChildren
                      : familyGroups.otherChildren.slice(0, 2)
                  )}
                  {familyGroups.otherChildren.length > 2 && (
                    <button
                      type="button"
                      onClick={() => toggleMarriageChildren(`other:${node.id}`)}
                      aria-expanded={showAllMarriageChildrenIds.has(`other:${node.id}`)}
                      className="min-h-9 rounded-lg border border-[#b7d5c8] px-4 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef]"
                    >
                      {showAllMarriageChildrenIds.has(`other:${node.id}`)
                        ? 'Show fewer children'
                        : `Show all ${familyGroups.otherChildren.length} children`}
                    </button>
                  )}
                </section>
              )}

              <button
                type="button"
                onClick={() => onExploreFamilyBranches?.(node.id)}
                className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#b7d5c8] bg-white px-4 text-xs font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#14635b]"
              >
                <GitBranch className="h-4 w-4" aria-hidden="true" />
                Explore detailed family branches
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          ) : isExpanded && (
            <div className="flex items-start">
              {node.children!.map((child, index) => {
                const childCount = node.children!.length;
                return (
                  <div key={child.id} className="relative flex flex-col items-center px-5">
                    {childCount > 1 && index > 0 && (
                      <span className="absolute left-0 top-0 h-px w-1/2 bg-[#8eafa4]" aria-hidden />
                    )}
                    {childCount > 1 && index < childCount - 1 && (
                      <span className="absolute right-0 top-0 h-px w-1/2 bg-[#8eafa4]" aria-hidden />
                    )}

                    <ChildLineageConnector personId={child.id} />
                    <span className="h-7 w-px shrink-0" aria-hidden />

                    <div className="relative z-10">
                      <TreeNode
                        node={child}
                        onNodeClick={onNodeClick}
                        onAddChild={onAddChild}
                        onAddSpouse={onAddSpouse}
                        onAddParent={onAddParent}
                        onSetRoot={effectiveSetRoot}
                        rootPersonId={effectiveRootPersonId}
                        onViewBirthFamily={onViewBirthFamily}
                        ancestryMode={ancestryMode}
                        primaryCoupleId={primaryCoupleId}
                        onOpenSpouseAncestry={onOpenSpouseAncestry}
                        onExploreFamilyBranches={onExploreFamilyBranches}
                        expandedNodes={expandedNodes}
                        toggleExpanded={toggleExpanded}
                        level={level + 1}
                        readOnly={readOnly}
                        exportMode={exportMode}
                        exportFields={exportFields}
                        maxLevels={maxLevels}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function BranchAction({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[#604b40] transition hover:bg-[#f7efe8] hover:text-maroon-700"
    >
      <span className="text-[#9a6b56]">{icon}</span>
      {label}
    </button>
  );
}
