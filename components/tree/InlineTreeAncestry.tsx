'use client';

import type { TreeNode } from '@/types';
import { Avatar } from '@/components/ui';
import type { FamilyIndex } from './family-branches';
import type { TreeNavigation } from './TreeNavigationProvider';
import { undisplayedParents } from './ancestry-visibility';
import { useTreeViewOptional } from './TreeViewContext';

export function InlineTreeAncestry({ person, index, represented, navigation, onProfile, visited = [], label = false }: {
  person: TreeNode; index: FamilyIndex; represented: string[]; navigation: TreeNavigation;
  onProfile: (person: TreeNode) => void; visited?: string[]; label?: boolean;
}) {
  const gesture = useTreeViewOptional();
  const parents = undisplayedParents(index, person, represented, visited);
  const key = [person.id, ...represented.slice().sort(), ...visited].join(':');
  const open = Boolean(navigation.state.ancestry[key]);
  if (!parents.length) return null;
  const nextVisited = [...visited, person.id];
  return <div className="flex flex-col items-center gap-1">
    {open && <div className="flex flex-wrap items-end justify-center gap-3 rounded-xl border border-[#d6e5de] bg-[#f8fcfa] p-3 motion-safe:animate-[tree-ancestry-reveal_350ms_ease-out]">
      {parents.map(parent => <div key={parent.id} className="flex flex-col items-center">
        <InlineTreeAncestry person={parent} index={index} represented={[]} navigation={navigation} onProfile={onProfile} visited={nextVisited} label={label} />
        <button type="button" data-clickable="true" onClick={() => { if (!gesture?.consumeIfSuppressClick()) onProfile(parent); }} className="flex min-h-11 items-center gap-2 rounded-lg border border-[#c7dcd1] bg-white px-3 py-2 text-left text-sm text-[#651a1a]">
          <Avatar src={parent.profileImage} name={parent.name} size="sm" />
          <span>{parent.name}<span className="block text-xs text-[#52615c]">Recorded parent</span></span>
        </button>
        <button type="button" onClick={() => { if (!gesture?.consumeIfSuppressClick()) navigation.enterPerspective([parent.id, person.id]); }} className="min-h-9 text-xs font-medium text-[#14564f] underline">Explore this family</button>
        <span className="h-3 w-px bg-[#8eafa4]" aria-hidden="true" />
      </div>)}
      <span className="basis-full text-center text-xs text-[#52615c]">Recorded parents of {person.name}</span>
    </div>}
    <button type="button" data-clickable="true" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Explore'} ancestors of ${person.name}`} title={open ? 'Collapse ancestry' : 'Explore ancestors'} onClick={() => { if (!gesture?.consumeIfSuppressClick()) navigation.toggleAncestry(key); }} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold text-[#14564f] transition-colors hover:bg-[#e7f3ef] focus-visible:outline-2 focus-visible:outline-[#14635b]">
      <span aria-hidden="true" className="text-base">{open ? '⌄' : '⌃'}</span>{label && (open ? 'Hide ancestors' : 'Explore ancestors')}
    </button>
  </div>;
}
