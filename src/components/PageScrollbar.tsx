import { useEffect, useRef, useState } from 'react';

const IDLE_MS = 900;
const TRACK_INSET = 6;
const MIN_THUMB = 36;

/**
 * Floating zero-layout-width page scrollbar.
 * Replaces the native Windows gutter & arrow buttons: overlays the viewport edge,
 * fades in on scroll or edge hover, supports pointer dragging, and vanishes when idle.
 */
export function PageScrollbar() {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const idleTimer = useRef<number | null>(null);
  const hoveredRef = useRef(false);
  const draggingRef = useRef(false);
  const dragStartY = useRef(0);
  const dragStartScroll = useRef(0);

  const [scrollable, setScrollable] = useState(false);
  const [active, setActive] = useState(false);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const coarse = window.matchMedia('(pointer: coarse)');
    if (coarse.matches) return;

    const clearIdle = () => {
      if (idleTimer.current !== null) {
        window.clearTimeout(idleTimer.current);
        idleTimer.current = null;
      }
    };

    const scheduleHide = () => {
      clearIdle();
      if (hoveredRef.current || draggingRef.current) return;
      idleTimer.current = window.setTimeout(() => {
        setActive(false);
      }, IDLE_MS);
    };

    const syncMetrics = (showOnChange: boolean) => {
      const doc = document.documentElement;
      const vh = window.innerHeight;
      const sh = doc.scrollHeight;
      const maxScroll = sh - vh;

      if (maxScroll <= 2) {
        setScrollable(false);
        setActive(false);
        clearIdle();
        return;
      }

      setScrollable(true);

      const trackHeight = Math.max(1, vh - TRACK_INSET * 2);
      const thumbHeight = Math.max(MIN_THUMB, Math.round((vh / sh) * trackHeight));
      const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
      const thumbTop = ratio * maxThumbTop;

      if (thumbRef.current) {
        thumbRef.current.style.height = `${thumbHeight}px`;
        thumbRef.current.style.transform = `translate3d(0, ${thumbTop}px, 0)`;
      }

      if (showOnChange) {
        setActive(true);
        scheduleHide();
      }
    };

    let raf = 0;
    const scheduleSync = (showOnChange: boolean) => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        syncMetrics(showOnChange);
      });
    };

    const onScroll = () => scheduleSync(true);
    const onResize = () => scheduleSync(false);

    syncMetrics(false);

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize, { passive: true });

    const observer = new ResizeObserver(() => scheduleSync(false));
    observer.observe(document.documentElement);
    if (document.body) observer.observe(document.body);

    return () => {
      clearIdle();
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (!scrollable || !thumbRef.current) return;
    const doc = document.documentElement;
    const vh = window.innerHeight;
    const sh = doc.scrollHeight;
    const maxScroll = Math.max(1, sh - vh);
    const trackHeight = Math.max(1, vh - TRACK_INSET * 2);
    const thumbHeight = Math.max(MIN_THUMB, Math.round((vh / sh) * trackHeight));
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    thumbRef.current.style.height = `${thumbHeight}px`;
    thumbRef.current.style.transform = `translate3d(0, ${ratio * maxThumbTop}px, 0)`;
  }, [scrollable]);

  if (!scrollable) return null;

  const startHideSoon = () => {
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    if (hoveredRef.current || draggingRef.current) return;
    idleTimer.current = window.setTimeout(() => setActive(false), IDLE_MS);
  };

  const onTrackEnter = () => {
    hoveredRef.current = true;
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    setActive(true);
  };

  const onTrackLeave = () => {
    hoveredRef.current = false;
    startHideSoon();
  };

  const onTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target === thumbRef.current) return;
    const doc = document.documentElement;
    const vh = window.innerHeight;
    const maxScroll = doc.scrollHeight - vh;
    if (maxScroll <= 0) return;

    const trackHeight = Math.max(1, vh - TRACK_INSET * 2);
    const thumbHeight = thumbRef.current?.offsetHeight ?? MIN_THUMB;
    const clickY = e.clientY - TRACK_INSET - thumbHeight / 2;
    const maxThumbTop = Math.max(1, trackHeight - thumbHeight);
    const ratio = Math.min(1, Math.max(0, clickY / maxThumbTop));
    window.scrollTo({ top: ratio * maxScroll, behavior: 'smooth' });
  };

  const onThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    draggingRef.current = true;
    setDragging(true);
    setActive(true);
    if (idleTimer.current !== null) window.clearTimeout(idleTimer.current);
    dragStartY.current = e.clientY;
    dragStartScroll.current = window.scrollY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const doc = document.documentElement;
    const vh = window.innerHeight;
    const maxScroll = doc.scrollHeight - vh;
    if (maxScroll <= 0) return;

    const trackHeight = Math.max(1, vh - TRACK_INSET * 2);
    const thumbHeight = thumbRef.current?.offsetHeight ?? MIN_THUMB;
    const maxThumbTop = Math.max(1, trackHeight - thumbHeight);
    const deltaY = e.clientY - dragStartY.current;
    const nextScroll = dragStartScroll.current + (deltaY / maxThumbTop) * maxScroll;
    window.scrollTo({ top: Math.min(maxScroll, Math.max(0, nextScroll)), behavior: 'instant' });
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    startHideSoon();
  };

  const cls = [
    'page-scrollbar',
    active ? 'visible' : '',
    dragging ? 'dragging' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={trackRef}
      className={cls}
      aria-hidden="true"
      onPointerEnter={onTrackEnter}
      onPointerLeave={onTrackLeave}
      onPointerDown={onTrackPointerDown}
    >
      <div
        ref={thumbRef}
        className="page-scrollbar-thumb"
        onPointerDown={onThumbPointerDown}
        onPointerMove={onThumbPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      />
    </div>
  );
}
