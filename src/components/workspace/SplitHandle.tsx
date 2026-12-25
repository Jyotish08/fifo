import type { PointerEvent } from 'react';

export default function SplitHandle({ axis, onResize }: { axis: 'x' | 'y'; onResize: (x: number, y: number, box: DOMRect) => void }) {
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    onResize(e.clientX, e.clientY, e.currentTarget.parentElement!.getBoundingClientRect());
  };
  return <div role="separator" aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
    onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); }}
    onPointerMove={move}
    className={`z-10 shrink-0 touch-none select-none bg-[#242429] hover:bg-[#52525b] active:bg-[#71717a] ${axis === 'x' ? 'w-0.5 cursor-col-resize' : 'h-0.5 cursor-row-resize'}`} />;
}
