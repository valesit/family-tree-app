'use client';

import type { FamilyIndex } from './family-branches';
import type { TreeNavigation } from './TreeNavigationProvider';
import { householdBetween, ordinal } from './tree-navigation-utils';

export function TreeBreadcrumb({ index, navigation }: { index: FamilyIndex; navigation: TreeNavigation }) {
  const { path, households } = navigation.state;
  return <nav aria-label="Current family lineage" className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto whitespace-nowrap text-xs text-[#52615c]">
    {path.map((id, i) => {
      const household = i > 0 ? householdBetween(index, path[i - 1], id) : null;
      return <span key={id + ':' + i} className="inline-flex shrink-0 items-center gap-1">
        {i > 0 && <span aria-hidden="true">›</span>}
        {household && <><button type="button" className="min-h-11 rounded-lg px-2 text-[#14564f] hover:bg-[#e7f3ef]" onClick={() => navigation.setHousehold(path[i - 1], household.id, path.slice(0, i))}>{household.label}</button><span aria-hidden="true">›</span></>}
        <button type="button" aria-current={i === path.length - 1 ? 'location' : undefined} onClick={() => navigation.setPath(path.slice(0, i + 1))} className={'min-h-11 rounded-lg px-2 hover:bg-[#e7f3ef] ' + (i === path.length - 1 ? 'font-semibold text-[#651a1a]' : 'text-[#14564f]')}>{index.people.get(id)?.name ?? 'Unavailable'}</button>
      </span>;
    })}
    {(() => {
      const id = path.at(-1);
      const household = id ? households[id] : null;
      if (!id || !household) return null;
      const member = index.people.get(id);
      const pos = (member?.spouses ?? (member?.spouse ? [member.spouse] : [])).findIndex(spouse => household === 'marriage:' + id + ':' + spouse.id);
      return <span className="shrink-0 text-[#14564f]">› {pos >= 0 ? ordinal(pos + 1) + ' household' : 'Other children'}</span>;
    })()}
  </nav>;
}
