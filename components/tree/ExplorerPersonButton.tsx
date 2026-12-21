'use client';

import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';

/**
 * Keep a single click independent from a double click. The browser dispatches
 * two click events before dblclick, so toggling immediately would undo itself.
 * Keyboard Enter/Space stays immediate; Shift+Enter opens the profile.
 */
export function ExplorerPersonButton({
  name,
  expanded,
  onToggle,
  onProfile,
  className,
  children,
}: {
  name: string;
  expanded: boolean;
  onToggle: () => void;
  onProfile: () => void;
  className: string;
  children: ReactNode;
}) {
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingClick = () => {
    if (clickTimer.current !== null) {
      clearTimeout(clickTimer.current);
      clickTimer.current = null;
    }
  };

  useEffect(() => () => {
    if (clickTimer.current !== null) clearTimeout(clickTimer.current);
  }, []);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) {
      cancelPendingClick();
      onToggle();
      return;
    }
    if (event.detail !== 1) return;
    cancelPendingClick();
    clickTimer.current = setTimeout(() => {
      clickTimer.current = null;
      onToggle();
    }, 240);
  };

  const handleDoubleClick = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    cancelPendingClick();
    onProfile();
  };

  return (
    <button
      type="button"
      className={className}
      aria-label={name + ': click to ' + (expanded ? 'hide' : 'show') + ' children; double-click to view profile'}
      aria-expanded={expanded}
      title="Click to expand or collapse children · Double-click for profile"
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onKeyDown={event => {
        if (event.key === 'Enter' && event.shiftKey) {
          event.preventDefault();
          cancelPendingClick();
          onProfile();
        }
      }}
    >
      {children}
    </button>
  );
}
