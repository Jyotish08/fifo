import type { PointerEvent } from 'react';

export default function SplitHandle({
  axis,
  onResize,
}: {
  axis: 'x' | 'y';
  onResize: (x: number, y: number, box: DOMRect) => void;
}) {
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    onResize(e.clientX, e.clientY, e.currentTarget.parentElement!.getBoundingClientRect());
  };
  return (
    <div
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={move}
      className={`group relative z-10 flex shrink-0 touch-none select-none items-center justify-center bg-[var(--line)] transition-colors hover:bg-[var(--accent)]/60 active:bg-[var(--accent)] ${
        axis === 'x' ? 'workspace-divider w-[3px] cursor-col-resize' : 'h-[3px] cursor-row-resize'
      }`}
    >
      <span
        className={`rounded-full bg-[var(--border-strong)] opacity-0 transition-opacity group-hover:opacity-100 ${
          axis === 'x' ? 'h-8 w-[1.5px]' : 'h-[1.5px] w-8'
        }`}
      />
    </div>
  );
}
