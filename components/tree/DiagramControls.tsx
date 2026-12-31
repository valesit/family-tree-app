'use client';

import type { TreeNode } from '@/types';
import type { FamilyIndex } from './family-branches';
import { DIAGRAM_MIN_SCALE } from './tree-viewport';

type Props = {
  root: TreeNode;
  index: FamilyIndex;
  path: string[];
  expanded: Set<string>;
  scale: number;
  overview: boolean;
  focus: (id: string) => void;
  toggle: (id: string) => void;
  zoom: (step: number) => void;
  fit: () => void;
  showOverview: () => void;
};

export function DiagramControls({
  root,
  index,
  path,
  expanded,
  scale,
  overview,
  focus,
  toggle,
  zoom,
  fit,
  showOverview,
}: Props) {
  const person = index.people.get(path.at(-1) ?? '') ?? root;
  const button =
    'min-h-11 shrink-0 rounded-lg px-2 font-semibold text-[#14564f] hover:bg-[#e7f3ef] disabled:opacity-40';
  return (
    <div data-tree-controls className="relative z-10 shrink-0 border-b border-[#c7dcd1] bg-white text-xs">
      <nav
        aria-label="Diagram location"
        className="flex items-center gap-1 overflow-x-auto whitespace-nowrap px-2"
      >
        <button className={button} onClick={() => focus(root.id)}>
          Back to {root.firstName}
        </button>
        {path.slice(1, -1).map((id) => (
          <button key={id} className={button} onClick={() => focus(id)}>
            › {index.people.get(id)?.firstName}
          </button>
        ))}
        <select
          className="min-h-11 min-w-24 max-w-48 flex-1 truncate bg-transparent font-semibold text-[#651a1a]"
          aria-label="Find a person in diagram"
          value={person.id}
          onChange={(e) => focus(e.target.value)}
        >
          {[...index.people.values()]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.attributes?.birthYear ? ' · ' + p.attributes.birthYear : ''}
              </option>
            ))}
        </select>
        {!!person.children?.length && !overview && (
          <button className={button} onClick={() => toggle(person.id)}>
            {expanded.has(person.id) ? 'Hide' : 'Show'} children ({person.children.length})
          </button>
        )}
      </nav>
      <div className="flex items-center gap-1 overflow-x-auto whitespace-nowrap border-t border-[#ebf2ee] px-2">
        <button className={button} disabled={scale <= DIAGRAM_MIN_SCALE} onClick={() => zoom(-0.15)}>
          Zoom out
        </button>
        <span aria-live="polite" className="tabular-nums text-slate-600">
          {Math.round(scale * 100)}%
        </span>
        <button className={button} disabled={scale >= 2} onClick={() => zoom(0.15)}>
          Zoom in
        </button>
        <button className={button} onClick={fit}>
          {overview ? 'Return to branch' : 'Fit branch'}
        </button>
        {!overview && (
          <button className={button} onClick={showOverview}>
            Overview
          </button>
        )}
      </div>
      <div className="bg-[#f3f8f5] px-3 py-1.5 text-[#405c54]">
        {overview ? (
          'Overview · Select a card to read this branch'
        ) : (
          <>
            Drag or pinch · <span className="text-emerald-700">●</span> Living · ○ Deceased
          </>
        )}
      </div>
    </div>
  );
}
