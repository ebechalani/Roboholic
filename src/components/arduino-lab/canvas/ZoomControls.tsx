'use client';

import { memo } from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import { MAX_ZOOM, MIN_ZOOM } from './geometry';

export interface ZoomControlsProps {
  /** Current zoom factor (1 = 100 %). */
  zoom: number;
  onZoomIn(): void;
  onZoomOut(): void;
  onFit(): void;
}

const BUTTON =
  'flex h-10 w-10 items-center justify-center text-gray-700 hover:bg-gray-100 active:bg-gray-200 ' +
  'disabled:cursor-not-allowed disabled:text-gray-300 disabled:hover:bg-transparent ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500';

/** The zoom buttons in the canvas's corner: zoom out, the current zoom, zoom in, and "show everything". */
function ZoomControls({ zoom, onZoomIn, onZoomOut, onFit }: ZoomControlsProps) {
  return (
    <div
      role="group"
      aria-label="Zoom"
      className="absolute bottom-3 left-3 flex items-center overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm"
    >
      <button
        type="button"
        className={BUTTON}
        onClick={onZoomOut}
        disabled={zoom <= MIN_ZOOM + 1e-6}
        aria-label="Zoom out"
        title="Zoom out"
      >
        <ZoomOut className="h-5 w-5" aria-hidden="true" />
      </button>
      <span className="w-12 select-none text-center text-xs font-bold tabular-nums text-gray-600" aria-live="off">
        {Math.round(zoom * 100)}%
      </span>
      <button
        type="button"
        className={BUTTON}
        onClick={onZoomIn}
        disabled={zoom >= MAX_ZOOM - 1e-6}
        aria-label="Zoom in"
        title="Zoom in"
      >
        <ZoomIn className="h-5 w-5" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={`${BUTTON} border-l border-gray-200`}
        onClick={onFit}
        aria-label="Show the whole circuit"
        title="Show the whole circuit"
      >
        <Maximize className="h-5 w-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export default memo(ZoomControls);
