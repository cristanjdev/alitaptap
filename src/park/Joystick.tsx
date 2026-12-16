import { useRef, useState, type PointerEvent } from 'react';
import type { ParkController } from './controller.ts';

/** The phone thumb stick: drag the knob; how far you drag sets the direction, not the speed. */
export function Joystick({ controller, label }: { controller: ParkController; label: string }) {
  const base = useRef<HTMLDivElement>(null);
  const pointer = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const radius = 30;

  const update = (event: PointerEvent<HTMLDivElement>) => {
    const rect = base.current!.getBoundingClientRect();
    let dx = event.clientX - (rect.left + rect.width / 2);
    let dy = event.clientY - (rect.top + rect.height / 2);
    const distance = Math.hypot(dx, dy);
    if (distance > radius) {
      dx = (dx / distance) * radius;
      dy = (dy / distance) * radius;
    }
    setKnob({ x: dx, y: dy });
    controller.input.x = dx / radius;
    controller.input.y = -dy / radius;
  };

  const release = () => {
    pointer.current = null;
    setKnob({ x: 0, y: 0 });
    controller.input.x = 0;
    controller.input.y = 0;
  };

  return (
    <div
      ref={base}
      className="joystick"
      role="img"
      aria-label={label}
      onPointerDown={(event) => {
        pointer.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        update(event);
      }}
      onPointerMove={(event) => {
        if (event.pointerId === pointer.current) update(event);
      }}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <div className="joystick-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}
