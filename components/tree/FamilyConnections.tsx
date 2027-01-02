'use client';

import { useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { SessionUser, TreeNode } from '@/types';
import { familyConnections } from '@/lib/kinship';
import { findFamilyLinePath, indexFamilyTree } from './family-branches';
import { ambiguousMatch, householdBetween, searchDetails } from './tree-navigation-utils';

type Props = {
  tree: TreeNode;
  personId: string;
  onVisit: (id: string) => void;
  onTrace?: (path: string[]) => void;
  compareOnly?: boolean;
};
const action =
  'min-h-11 rounded-lg px-3 text-sm font-semibold text-[#14564f] hover:bg-[#e7f3ef] focus-visible:outline-2';
export function FamilyConnections({ tree, personId, onVisit, onTrace, compareOnly }: Props) {
  const { data: session } = useSession();
  const me = (session?.user as SessionUser | undefined)?.linkedPersonId;
  const index = useMemo(() => indexFamilyTree(tree), [tree]);
  const graph = useMemo(() => familyConnections(index.people), [index]);
  const [comparing, setComparing] = useState(false);
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState('');
  const person = index.people.get(personId);
  if (!person) return null;
  const name = (id: string) => index.people.get(id)!.name;
  const rootLink = graph.compare(personId, tree.id);
  const meLink = me && personId !== me ? graph.compare(personId, me) : null;
  const trail = findFamilyLinePath(index, tree.id, personId);
  const household =
    trail && trail.length > 1 && (tree.spouses?.length ?? 0) > 1
      ? householdBetween(index, tree.id, trail[1])?.label
      : null;
  const result = target ? graph.compare(personId, target) : null;
  const groups = [
    ['Parents', graph.direct(personId, 'parent')],
    ['Spouses', graph.direct(personId, 'spouse')],
    ['Former partners', graph.direct(personId, 'former partner')],
    ['Children', graph.direct(personId, 'child')],
  ] as const;
  const choices =
    comparing && !target
      ? [...index.people.values()]
          .filter((p) => p.id !== personId && p.name.toLowerCase().includes(query.trim().toLowerCase()))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [];
  const row = (label: string, entries: { id: string; kind?: string }[]) =>
    !entries.length ? null : entries.length === 1 ? (
      <button
        key={label}
        className="block min-h-11 w-full border-b border-[#dde8e3] text-left text-sm text-[#14564f]"
        onClick={() => onVisit(entries[0].id)}
      >
        <b>{label}</b> · {name(entries[0].id)} {entries[0].kind && ' · ' + entries[0].kind} ›
      </button>
    ) : (
      <details key={label} className="border-b border-[#dde8e3]">
        <summary className="cursor-pointer py-3 text-sm text-[#14564f]">
          <b>
            {label} ({entries.length})
          </b>{' '}
          ·{' '}
          {entries
            .slice(0, 2)
            .map((item) => name(item.id))
            .join(', ')}
          {entries.length > 2 && '…'}
        </summary>
        <div className="flex flex-wrap gap-1 pb-2">
          {entries.map(({ id, kind }) => (
            <button key={id} className={action + ' bg-[#f1f7f4] text-left'} onClick={() => onVisit(id)}>
              {name(id)}
              {kind && <small className="block text-slate-600">{kind}</small>}
            </button>
          ))}
        </div>
      </details>
    );
  return (
    <section aria-label="Family connections" className="space-y-2">
      {!compareOnly && (
        <>
          {rootLink && personId !== tree.id && (
            <p className="font-medium text-[#14564f]">
              {rootLink.label.startsWith('connected')
                ? 'Connection to ' + tree.firstName + ' · ' + rootLink.label
                : rootLink.label[0].toUpperCase() + rootLink.label.slice(1) + ' of ' + tree.name}
              {household && ' · ' + household}
            </p>
          )}
          {meLink && <p className="text-sm text-slate-600">Your connection · {meLink.label}</p>}
        </>
      )}
      <button
        type="button"
        aria-expanded={comparing}
        onClick={() => setComparing(!comparing)}
        className="min-h-11 w-full rounded-lg bg-[#14564f] px-3 py-2 text-sm font-semibold text-white hover:bg-[#0f453e]"
      >
        {comparing ? 'Close comparison' : 'How are we related?'}
      </button>
      {comparing && (
        <div>
          <div className="flex flex-wrap items-center gap-1">
            {me && meLink && (
              <button className={action} onClick={() => setTarget(me)}>
                Related to me
              </button>
            )}
            {tree.id !== personId && (
              <button className={action} onClick={() => setTarget(tree.id)}>
                Compare with {tree.firstName}
              </button>
            )}
            {target && (
              <button
                className={action}
                onClick={() => {
                  setTarget('');
                  setQuery('');
                }}
              >
                Choose another person
              </button>
            )}
          </div>
          {target ? (
            <div aria-live="polite">
              {result ? (
                <div className="mt-2 rounded-xl bg-[#f1f7f4] p-3">
                  <p className="text-sm font-semibold text-[#193f38]">
                    {result.label.startsWith('connected')
                      ? person.firstName + ' and ' + name(target) + ' are ' + result.label + '.'
                      : person.firstName + ' is ' + name(target) + '’s ' + result.label + '.'}
                  </p>
                  <ol aria-label="Relationship path" className="mt-2 border-l-2 border-[#538a76] pl-2">
                    {result.path.map((id, i) => (
                      <li key={id}>
                        <button className={action} onClick={() => onVisit(id)}>
                          {i > 0 && (
                            <span className="mr-2 font-normal text-slate-600">
                              {result.steps[i - 1] === 'parent'
                                ? '↑'
                                : result.steps[i - 1] === 'child'
                                  ? '↓'
                                  : '↔'}{' '}
                              {result.steps[i - 1]} ·{' '}
                            </span>
                          )}
                          {name(id)}
                        </button>
                      </li>
                    ))}
                  </ol>
                  {onTrace && (
                    <button
                      className={action + ' border border-[#9abfb3]'}
                      onClick={() => onTrace(result.path)}
                    >
                      Show path in tree
                    </button>
                  )}
                </div>
              ) : (
                <p className="text-sm">No connection available in this view.</p>
              )}
            </div>
          ) : (
            <>
              <input
                type="search"
                className="min-h-11 w-full rounded-lg border border-[#c5d9cf] px-3 text-base"
                placeholder="Search for a relative"
                aria-label="Compare with"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <div className="max-h-52 overflow-y-auto">
                {choices.slice(0, 50).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setTarget(p.id)}
                    className={action + ' block w-full py-2 text-left'}
                  >
                    {p.name}
                    <span className="block text-xs font-normal text-slate-600">
                      {searchDetails(p, index)}
                      {ambiguousMatch(p, choices, index) && ' · #' + p.id.slice(-6)}
                    </span>
                  </button>
                ))}
                {choices.length > 50 && (
                  <p className="text-sm">Showing 50 matches. Type more of the name to narrow the results.</p>
                )}
                {!choices.length && <p className="py-3 text-sm">No matching relatives.</p>}
              </div>
            </>
          )}
        </div>
      )}
      {!compareOnly && (
        <div>
          {groups.map(([label, ids]) =>
            row(
              label,
              ids.map((id) => ({ id })),
            ),
          )}
          {row('Siblings', graph.siblings(personId))}
        </div>
      )}
    </section>
  );
}
