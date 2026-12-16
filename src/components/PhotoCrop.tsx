import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useT } from '../i18n.ts';
import { clampCrop, cropSide, MAX_ZOOM, type Crop, type Picture } from '../lib/photo.ts';

/**
 * Choosing the square that goes in the capiz frame: drag the photo (or use the arrow keys)
 * to move it, and the slider to zoom. What shows in the frame is exactly what is saved.
 */
export function PhotoCrop({
  picture,
  crop,
  onChange,
  children,
}: {
  picture: Picture;
  crop: Crop;
  onChange: (crop: Crop) => void;
  children?: ReactNode;
}) {
  const { t } = useT();
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; start: Crop } | null>(null);
  const [view, setView] = useState(280);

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
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    move(event.clientX - current.x, event.clientY - current.y, current.start);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id === event.pointerId) drag.current = null;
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

  return (
    <div className={children ? 'photo-crop with-side' : 'photo-crop'}>
      <div
        ref={frame}
        className="photo-crop-frame"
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
          style={{
            width: picture.width * scale,
            height: picture.height * scale,
            transform: `translate(${view / 2 - crop.cx * scale}px, ${view / 2 - crop.cy * scale}px)`,
          }}
        />
      </div>
      <div className="photo-crop-side">
        <label className="photo-zoom">
          <span className="photo-zoom-head">
            <span>{t('make.photo.zoom')}</span>
            <span className="photo-zoom-val">{Math.round(crop.zoom * 100)}%</span>
          </span>
          <input
            type="range"
            min={1}
            max={MAX_ZOOM}
            step={0.01}
            value={crop.zoom}
            onChange={(event) => onChange(clampCrop(picture, { ...crop, zoom: Number(event.target.value) }))}
          />
        </label>
        {children}
      </div>
    </div>
  );
}
