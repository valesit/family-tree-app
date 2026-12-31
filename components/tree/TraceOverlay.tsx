'use client';

import { useLayoutEffect, useRef, useState } from 'react';

// Draw only between visible cards. A hidden relative never creates a shortcut.
export function TraceOverlay({ path }: { path: string[] }) {
  const svg = useRef<SVGSVGElement>(null);
  const [segments, setSegments] = useState<string[]>([]);
  useLayoutEffect(() => {
    const content = svg.current?.parentElement;
    if (!content) return;
    const measure = () => {
      const rect = content.getBoundingClientRect();
      const scale = rect.width / content.offsetWidth;
      if (!scale) return;
      const cards = Array.from(content.querySelectorAll<HTMLElement>('[data-lineage-person]'));
      const boxes = path.map((id) =>
        cards.find((el) => el.dataset.lineagePerson === id)?.getBoundingClientRect(),
      );
      const lines: string[] = [];
      boxes.forEach((a, i) => {
        const b = boxes[i + 1];
        if (!a || !b) return;
        const vertical = Math.abs(a.top - b.top) > a.height / 2;
        const point = (from: DOMRect, to: DOMRect) => {
          const x = vertical ? from.left + from.width / 2 : from.left < to.left ? from.right : from.left;
          const y = vertical ? (from.top < to.top ? from.bottom : from.top) : from.top + from.height / 2;
          return [(x - rect.left) / scale, (y - rect.top) / scale];
        };
        const [x, y] = point(a, b),
          [u, v] = point(b, a);
        lines.push(
          vertical
            ? 'M' + x + ' ' + y + ' V' + (y + v) / 2 + ' H' + u + ' V' + v
            : 'M' + x + ' ' + y + ' L' + u + ' ' + v,
        );
      });
      setSegments(lines);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, [path]);
  return (
    <svg
      ref={svg}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 h-full w-full overflow-visible"
    >
      {segments.map((d, i) => (
        <path key={i} d={d} stroke="#b25c0a" strokeWidth="3" strokeDasharray="6 3" fill="none" />
      ))}
    </svg>
  );
}
