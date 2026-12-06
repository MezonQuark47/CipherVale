import gsap from "gsap";
import { useEffect, useRef } from "react";
import { EXPLORER } from "../../config";
import { sound } from "../../lib/sound";
import { RoleEmblem } from "./Avatar";

type Drip = { x: number; w: number; len: number; max: number; speed: number; delay: number };
type Mote = { x: number; y: number; vx: number; vy: number; life: number };

const centerOf = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
};

/**
 * Dawn after a Shade kill, on every screen at the table: the moon turns crimson, two heartbeats shake
 * the clearing, blood runs down from the sky and the victim crumbles; then the red drains into dawn.
 * Reaches into the table scene (.ll-scene) for the moon, the victim's seat and the shake, and leaves
 * it as it was when it ends or is skipped.
 */
export function BloodMoon(props: { seat: number; role: number; eyebrow: string; title: string; sub: string; tx?: string; onDone: () => void }) {
  const { seat, role, eyebrow, title, sub, tx, onDone } = props;
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const moon = useRef<HTMLDivElement>(null);
  const finish = useRef(onDone);
  useEffect(() => {
    finish.current = onDone;
  });

  useEffect(() => {
    const el = root.current!;
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const scene = document.querySelector<HTMLElement>(".ll-scene");
    const seatEl = scene?.querySelector<HTMLElement>(`.ll-seat[data-i="${seat}"]`) ?? null;
    const W = innerWidth;
    const H = innerHeight;
    const dpr = devicePixelRatio || 1;
    cv.width = W * dpr;
    cv.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // The crimson moon rises over the clearing's own moon (or the upper right if it is out of view).
    const m = scene?.querySelector(".ll-moon");
    const at = m ? centerOf(m) : null;
    const spot = at && at.x > 0 && at.x < W && at.y > 0 && at.y < H ? at : { x: W * 0.7, y: H * 0.2, w: 48 };
    const size = Math.max(40, spot.w);
    gsap.set(moon.current, { left: spot.x - size / 2, top: spot.y - size / 2, width: size, height: size });

    // Blood from the sky: mostly short runs, a few long ones.
    const drips: Drip[] = [];
    const drip = { alpha: 0 };
    const startDrips = () => {
      const n = Math.round(W / 64);
      for (let i = 0; i < n; i++) {
        const long = Math.random() < 0.18;
        drips.push({
          x: (i + Math.random() * 0.8) * (W / n),
          w: 4 + Math.random() * (long ? 16 : 11),
          len: 0,
          max: H * (long ? 0.32 + Math.random() * 0.2 : 0.04 + Math.random() * 0.16),
          speed: 1.6 + Math.random() * 4,
          delay: Math.random() * 50,
        });
      }
      drip.alpha = 1;
    };
    // The victim crumbles to red dust.
    const motes: Mote[] = [];
    const crumble = (p: { x: number; y: number }) => {
      for (let i = 0; i < 120; i++) motes.push({ x: p.x + (Math.random() - 0.5) * 50, y: p.y + (Math.random() - 0.5) * 90, vx: (Math.random() - 0.5) * 2.4, vy: -Math.random() * 2.6, life: 1 });
    };

    let raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, W, H);
      if (drip.alpha > 0 && drips.length) {
        ctx.globalAlpha = drip.alpha;
        const grd = ctx.createLinearGradient(0, 0, 0, H * 0.7);
        grd.addColorStop(0, "#4a0408");
        grd.addColorStop(1, "#a0141a");
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        for (let x = 0; x <= W; x += 40) ctx.lineTo(x, 10 + Math.sin(x * 0.02) * 6);
        ctx.lineTo(W, 0);
        ctx.fill();
        for (const d of drips) {
          if (d.delay > 0) {
            d.delay--;
            continue;
          }
          d.len += d.speed * Math.max(0.05, 1 - d.len / d.max);
          ctx.fillRect(d.x - d.w / 2, 0, d.w, d.len);
          ctx.beginPath();
          ctx.ellipse(d.x, d.len, d.w * 0.62, d.w * 0.8, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      for (let i = motes.length - 1; i >= 0; i--) {
        const d = motes[i];
        d.life -= 0.012;
        if (d.life <= 0) {
          motes.splice(i, 1);
          continue;
        }
        d.x += d.vx;
        d.y += d.vy;
        d.vy += 0.035;
        ctx.fillStyle = `rgba(255,80,70,${d.life * 0.85})`;
        ctx.fillRect(d.x, d.y, 2.4, 2.4);
      }
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);

    const q = gsap.utils.selector(el);
    const shake = (dur: number, amp: number) => {
      const t = gsap.timeline();
      if (!scene) return t;
      const steps = Math.round(dur / 0.045);
      for (let i = 0; i < steps; i++) {
        const k = 1 - i / steps;
        t.to(scene, { x: (Math.random() - 0.5) * 2 * amp * k, y: (Math.random() - 0.5) * 2 * amp * k, duration: 0.045, ease: "none" });
      }
      return t.to(scene, { x: 0, y: 0, duration: 0.08 });
    };

    // fromTo everywhere: explicit ends, so nothing depends on what an earlier run left behind.
    const tl = gsap.timeline({ onComplete: () => finish.current() });
    tl.call(
      () => {
        scene?.classList.add("ll-bloodmoon");
        sound.bloodMoon();
      },
      [],
      0,
    );
    tl.fromTo(moon.current, { opacity: 0, scale: 1 }, { opacity: 1, scale: 2.6, duration: 2.2, ease: "power2.inOut" }, 0);
    tl.fromTo(q(".bm-vignette"), { opacity: 0 }, { keyframes: { opacity: [0, 0.9, 0.35] }, duration: 0.5 }, 1.5);
    tl.add(shake(0.4, 7), 1.5);
    tl.to(q(".bm-vignette"), { keyframes: { opacity: [0.35, 1, 0.55] }, duration: 0.55 }, 2.3);
    tl.add(shake(0.55, 13), 2.3);
    // React leaves these classes alone until the seat itself changes (then it is a grave anyway).
    tl.call(() => seatEl?.classList.add("ll-bloodied"), [], 2.4);
    tl.call(startDrips, [], 2.6);
    tl.call(
      () => {
        if (seatEl) crumble(centerOf(seatEl));
        seatEl?.classList.add("ll-crumbled");
      },
      [],
      3.25,
    );
    tl.fromTo(q(".bm-card"), { opacity: 0 }, { opacity: 1, duration: 0.3 }, 3.7);
    tl.fromTo(q(".bm-emb"), { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.9, ease: "back.out(1.7)" }, 3.7);
    tl.fromTo(q(".bm-eyebrow"), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.6 }, 3.8);
    tl.fromTo(q(".bm-title .c"), { opacity: 0, y: 34, rotateX: -70, filter: "blur(8px)" }, { opacity: 1, y: 0, rotateX: 0, filter: "blur(0px)", duration: 0.7, stagger: 0.022, ease: "power3.out" }, 3.9);
    tl.fromTo(q(".bm-sub"), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.8 }, 4.6);
    tl.fromTo(q(".ll-proof"), { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.6 }, 5.0);
    // The red drains into dawn.
    tl.call(() => scene?.classList.remove("ll-bloodmoon"), [], 6.4);
    tl.to(drip, { alpha: 0, duration: 2 }, 6.4);
    tl.to(q(".bm-vignette"), { opacity: 0, duration: 2.2 }, 6.4);
    tl.to(moon.current, { opacity: 0, scale: 1, duration: 2.2 }, 6.4);
    tl.to(q(".bm-card"), { opacity: 0, duration: 0.8, ease: "power2.in" }, 8.6);

    const onKey = (e: KeyboardEvent) => e.key === "Escape" && finish.current();
    addEventListener("keydown", onKey);
    return () => {
      removeEventListener("keydown", onKey);
      tl.kill();
      cancelAnimationFrame(raf);
      scene?.classList.remove("ll-bloodmoon");
      seatEl?.classList.remove("ll-bloodied", "ll-crumbled");
      if (scene) gsap.set(scene, { clearProps: "transform" });
    };
  }, [seat]);

  const words = title.split(" ");
  return (
    <div className="bm" ref={root} onClick={() => finish.current()} role="status" aria-label={`${title}. ${sub}`}>
      <div className="bm-moon" ref={moon} />
      <canvas className="bm-fx" ref={canvas} />
      <div className="bm-vignette" />
      <div className="bm-card">
        <div className="bm-emb">
          <RoleEmblem role={role} size={96} />
        </div>
        <p className="bm-eyebrow">{eyebrow}</p>
        <h2 className="bm-title">
          {words.map((w, i) => (
            <span key={i} className="w">
              {[...w].map((ch, k) => (
                <span key={k} className="c">
                  {ch}
                </span>
              ))}
              {i < words.length - 1 ? " " : ""}
            </span>
          ))}
        </h2>
        <p className="bm-sub">{sub}</p>
        {tx && (
          <div className="ll-proof">
            <span>✓ KMS signatures checked onchain</span>
            <span>FHE.checkSignatures</span>
            <a href={`${EXPLORER}/tx/${tx}`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              tx {tx.slice(0, 8)}… ↗
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
