import { useEffect, useRef } from "react";

/** A slowly twinkling sky shared by every chapter of the landing page, so sections never cut to black. */
export function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d")!;
    let stars: { x: number; y: number; r: number; p: number; s: number }[] = [];
    let raf = 0;
    const size = () => {
      cv.width = innerWidth * devicePixelRatio;
      cv.height = innerHeight * devicePixelRatio;
      stars = Array.from({ length: 170 }, () => ({ x: Math.random(), y: Math.random(), r: Math.random() * 1.2 + 0.2, p: Math.random() * 6.28, s: Math.random() * 0.015 + 0.004 }));
    };
    const draw = () => {
      ctx.clearRect(0, 0, cv.width, cv.height);
      const d = devicePixelRatio;
      const off = (scrollY * 0.03 * d) % cv.height;
      for (const s of stars) {
        s.p += s.s;
        ctx.fillStyle = `rgba(201,214,227,${0.45 + Math.sin(s.p) * 0.25})`;
        ctx.beginPath();
        ctx.arc(s.x * cv.width, (((s.y * cv.height - off) % cv.height) + cv.height) % cv.height, s.r * d, 0, 6.28);
        ctx.fill();
      }
      raf = requestAnimationFrame(draw);
    };
    size();
    draw();
    addEventListener("resize", size);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener("resize", size);
    };
  }, []);
  return <canvas id="ll-starfield" ref={ref} aria-hidden="true" />;
}
