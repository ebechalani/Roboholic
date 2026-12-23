'use client';

/** What every part of the board shares: its measure, and letters that fill their box. */
import { useEffect, useRef, type ReactNode } from 'react';

/** Everything on the board is measured in the size of the TV, so it looks the same on a small and on a huge one. */
export const TV_SIZE = { fontSize: 'max(9px, calc(0.55vw + 0.65vh))' };

/** Letters as large as the box allows: `wide` by `high` of them fit into it. */
export function Fit({ wide, high, className = '', children }: { wide: number; high: number; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const size = () => {
      el.style.fontSize = `${Math.min(el.clientWidth / wide, el.clientHeight / high)}px`;
    };
    size();
    if (typeof ResizeObserver === 'undefined') return;
    const eye = new ResizeObserver(size);
    eye.observe(el);
    return () => eye.disconnect();
  }, [wide, high]);
  return (
    <div ref={box} className={`flex min-h-0 min-w-0 flex-col items-center justify-center overflow-hidden text-center ${className}`}>
      {children}
    </div>
  );
}
