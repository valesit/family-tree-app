'use client';

import { updateTreeUrl } from '@/components/tree/useTreeVisit';
import { useEffect, useMemo, useState } from 'react';
import type { PersonFlat } from '@/lib/tree-utils';

export function usePeopleFilters(all: PersonFlat[]) {
  const initial = useMemo(
    () => new URLSearchParams(typeof window === 'undefined' ? '' : location.search),
    [],
  );
  const [status, setStatus] = useState(
    () => ['Living', 'Deceased'].find((value) => value === initial.get('status')) ?? '',
  );
  const [generation, setGeneration] = useState(() =>
    all.some((p) => String(p.generation) === initial.get('generation')) ? initial.get('generation')! : '',
  );
  const [branch, setBranch] = useState(() =>
    all.some((p) => p.household === initial.get('household')) ? initial.get('household')! : '',
  );
  useEffect(() => {
    updateTreeUrl((params) => {
      for (const [key, value] of Object.entries({ status, generation, household: branch })) {
        if (value) params.set(key, value);
        else params.delete(key);
      }
    });
  }, [status, generation, branch]);
  const people = useMemo(
    () =>
      all.filter(
        (p) =>
          (!status || p.isLiving === (status === 'Living')) &&
          (!generation || String(p.generation) === generation) &&
          (!branch || p.household === branch),
      ),
    [all, status, generation, branch],
  );
  const households = [...new Set(all.flatMap((p) => (p.household ? [p.household] : [])))].sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const generations = [...new Set(all.map((p) => p.generation))].sort((a, b) => a - b);
  const select = 'min-h-11 min-w-0 rounded-lg border border-[#c5d9cf] bg-white px-2 text-sm';
  const count = [status, generation, branch].filter(Boolean).length;
  const controls = (
    <details className="shrink-0 border-b border-slate-200 bg-white px-4 sm:px-6">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-[#14564f]">
        Filters{count > 0 && ' (' + count + ')'}
      </summary>
      <div className="grid grid-cols-2 gap-2 pb-2 sm:grid-cols-4">
        <select
          aria-label="Living status"
          className={select}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Any status</option>
          <option>Living</option>
          <option>Deceased</option>
        </select>
        <select
          aria-label="Generation"
          className={select}
          value={generation}
          onChange={(e) => setGeneration(e.target.value)}
        >
          <option value="">All generations</option>
          {generations.map((n) => (
            <option key={n} value={n}>
              {n < 0 ? -n + ' above root' : 'Generation ' + (n + 1)}
            </option>
          ))}
        </select>
        <select
          aria-label="Household"
          className={select}
          value={branch}
          onChange={(e) => setBranch(e.target.value)}
        >
          <option value="">All households</option>
          {households.map((h) => (
            <option key={h}>{h}</option>
          ))}
        </select>
        <button
          className="min-h-11 text-sm font-semibold text-[#14564f]"
          onClick={() => {
            setStatus('');
            setGeneration('');
            setBranch('');
          }}
        >
          Reset filters
        </button>
      </div>
    </details>
  );
  return { people, controls };
}
