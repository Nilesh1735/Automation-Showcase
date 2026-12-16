"use client";

import { RotateCw } from "lucide-react";
import { type CSSProperties, type PointerEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

const TILT = 10;
const THICK = 4;
const VIEW_YAW = -16;
const SWAY = 6;
const SWAY_RATE = 0.9;
/** The idle sway runs three slow cycles after the stand settles, then stops so the page sits still. */
const SWAY_SECONDS = (3 * 2 * Math.PI) / SWAY_RATE;
const DEG_PER_PX = 0.6;
const RATIO = 125 / 90;

const rad = (deg: number) => (deg * Math.PI) / 180;

const face: CSSProperties = { position: "absolute", inset: 0, backfaceVisibility: "hidden" };

/** A card with real thickness: two printed faces and four cut edges. */
function Slab({ children, hidden }: { children: ReactNode; hidden: boolean }) {
  const edge = "#d8d1c2";
  return (
    <div className="absolute inset-0" style={{ transformStyle: "preserve-3d" }}>
      <div
        aria-hidden={hidden}
        style={{ ...face, transform: `translateZ(${THICK / 2}px)`, borderRadius: 3, overflow: "hidden" }}
      >
        {children}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0"
          style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.0) 55%, rgba(22,23,26,0.06))" }}
        />
      </div>
      <div
        aria-hidden
        style={{
          ...face,
          transform: `rotateY(180deg) translateZ(${THICK / 2}px)`,
          borderRadius: 3,
          background: "linear-gradient(180deg, #f4f0e8, #e9e3d6)"
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: -THICK / 2,
          width: THICK,
          background: edge,
          transform: "rotateY(90deg)"
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          top: 0,
          bottom: 0,
          right: -THICK / 2,
          width: THICK,
          background: edge,
          transform: "rotateY(90deg)"
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: -THICK / 2,
          height: THICK,
          background: "#e6e0d2",
          transform: "rotateX(90deg)"
        }}
      />
      <div
        aria-hidden
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: -THICK / 2,
          height: THICK,
          background: edge,
          transform: "rotateX(90deg)"
        }}
      />
    </div>
  );
}

type Motion = {
  angle: number;
  target: number;
  vel: number;
  drag: boolean;
  startX: number;
  startAngle: number;
  samples: { x: number; t: number }[];
  sway: number;
  idle: number;
  last: number;
  raf: number;
  visible: boolean;
  reduced: boolean;
};

/** An A-frame tent card that turns to show front and back. Drag or swipe with momentum, or use the button. */
export function StandModel({ front, back }: { front: ReactNode; back: ReactNode }) {
  const sceneRef = useRef<HTMLDivElement>(null);
  const spinRef = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<0 | 1>(0);
  const [reduced, setReduced] = useState(false);
  const m = useRef<Motion>({
    angle: 0,
    target: 0,
    vel: 0,
    drag: false,
    startX: 0,
    startAngle: 0,
    samples: [],
    sway: 0,
    idle: 0,
    last: 0,
    raf: 0,
    visible: false,
    reduced: false
  });

  const paint = useCallback((sway: number) => {
    const s = m.current;
    if (spinRef.current) spinRef.current.style.transform = `rotateY(${s.angle + VIEW_YAW + sway}deg)`;
  }, []);

  const frame = useCallback(
    (now: number) => {
      const s = m.current;
      const dt = Math.min(0.032, (now - s.last) / 1000);
      s.last = now;
      if (!s.drag) {
        const k = 130;
        const c = 2 * Math.sqrt(k) * 0.6;
        s.vel += (-k * (s.angle - s.target) - c * s.vel) * dt;
        s.angle += s.vel * dt;
      }
      const settled = !s.drag && Math.abs(s.angle - s.target) < 0.05 && Math.abs(s.vel) < 0.5;
      if (settled) {
        s.angle = s.target;
        s.vel = 0;
      }
      s.idle = settled ? s.idle + dt : 0;
      const swaying = !s.reduced && settled && s.idle < SWAY_SECONDS;
      s.sway += ((swaying ? 1 : 0) - s.sway) * Math.min(1, dt * 2);
      if (settled && !swaying && s.sway < 0.002) {
        s.sway = 0;
        paint(0);
        s.raf = 0;
        return;
      }
      paint(s.sway * SWAY * Math.sin(s.idle * SWAY_RATE));
      s.raf = requestAnimationFrame(frame);
    },
    [paint]
  );

  const kick = useCallback(() => {
    const s = m.current;
    if (s.raf || !s.visible) return;
    s.last = performance.now();
    s.raf = requestAnimationFrame(frame);
  }, [frame]);

  useEffect(() => {
    const s = m.current;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      s.reduced = query.matches;
      setReduced(query.matches);
      if (query.matches) {
        s.angle = s.target;
        s.vel = 0;
        s.sway = 0;
        paint(0);
      } else kick();
    };
    sync();
    query.addEventListener("change", sync);
    const observer = new IntersectionObserver(([entry]) => {
      s.visible = entry.isIntersecting;
      if (s.visible) kick();
      else {
        cancelAnimationFrame(s.raf);
        s.raf = 0;
      }
    });
    if (sceneRef.current) observer.observe(sceneRef.current);
    return () => {
      query.removeEventListener("change", sync);
      observer.disconnect();
      cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, [kick, paint]);

  const retarget = (target: number) => {
    m.current.target = target;
    setSide((((Math.round(target / 180) % 2) + 2) % 2) as 0 | 1);
  };

  const turn = () => {
    const s = m.current;
    retarget(s.target + 180);
    if (s.reduced) {
      s.angle = s.target;
      s.vel = 0;
      paint(0);
    } else kick();
  };

  const down = (e: PointerEvent) => {
    const s = m.current;
    if (s.reduced) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    s.drag = true;
    s.startX = e.clientX;
    s.startAngle = s.angle;
    s.vel = 0;
    s.samples = [{ x: e.clientX, t: performance.now() }];
    kick();
  };

  const move = (e: PointerEvent) => {
    const s = m.current;
    if (!s.drag) return;
    s.angle = s.startAngle + (e.clientX - s.startX) * DEG_PER_PX;
    const now = performance.now();
    s.samples.push({ x: e.clientX, t: now });
    s.samples = s.samples.filter((p) => now - p.t < 100);
  };

  const up = () => {
    const s = m.current;
    if (!s.drag) return;
    s.drag = false;
    const first = s.samples[0];
    const last = s.samples[s.samples.length - 1];
    const span = first && last ? (last.t - first.t) / 1000 : 0;
    const v =
      span > 0.01 && first && last ? Math.max(-1000, Math.min(1000, ((last.x - first.x) * DEG_PER_PX) / span)) : 0;
    s.vel = v;
    retarget(Math.round((s.angle + v * 0.2) / 180) * 180);
    kick();
  };

  const sw = "min(250px, 68vw)";
  const h = `calc(${sw} * ${RATIO})`;
  const floor = `calc(${h} * ${Math.cos(rad(TILT)).toFixed(4)} + ${THICK}px)`;
  const stage = { "--sw": sw } as CSSProperties;

  return (
    <div>
      <div
        ref={sceneRef}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        className={`relative mx-auto w-full max-w-lg touch-pan-y overflow-hidden rounded-3xl border border-line select-none ${reduced ? "" : "cursor-grab active:cursor-grabbing"}`}
        style={{
          ...stage,
          height: `calc(${h} + 120px)`,
          perspective: 1500,
          background: "linear-gradient(180deg, #f7f6f3 0%, #eceae4 100%)"
        }}
      >
        <div
          className="absolute"
          style={{
            left: "50%",
            top: 44,
            width: 0,
            height: 0,
            transformStyle: "preserve-3d",
            transform: "rotateX(9deg)"
          }}
        >
          <div
            aria-hidden
            className="absolute"
            style={{
              width: `calc(${sw} * 1.5)`,
              height: `calc(${sw} * 1.5)`,
              left: `calc(${sw} * -0.75)`,
              top: `calc(${sw} * -0.75)`,
              transform: `translateY(${floor}) rotateX(90deg)`,
              background:
                "radial-gradient(closest-side, rgba(22,23,26,0.34), rgba(22,23,26,0.16) 42%, rgba(22,23,26,0.05) 72%, rgba(22,23,26,0))"
            }}
          />
          <div
            ref={spinRef}
            className="absolute"
            style={{
              left: 0,
              top: 0,
              width: 0,
              height: 0,
              transformStyle: "preserve-3d",
              transform: `rotateY(${VIEW_YAW}deg)`
            }}
          >
            <div
              className="absolute"
              style={{
                width: sw,
                height: h,
                left: `calc(${sw} / -2)`,
                top: 0,
                transformOrigin: "50% 0",
                transformStyle: "preserve-3d",
                transform: `rotateX(${TILT}deg)`
              }}
            >
              <Slab hidden={side !== 0}>{front}</Slab>
            </div>
            <div
              className="absolute"
              style={{
                width: sw,
                height: h,
                left: `calc(${sw} / -2)`,
                top: 0,
                transformOrigin: "50% 0",
                transformStyle: "preserve-3d",
                transform: `rotateY(180deg) rotateX(${TILT}deg)`
              }}
            >
              <Slab hidden={side !== 1}>{back}</Slab>
            </div>
          </div>
        </div>
      </div>
      <div className="mx-auto mt-3 flex max-w-lg flex-wrap items-center justify-between gap-3">
        <div>
          <p role="status" aria-live="polite" className="text-[15px] font-semibold">
            Showing the {side === 0 ? "front" : "back"}
          </p>
          <p className="text-sm text-muted">
            {reduced ? "Use the button to see the other side." : "Drag to turn the stand, or use the button."}
          </p>
        </div>
        <button type="button" className="btn btn-ghost" onClick={turn}>
          <RotateCw className="size-4" aria-hidden />
          Turn around
        </button>
      </div>
    </div>
  );
}
