import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useT } from '../i18n.ts';
import { centredCrop, clampCrop, cropSide, MAX_ZOOM, type Crop, type Picture } from '../lib/photo.ts';

/**
 * Choosing the square that goes in the capiz frame: drag the photo (or use the arrow keys)
 * to move it, and the slider to zoom. What shows in the frame is exactly what is saved.
 */
export function PhotoCrop({
  picture,
  crop,
  onChange,
  blurred = false,
  children,
}: {
  picture: Picture;
  crop: Crop;
  onChange: (crop: Crop) => void;
  blurred?: boolean;
  children?: ReactNode;
}) {
  const { t } = useT();
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: Crop } | null>(null);
  const [view, setView] = useState(280);
  const [dragging, setDragging] = useState(false);

  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setView(element.clientWidth || 280);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Screen pixels per photo pixel.
  const scale = view / cropSide(picture, crop.zoom);
  const move = (dx: number, dy: number, from: Crop = crop) =>
    onChange(clampCrop(picture, { ...from, cx: from.cx - dx / scale, cy: from.cy - dy / scale }));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, start: crop };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    move(event.clientX - current.x, event.clientY - current.y, current.start);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) {
      drag.current = null;
      setDragging(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 40 : 10;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const delta = moves[event.key];
    if (!delta) return;
    event.preventDefault();
    move(delta[0], delta[1]);
  };

  const centre = centredCrop(picture);
  const isModified =
    crop.zoom > 1.005 ||
    Math.abs(crop.cx - centre.cx) > 2 ||
    Math.abs(crop.cy - centre.cy) > 2;
  const zoomPct = ((crop.zoom - 1) / (MAX_ZOOM - 1)) * 100;

  return (
    <div className={children ? 'photo-crop with-side' : 'photo-crop'}>
      <div className="photo-crop-stage">
        <div
          ref={frame}
          className={[
            'photo-crop-frame',
            dragging ? 'is-dragging' : '',
            blurred ? 'is-blurred' : '',
          ].filter(Boolean).join(' ')}
          tabIndex={0}
          role="group"
          aria-label={t('make.photo.cropLabel')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onKeyDown={onKeyDown}
        >
          <img
            src={picture.url}
            alt=""
            draggable={false}
            className={blurred ? 'blurred' : undefined}
            style={{
              width: picture.width * scale,
              height: picture.height * scale,
              transform: `translate(${view / 2 - crop.cx * scale}px, ${view / 2 - crop.cy * scale}px)`,
            }}
          />
          <div className="photo-crop-grid" aria-hidden="true" />
          {blurred && (
            <div className="photo-crop-blur-badge" aria-hidden="true">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94" />
                <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19" />
                <line x1="1" y1="1" x2="23" y2="23" />
              </svg>
              <span>{t('make.photo.blurredBadge')}</span>
            </div>
          )}
        </div>
        <span className="photo-drag-hint" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="5 9 2 12 5 15" />
            <polyline points="9 5 12 2 15 5" />
            <polyline points="15 19 12 22 9 19" />
            <polyline points="19 9 22 12 19 15" />
            <line x1="2" y1="12" x2="22" y2="12" />
            <line x1="12" y1="2" x2="12" y2="22" />
          </svg>
          {t('make.photo.dragHint')}
        </span>
      </div>
      <div className="photo-crop-side">
        <div className="photo-zoom">
          <div className="photo-zoom-head">
            <label htmlFor="photo-zoom-range">{t('make.photo.zoom')}</label>
            <span className="photo-zoom-meta">
              {isModified && (
                <button
                  type="button"
                  className="photo-zoom-reset"
                  onClick={() => onChange(centre)}
                >
                  {t('make.photo.reset')}
                </button>
              )}
              <span className="photo-zoom-val">{Math.round(crop.zoom * 100)}%</span>
            </span>
          </div>
          <div className="photo-zoom-control">
            <svg className="photo-zoom-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
              <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
            <input
              id="photo-zoom-range"
              type="range"
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={crop.zoom}
              style={{ '--zoom-pct': `${zoomPct}%` } as CSSProperties}
              onChange={(event) => onChange(clampCrop(picture, { ...crop, zoom: Number(event.target.value) }))}
            />
            <svg className="photo-zoom-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
              <line x1="11" y1="8" x2="11" y2="14" />
              <line x1="8" y1="11" x2="14" y2="11" />
            </svg>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}
