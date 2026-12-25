/** Slow movements look the same at 60 pictures a second as at 144, for half the work. */
const SHORTEST = 11;

/** Calls `draw` with the seconds gone by, for as long as `element` is in sight. Returns how to stop. */
export function whileInSight(element: Element, draw: (seconds: number) => void): () => void {
  let frame = 0;
  let before = 0;
  const next = (now: number) => {
    frame = requestAnimationFrame(next);
    if (now - before < SHORTEST) return;
    draw((now - before) / 1000);
    before = now;
  };
  const seen = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frame);
    if (!entry!.isIntersecting) return;
    before = performance.now();
    frame = requestAnimationFrame(next);
  });
  seen.observe(element);
  return () => {
    seen.disconnect();
    cancelAnimationFrame(frame);
  };
}
