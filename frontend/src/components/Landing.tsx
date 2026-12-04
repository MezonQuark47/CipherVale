import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { parseEventLogs, parseUnits } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { GAME_ABI, IS_DEPLOYED, TOKEN } from "../config";
import { Phase, formatVale, shortAddr, useGameTx, useGames, type LobbyRow } from "../lib/game";

gsap.registerPlugin(ScrollTrigger);

const HEX = "0123456789abcdef";
const rnd = (n: number) => Array.from({ length: n }, () => HEX[(Math.random() * 16) | 0]).join("");

const PHASE_LABEL: Record<number, string> = {
  [Phase.Lobby]: "open",
  [Phase.Night]: "night",
  [Phase.NightReveal]: "dawn",
  [Phase.Day]: "day",
  [Phase.DayReveal]: "verdict",
  [Phase.FinalReveal]: "unmasking",
  [Phase.Ended]: "ended",
  [Phase.Cancelled]: "cancelled",
};

// ---------------------------------------------------------------------------------------------
// Static scenery (SVG strings, built once)
// ---------------------------------------------------------------------------------------------

function heroScene(lit: boolean) {
  const win = lit ? "#ffb547" : "#121822";
  const glow = lit ? `filter="url(#ll-wg)"` : "";
  const houses: [number, number, number][] = [[180, 640, 1], [330, 610, 0.8], [520, 660, 1.1], [1050, 650, 1], [1240, 612, 0.85], [1390, 668, 1.15], [760, 600, 0.7]];
  const trees: [number, number, number][] = [[90, 700, 1.3], [430, 690, 1], [640, 705, 1.2], [930, 690, 0.9], [1150, 700, 1.1], [1500, 690, 1.4], [1330, 560, 0.7], [260, 560, 0.7]];
  return `<defs><filter id="ll-wg"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <circle cx="1310" cy="170" r="${lit ? 54 : 50}" fill="${lit ? "#fff0cf" : "#141b26"}"/>
    <path d="M0 560 Q240 470 520 530 T1050 500 T1600 540 L1600 900 L0 900Z" fill="${lit ? "#24201f" : "#0b1019"}"/>
    ${trees.map(([x, y, s]) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -120 L28 -60 L14 -60 L36 -20 L-36 -20 L-14 -60 L-28 -60 Z" fill="${lit ? "#1d2620" : "#070b11"}"/>`).join("")}
    ${houses.map(([x, y, s]) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-38" y="-46" width="76" height="52" fill="${lit ? "#2b2420" : "#0d121b"}"/><path d="M-50 -44 L0 -88 L50 -44 Z" fill="${lit ? "#3a2a22" : "#0f1520"}"/><rect x="-24" y="-32" width="14" height="16" fill="${win}" ${glow}/><rect x="10" y="-32" width="14" height="16" fill="${win}" ${glow}/></g>`).join("")}
    <path d="M0 700 Q400 640 800 680 T1600 670 L1600 900 L0 900Z" fill="${lit ? "#1a1716" : "#080c13"}"/>`;
}

const NAMES = ["Corvin", "Bramble", "Ashwick", "Dell", "Ember", "Fen", "Gorse"];
const ROLE7 = ["Oracle", "Villager", "Warden", "Shade", "Villager", "Jester", "Shade"];
const N = 7;
const sp = (i: number) => {
  const a = Math.PI / 2 + (i / N) * Math.PI * 2;
  return { x: 800 + Math.cos(a) * 430, y: 610 + Math.sin(a) * 150, d: (Math.sin(a) + 1) / 2 };
};
const fs = (i: number) => 0.75 + sp(i).d * 0.55;
const cs = (i: number) => 0.8 + sp(i).d * 0.45;
const cardY = (i: number) => sp(i).y - 150 * fs(i);

function storyScene() {
  const order = [...Array(N).keys()].sort((a, b) => sp(a).d - sp(b).d);
  let figs = "";
  let cards = "";
  let chips = "";
  for (const i of order) {
    const p = sp(i);
    const sc = fs(i);
    const eye = i === 0 ? "#ffb547" : "#9fb2c8";
    figs += `<g class="sfig" id="f${i}" transform="translate(${p.x} ${p.y}) scale(${sc})"><path d="M0 -100 C-18 -100 -25 -80 -24 -60 L-31 0 L31 0 L24 -60 C25 -80 18 -100 0 -100Z" fill="${i === 0 ? "#2a2018" : "#161d29"}"/><ellipse cx="0" cy="-66" rx="12" ry="15" fill="#05070b"/><circle cx="-5" cy="-66" r="1.7" fill="${eye}"/><circle cx="5" cy="-66" r="1.7" fill="${eye}"/><line x1="17" y1="-42" x2="17" y2="-32" stroke="#3a4658"/><circle class="lhalo" cx="23" cy="-24" r="22" fill="url(#ll-lampG)" opacity="0"/><rect class="lamp" x="17" y="-32" width="12" height="16" rx="3" fill="#1b2230"/><text y="22" text-anchor="middle" font-family="Spline Sans Mono" font-size="11" letter-spacing="2" fill="#c9d6e3" opacity=".55">${NAMES[i].toUpperCase()}</text></g>
      <g class="sgrave" id="gr${i}" opacity="0" transform="translate(${p.x} ${p.y}) scale(${sc})"><path d="M-20 0 L-20 -52 Q-20 -76 0 -76 Q20 -76 20 -52 L20 0Z" fill="#1a212c" stroke="rgba(201,214,227,.25)"/></g>`;
    const shade = ROLE7[i] === "Shade";
    cards += `<g class="scard" id="c${i}"><g class="back"><rect x="-32" y="-46" width="64" height="92" rx="5" fill="#0f1622" stroke="rgba(255,181,71,.55)"/>${[0, 1, 2, 3, 4, 5, 6].map((r) => `<text x="-25" y="${-32 + r * 12}" font-family="Spline Sans Mono" font-size="7.5" fill="#c9d6e3" opacity=".42">${rnd(10)}</text>`).join("")}</g><g class="front" opacity="0"><rect x="-32" y="-46" width="64" height="92" rx="5" fill="${shade ? "#3a1512" : "#efe6d2"}" stroke="${shade ? "#d0452f" : "#ffb547"}" stroke-width="1.5"/><text y="4" text-anchor="middle" font-family="Bodoni Moda" font-style="italic" font-size="14" fill="${shade ? "#ffb8a8" : "#1a1410"}">${ROLE7[i]}</text>${i === 0 ? '<text y="30" text-anchor="middle" font-family="Spline Sans Mono" font-size="6.5" letter-spacing="1" fill="#8a5a1c">ONLY YOU</text>' : ""}</g></g>`;
    chips += `<g class="chip" id="k${i}" opacity="0"><rect x="-56" y="-13" width="112" height="26" rx="13" fill="#0b111b" stroke="rgba(255,181,71,.7)"/><text y="4" text-anchor="middle" font-family="Spline Sans Mono" font-size="11" fill="#ffb547">0x${rnd(4)}…${rnd(4)}</text></g>`;
  }
  let ticks = "";
  for (let t = 0; t < 48; t++) {
    const a = (t / 48) * Math.PI * 2;
    const r2 = t % 4 ? 70 : 78;
    ticks += `<line x1="${Math.cos(a) * 64}" y1="${Math.sin(a) * 64}" x2="${Math.cos(a) * r2}" y2="${Math.sin(a) * r2}" stroke="#ffb547" stroke-width="1" opacity=".7"/>`;
  }
  const trees: [number, number, number][] = [[90, 560, 1.2], [240, 520, 0.8], [1430, 520, 1.1], [1540, 560, 1.3], [1060, 480, 0.7], [560, 490, 0.7]];
  return `<defs><linearGradient id="ll-sNight" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#05070b" stop-opacity="0"/><stop offset=".35" stop-color="#0d1626" stop-opacity=".6"/><stop offset="1" stop-color="#05070b"/></linearGradient>
    <linearGradient id="ll-sDawn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b2236" stop-opacity="0"/><stop offset=".45" stop-color="#8d4a32"/><stop offset="1" stop-color="#e49a55"/></linearGradient>
    <radialGradient id="ll-lampG"><stop offset="0" stop-color="#ffb547" stop-opacity=".9"/><stop offset="1" stop-color="#ffb547" stop-opacity="0"/></radialGradient><radialGradient id="ll-clearG"><stop offset="0" stop-color="#ff9a3d" stop-opacity=".25"/><stop offset="1" stop-color="#ff9a3d" stop-opacity="0"/></radialGradient><radialGradient id="ll-sigG"><stop offset="0" stop-color="#ffb547" stop-opacity=".35"/><stop offset="1" stop-color="#ffb547" stop-opacity="0"/></radialGradient></defs>
    <rect width="1600" height="900" fill="url(#ll-sNight)"/><rect id="dawnSky" width="1600" height="900" fill="url(#ll-sDawn)" opacity="0"/>
    <g id="land"><path d="M0 520 Q300 450 620 500 T1250 470 T1600 500 L1600 900 L0 900Z" fill="#0a0f17"/>${trees.map(([x, y, s]) => `<path transform="translate(${x} ${y}) scale(${s})" d="M0 -110 L26 -55 L13 -55 L33 -18 L-33 -18 L-13 -55 L-26 -55 Z" fill="#070b11"/>`).join("")}<path d="M0 640 Q400 590 800 615 T1600 605 L1600 900 L0 900Z" fill="#090d14"/><ellipse cx="800" cy="610" rx="620" ry="210" fill="url(#ll-clearG)"/>
    <g transform="translate(800 625) scale(.8)"><path d="M-22 0 Q-28 -56 0 -92 Q6 -52 26 -44 Q30 -18 22 0Z" fill="#ffb547"><animate attributeName="d" dur="1.4s" repeatCount="indefinite" values="M-22 0 Q-28 -56 0 -92 Q6 -52 26 -44 Q30 -18 22 0Z;M-22 0 Q-20 -60 4 -98 Q2 -50 24 -40 Q32 -20 22 0Z;M-22 0 Q-28 -56 0 -92 Q6 -52 26 -44 Q30 -18 22 0Z"/></path><path d="M-9 0 Q-12 -30 3 -52 Q9 -26 12 0Z" fill="#fff1c9"/></g></g>
    <g id="sigil" opacity="0" transform="translate(800 200)"><circle r="120" fill="url(#ll-sigG)"/><circle r="56" fill="#0b111b" stroke="#ffb547" stroke-width="1.5"/><g id="sring">${ticks}</g><circle r="86" fill="none" stroke="rgba(255,181,71,.35)" stroke-dasharray="3 7"/><text y="-4" text-anchor="middle" font-family="Bodoni Moda" font-style="italic" font-size="20" fill="#ffd9a3">Ciphervale.sol</text><text y="16" text-anchor="middle" font-family="Spline Sans Mono" font-size="8.5" letter-spacing="1.5" fill="#c9d6e3" opacity=".7">FHE.add · FHE.select · FHE.eq</text></g>
    ${figs}${chips}${cards}`;
}

const HERO_DARK = heroScene(false);
const HERO_LIT = heroScene(true);
const STORY = storyScene();

const CAPS: [string, string, React.ReactNode][] = [
  ["i", "Dealt in the dark", <>Seven cards leave the contract face down. The deck is shuffled by <code>FHE.randEuint32</code> — no dealer ever holds it.</>],
  ["ii", "Only you can read yours", "Your wallet decrypts your own card, in your browser. To everyone else — the host included — it stays ciphertext."],
  ["iii", "Every lantern lights", "Each living soul seals one target. Killer, shield, seer and farmer all send the same kind of ciphertext."],
  ["iv", "The contract reckons in the dark", "Shade marks are tallied, the shield applied, the vision computed — on ciphertexts, without opening a single one."],
  ["v", "Dawn breaks one seal", "Only the verdict is opened, and its KMS signature is checked onchain before the village believes it."],
  ["vi", "And at the end, every card", "When a side wins, every role and every night move is unsealed and audited. Anyone can replay the dark."],
];

const ROLES_CAST = [
  { n: "Shade", t: "1–2 per table", d: "Marks a victim each night, in perfect secrecy. Shades alone know their kin.", c: "#3a1714", e: "#ff6a4a", k: "shade", knows: "their kin", wins: "when Shades match the living" },
  { n: "Oracle", t: "one", d: "Looks upon a soul each night and learns, privately, whether a Shade hides there.", c: "#16253a", e: "#9fd1ff", k: "", knows: "one private vision a night", wins: "when every Shade is gone" },
  { n: "Warden", t: "one", d: "Shields one soul from the dark. Never the same soul two nights running.", c: "#16302a", e: "#a6e3c4", k: "", knows: "whom they shielded", wins: "when every Shade is gone" },
  { n: "Jester", t: "optional", d: "Wins only if the village banishes them. Then the game goes on without them.", c: "#3a2f14", e: "#ffd36a", k: "", knows: "only that they are the fool", wins: "if banished by day" },
  { n: "Villager", t: "the rest", d: "Argues by day, votes in secret, and sends a decoy each night that the chain cannot tell apart.", c: "#1d222b", e: "#c9d6e3", k: "", knows: "what is said aloud", wins: "when every Shade is gone" },
];

/** Letters as spans, so the title can dissolve into ciphertext letter by letter. */
const Chars = ({ text }: { text: string }) => (
  <>
    {text.split(" ").map((w, i, all) => (
      <span key={i}>
        {[...w].map((c, j) => (
          <span key={j} className="ch" data-o={c}>
            {c}
          </span>
        ))}
        {i < all.length - 1 ? " " : ""}
      </span>
    ))}
  </>
);

function Title({ kind }: { kind: "ghost" | "warm" }) {
  return (
    <h1 className={`ll-title ${kind}`} aria-hidden={kind === "warm"}>
      <span className="d">
        <Chars text="Nobody" />
      </span>
      <span className="d">
        <Chars text="knows" /> <span className="up"><Chars text="who" /></span>
      </span>
      <span className="d">
        <Chars text="the Shades are." />
      </span>
    </h1>
  );
}

// ---------------------------------------------------------------------------------------------
// Landing
// ---------------------------------------------------------------------------------------------

export function Landing({ open }: { open: (id: bigint) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const lenisRef = useRef<Lenis | null>(null);
  const go = (sel: string) => lenisRef.current?.scrollTo(sel, { duration: 1.8 });

  // Smooth scrolling, shared with ScrollTrigger; other parts of the app ask for chapters by event.
  useEffect(() => {
    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 0.9 });
    lenisRef.current = lenis;
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (t: number) => lenis.raf(t * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    const onGo = (e: Event) => lenis.scrollTo((e as CustomEvent<string>).detail, { duration: 1.8 });
    addEventListener("ll:scroll", onGo);
    return () => {
      removeEventListener("ll:scroll", onGo);
      gsap.ticker.remove(tick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  // The lantern over the hero and the living ciphertext behind it.
  useEffect(() => {
    const hero = root.current!.querySelector<HTMLElement>(".ll-hero")!;
    const pre = root.current!.querySelector<HTMLElement>(".ll-cipher")!;
    let cols = 0;
    let rows = 0;
    let grid: string[][] = [];
    const build = () => {
      cols = Math.ceil(innerWidth / 11.2);
      rows = Math.ceil(innerHeight / 19) + 2;
      grid = Array.from({ length: rows }, () => rnd(cols).split(""));
    };
    build();
    const cipherTimer = setInterval(() => {
      if (scrollY > innerHeight) return;
      for (let i = 0; i < cols * rows * 0.02; i++) grid[(Math.random() * rows) | 0][(Math.random() * cols) | 0] = HEX[(Math.random() * 16) | 0];
      pre.textContent = grid.map((r) => r.join("")).join("\n");
    }, 140);
    let mx = innerWidth * 0.62;
    let my = innerHeight * 0.42;
    let tx = mx;
    let ty = my;
    let idle = 0;
    let raf = 0;
    const move = (e: MouseEvent) => {
      const r = hero.getBoundingClientRect();
      tx = e.clientX - r.left;
      ty = e.clientY - r.top;
      idle = performance.now();
    };
    const loop = (t: number) => {
      if (performance.now() - idle > 2600) {
        tx = innerWidth * (0.5 + 0.28 * Math.sin(t / 2300));
        ty = innerHeight * (0.42 + 0.16 * Math.sin(t / 1700));
      }
      mx += (tx - mx) * 0.09;
      my += (ty - my) * 0.09;
      hero.style.setProperty("--x", `${mx}px`);
      hero.style.setProperty("--y", `${my}px`);
      hero.style.setProperty("--r", `${250 + Math.sin(t / 300) * 6 + Math.sin(t / 97) * 3}px`);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    addEventListener("mousemove", move);
    addEventListener("resize", build);
    return () => {
      clearInterval(cipherTimer);
      cancelAnimationFrame(raf);
      removeEventListener("mousemove", move);
      removeEventListener("resize", build);
    };
  }, []);

  // Every scroll-driven animation lives in one context, reverted on unmount.
  useLayoutEffect(() => {
    const ctx = gsap.context((self) => {
      const q = self.selector!;
      const el = (s: string) => root.current!.querySelector<HTMLElement>(s)!;

      // Hero: the title dissolves into ciphertext.
      const titles = [...root.current!.querySelectorAll(".ll-title")].map((h) => [...h.querySelectorAll<HTMLElement>(".ch")]);
      const thr = titles[0].map((_, k) => {
        const x = Math.sin(k * 12.9898 + 4.1) * 43758.5453;
        return x - Math.floor(x);
      });
      let lastP = -1;
      ScrollTrigger.create({
        trigger: el(".ll-hero"),
        start: "top top",
        end: "bottom top",
        onUpdate: (st) => {
          const p = st.progress;
          if (Math.abs(p - lastP) < 0.004) return;
          lastP = p;
          titles.forEach((l) => l.forEach((s, k) => (s.textContent = p * 1.35 > thr[k] ? HEX[(Math.random() * 16) | 0] : s.dataset.o!)));
        },
      });
      gsap.to(q(".ll-hero-copy, .ll-stats, .ll-hint"), { y: -90, opacity: 0, ease: "none", scrollTrigger: { trigger: el(".ll-hero"), start: "top top", end: "55% top", scrub: true } });
      gsap.to(q(".ll-title-wrap"), { y: -120, ease: "none", scrollTrigger: { trigger: el(".ll-hero"), start: "top top", end: "bottom top", scrub: true } });

      // Bridge: an ember falls along a thread, the words light one by one.
      const bridge = el(".ll-bridge");
      gsap.fromTo(q(".ll-bridge .thread"), { scaleY: 0 }, { scaleY: 1, ease: "none", scrollTrigger: { trigger: bridge, start: "top 80%", end: "bottom 40%", scrub: true } });
      gsap.fromTo(q(".ll-bridge .ember"), { y: 0 }, { y: () => bridge.offsetHeight, ease: "none", scrollTrigger: { trigger: bridge, start: "top 80%", end: "bottom top", scrub: true } });
      gsap.fromTo(q(".ll-bridge p span"), { opacity: 0.12, filter: "blur(6px)" }, { opacity: 1, filter: "blur(0px)", stagger: 0.1, ease: "none", scrollTrigger: { trigger: bridge, start: "top 70%", end: "center 45%", scrub: true } });
      gsap.to(q(".ll-bridge > div:last-child"), { opacity: 0, y: -60, ease: "none", scrollTrigger: { trigger: bridge, start: "center 30%", end: "bottom top", scrub: true } });

      // The night, told by scrolling.
      const capSel = (i: number) => q(`.ll-cap[data-i="${i}"]`);
      gsap.set(q(".ll-cap"), { autoAlpha: 0, y: 40 });
      gsap.set(q(".scard"), { x: 800, y: 600, scale: 0, transformOrigin: "50% 50%" });
      gsap.set(q("#land, .sfig"), { opacity: 0 });
      for (let i = 0; i < N; i++) gsap.set(q(`#k${i}`), { x: sp(i).x + 23 * fs(i), y: sp(i).y - 24 * fs(i) });
      const rail = [...root.current!.querySelectorAll(".ll-rail span")];
      const story = gsap.timeline({
        defaults: { ease: "power2.inOut" },
        scrollTrigger: {
          trigger: el(".ll-stage"),
          start: "top top",
          end: "+=7600",
          scrub: 1,
          pin: true,
          onUpdate: (st) => {
            const k = Math.min(5, Math.floor(st.progress * 6.6));
            rail.forEach((r, j) => {
              r.classList.toggle("on", j === k && st.progress < 0.93);
              r.classList.toggle("past", j < k);
            });
          },
        },
      });
      const capIn = (i: number, at: string | number) => story.to(capSel(i), { autoAlpha: 1, y: 0, duration: 0.45 }, at);
      const capOut = (i: number, at: string) => story.to(capSel(i), { autoAlpha: 0, y: -40, duration: 0.35 }, at);
      const flip = (i: number, at: string, s: number) => {
        story.to(q(`#c${i}`), { scaleX: 0, duration: 0.18, ease: "power1.in" }, at);
        story.set(q(`#c${i} .back`), { opacity: 0 }, `${at}+=.18`);
        story.set(q(`#c${i} .front`), { opacity: 1 }, `${at}+=.18`);
        story.to(q(`#c${i}`), { scaleX: s, duration: 0.18, ease: "power1.out" }, `${at}+=.18`);
      };
      const idOf = (t: Element) => Number(t.id.slice(1));
      story.to(q("#land"), { opacity: 1, duration: 0.6 }, 0).to(q(".sfig"), { opacity: 1, duration: 0.4, stagger: 0.06 }, 0.2);
      story.addLabel("s1", 0.7);
      capIn(0, "s1");
      story.to(q(".scard"), { x: (_i: number, t: Element) => sp(idOf(t)).x, y: (_i: number, t: Element) => cardY(idOf(t)), scale: (_i: number, t: Element) => cs(idOf(t)), rotation: (_i: number, t: Element) => (idOf(t) - 3) * 3, duration: 1.1, stagger: 0.1, ease: "power3.out" }, "s1+=.15");
      capOut(0, "s1+=1.9");
      story.addLabel("s2", "s1+=2.2");
      capIn(1, "s2");
      story.to(q(".sfig:not(#f0), .scard:not(#c0)"), { opacity: 0.22, duration: 0.4 }, "s2");
      story.to(q("#c0"), { y: cardY(0) - 120, scale: 1.9, rotation: 0, duration: 0.55 }, "s2+=.2");
      flip(0, "s2+=.8", 1.9);
      capOut(1, "s2+=1.8");
      story.addLabel("s3", "s2+=2.1");
      capIn(2, "s3");
      story.to(q(".sfig, .scard"), { opacity: 1, duration: 0.4 }, "s3").to(q("#c0"), { y: cardY(0), scale: cs(0), duration: 0.5 }, "s3");
      story.to(q(".sfig .lamp"), { fill: "#ffb547", duration: 0.15, stagger: 0.14 }, "s3+=.4").to(q(".sfig .lhalo"), { opacity: 1, duration: 0.15, stagger: 0.14 }, "s3+=.4");
      story.to(q(".chip"), { opacity: 1, y: "-=70", duration: 0.4, stagger: 0.14 }, "s3+=.5");
      capOut(2, "s3+=2");
      story.addLabel("s4", "s3+=2.3");
      capIn(3, "s4");
      story.to(q("#sigil"), { opacity: 1, duration: 0.5 }, "s4").to(q(".chip"), { x: 800, y: 200, scale: 0.3, opacity: 0, duration: 0.8, stagger: 0.07, ease: "power2.in" }, "s4+=.4");
      story.to(q("#sring"), { rotation: 300, svgOrigin: "0 0", duration: 1.8, ease: "none" }, "s4+=.2");
      capOut(3, "s4+=2");
      story.addLabel("s5", "s4+=2.3");
      capIn(4, "s5");
      story.to(q("#dawnSky"), { opacity: 1, duration: 0.9 }, "s5").to(q("#sigil"), { opacity: 0, duration: 0.6 }, "s5").to(q(".sfig .lhalo"), { opacity: 0, duration: 0.5 }, "s5");
      story.to(q("#f2"), { opacity: 0, duration: 0.5 }, "s5+=.5").to(q("#gr2"), { opacity: 1, duration: 0.5 }, "s5+=.6");
      flip(2, "s5+=.7", cs(2));
      story.to(q(".ll-sv"), { autoAlpha: 1, duration: 0.5 }, "s5+=.9");
      capOut(4, "s5+=2");
      story.to(q(".ll-sv"), { autoAlpha: 0, duration: 0.3 }, "s5+=2");
      story.addLabel("s6", "s5+=2.3");
      capIn(5, "s6");
      [1, 3, 4, 5, 6].forEach((i, k) => flip(i, `s6+=${0.25 + k * 0.18}`, cs(i)));
      story.to(q("#c3, #c6"), { y: "-=24", duration: 0.4 }, "s6+=1.4");
      capOut(5, "s6+=2.2");
      // Bridge to the cast: dusk returns, the cards line up and drift left like a deck being passed on.
      story.addLabel("s7", "s6+=2.5");
      story.to(q("#dawnSky"), { opacity: 0, duration: 0.8 }, "s7").to(q(".sfig, .sgrave, #land"), { opacity: 0, duration: 0.7 }, "s7");
      story.to(q(".scard"), { x: (_i: number, t: Element) => 340 + idOf(t) * 150, y: 470, rotation: 0, scale: 1.25, duration: 0.8, ease: "power3.inOut" }, "s7+=.2");
      story.to(q(".scard"), { x: "-=1900", duration: 1.3, stagger: 0.05, ease: "power2.in" }, "s7+=1.2");

      // The cast slides sideways.
      const track = el(".ll-track");
      const sideways = gsap.to(track, {
        x: () => -(track.scrollWidth - innerWidth),
        ease: "none",
        scrollTrigger: { trigger: el(".ll-cast"), start: "top top", end: () => `+=${track.scrollWidth - innerWidth}`, scrub: 1, pin: true, invalidateOnRefresh: true },
      });
      q(".ll-rolep").forEach((p: Element) => ScrollTrigger.create({ trigger: p, containerAnimation: sideways, start: "left 70%", toggleClass: "onlit" }));
      gsap.from(q(".ll-cast-intro > *"), { x: 160, opacity: 0, stagger: 0.12, ease: "power2.out", scrollTrigger: { trigger: el(".ll-cast"), start: "top 85%", end: "top 10%", scrub: true } });
      gsap.from(q(".ll-seatp > div"), { scale: 0.85, opacity: 0, ease: "none", scrollTrigger: { trigger: el(".ll-seatp"), containerAnimation: sideways, start: "left 90%", end: "center 55%", scrub: true } });

      // Tables, revealed by the lantern's light.
      const tables = el(".ll-tables");
      gsap.fromTo(tables, { clipPath: "circle(0% at 50% 0%)" }, { clipPath: "circle(150% at 50% 0%)", ease: "none", scrollTrigger: { trigger: tables, start: "top bottom", end: "top 25%", scrub: true } });
      ScrollTrigger.create({ trigger: tables, start: "top 55%", onEnter: () => tables.classList.add("inview") });

      // Chapter rail: created last, once every pinned section has its spacer.
      const chapters = el(".ll-chapters");
      const fill = el(".ll-chapters .line i");
      const marks = [...chapters.querySelectorAll("button")];
      const ranges = [el(".ll-hero"), el(".ll-story"), el(".ll-cast").parentElement!, tables].map((t) => ScrollTrigger.create({ trigger: t, start: "top 55%", end: "bottom 55%" }));
      ScrollTrigger.create({
        start: 0,
        end: "max",
        onUpdate: (st) => {
          const y = st.scroll();
          chapters.classList.toggle("show", y > innerHeight * 0.5);
          fill.style.height = `${st.progress * 100}%`;
          let k = 0;
          ranges.forEach((r, j) => {
            if (y >= r.start) k = j;
          });
          marks.forEach((m, j) => m.classList.toggle("on", j === k));
        },
      });
    }, root);
    return () => ctx.revert();
  }, []);

  return (
    <main className="ll-landing" ref={root}>
      <nav className="ll-chapters" aria-label="Chapters">
        <div className="line">
          <i />
        </div>
        {[
          ["Prologue", ".ll-hero"],
          ["One night", "#ll-rite"],
          ["The cast", "#ll-cast"],
          ["Your seat", "#ll-tables"],
        ].map(([label, sel]) => (
          <button key={label} onClick={() => go(sel)}>
            {label}
          </button>
        ))}
      </nav>

      <section className="ll-hero">
        <div className="ll-layer">
          <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: HERO_DARK }} />
        </div>
        <div className="ll-layer ll-unlit">
          <pre className="ll-cipher" aria-hidden="true" />
        </div>
        <div className="ll-title-wrap">
          <Title kind="ghost" />
        </div>
        <div className="ll-layer ll-lit" aria-hidden="true">
          <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: HERO_LIT }} />
          <div className="ll-title-wrap">
            <Title kind="warm" />
          </div>
        </div>
        <div className="ll-halo" />
        <div className="ll-stats">
          <div>
            <b>5–8</b>souls per table
          </div>
          <div>
            <b>0</b>roles anyone else can read
          </div>
          <div>
            <b>100%</b>verdicts verified onchain
          </div>
        </div>
        <div className="ll-hero-copy">
          <div className="kicker">A hidden-role game · sealed onchain</div>
          <p>
            Every role, every night move and every ballot in Ciphervale is <em>ciphertext</em>. The contract plays the village in
            the dark. Only <em>your own lantern</em> can read your own secret.
          </p>
          <div className="ctas">
            <button className="ll-fire" onClick={() => go("#ll-tables")}>
              Take a seat
            </button>
            <button className="ll-ghost" onClick={() => go("#ll-rite")}>
              Watch a night unfold
            </button>
          </div>
        </div>
        <div className="ll-hint">
          Everything here is ciphertext
          <br />— except under <b>your lantern</b>
        </div>
      </section>

      <section className="ll-bridge">
        <div className="thread" />
        <div className="ember" />
        <div>
          <p>
            {"Tonight, seven souls gather by the fire. Two of them are not what they seem.".split(" ").map((w, i) => (
              <Fragment key={i}>
                <span>{w}</span>{" "}
              </Fragment>
            ))}
          </p>
          <small>Keep scrolling — we play one night together</small>
        </div>
      </section>

      <section className="ll-story" id="ll-rite">
        <div className="ll-stage">
          <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" dangerouslySetInnerHTML={{ __html: STORY }} />
          {CAPS.map(([n, h, p], i) => (
            <div className="ll-cap" data-i={i} key={n}>
              <div className="cnum">{n}</div>
              <h3>{h}</h3>
              <p>{p}</p>
            </div>
          ))}
          <div className="ll-rail">
            {["Deal", "Read", "Night", "Reckon", "Dawn", "Unmask"].map((t) => (
              <span key={t}>{t}</span>
            ))}
          </div>
          <div className="ll-sv">
            <small>Dawn · night the first</small>
            <h3>Ashwick fell in the night.</h3>
            <p>
              He was the <b>Warden</b>.
            </p>
            <div className="proof">✓ decryption verified onchain · FHE.checkSignatures</div>
          </div>
        </div>
      </section>

      <section className="ll-cast" id="ll-cast">
        <div className="ll-track">
          <div className="ll-cast-intro">
            <div className="kicker">The cast</div>
            <h2>
              Now, meet
              <br />
              <em>who they were.</em>
            </h2>
            <p>Five kinds of soul sit at a table. In a real game you will only ever know one of them for certain: your own.</p>
          </div>
          {ROLES_CAST.map((r) => (
            <div className={`ll-rolep ${r.k}`} key={r.n}>
              <div className="tag">{r.t}</div>
              <h3>{r.n}</h3>
              <p>{r.d}</p>
              <div className="knows">
                <b>Knows:</b> {r.knows}. <b>Wins:</b> {r.wins}.
              </div>
              <div className="big">{r.n}</div>
              <svg className="figb" viewBox="0 0 150 230" aria-hidden="true">
                <path d="M75 8 C40 8 26 46 28 86 L14 230 L136 230 L122 86 C124 46 110 8 75 8Z" fill={r.c} />
                <ellipse cx="75" cy="76" rx="26" ry="32" fill="#05070b" />
                <circle cx="65" cy="76" r="3" fill={r.e} />
                <circle cx="85" cy="76" r="3" fill={r.e} />
              </svg>
            </div>
          ))}
          <div className="ll-seatp">
            <div>
              <div className="lantern-big">
                <i />
              </div>
              <h2>
                Your lantern
                <br />
                is waiting.
              </h2>
              <p>Open a table or join one below. Short on friends? Fill the empty seats with bots that only see their own card.</p>
              <button className="ll-fire" onClick={() => go("#ll-tables")}>
                Find a table ↓
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="ll-tables" id="ll-tables">
        <div>
          <h2>Lanterns lit tonight</h2>
          {IS_DEPLOYED ? <TableList open={open} /> : <p className="ll-empty">Contracts are not deployed yet.</p>}
        </div>
        {IS_DEPLOYED && <CreateTable open={open} />}
      </section>
    </main>
  );
}

// ---------------------------------------------------------------------------------------------
// Tables (live from Sepolia)
// ---------------------------------------------------------------------------------------------

function TableList({ open }: { open: (id: bigint) => void }) {
  const { data, isLoading } = useGames();
  const { address } = useAccount();
  const rows = (data ?? []).filter((g) => g.phase !== Phase.Cancelled);
  // The list changes the page height; let the pinned sections re-measure.
  useEffect(() => {
    ScrollTrigger.refresh();
  }, [rows.length]);
  if (isLoading) return <p className="ll-empty">Reading the valley…</p>;
  if (!rows.length) return <p className="ll-empty">No tables yet. Light the first one.</p>;
  return (
    <div>
      {rows.slice(0, 12).map((g) => (
        <TableRow key={g.id.toString()} g={g} mine={g.players.some((p) => p.toLowerCase() === address?.toLowerCase())} open={open} />
      ))}
    </div>
  );
}

function TableRow({ g, mine, open }: { g: LobbyRow; mine: boolean; open: (id: bigint) => void }) {
  const openSeat = g.phase === Phase.Lobby;
  return (
    <button className="ll-trow" onClick={() => open(g.id)} title={`host ${shortAddr(g.host)}`}>
      <span className="no">№ {g.id.toString()}</span>
      <span className="ll-flames">
        {[...Array(g.maxPlayers).keys()].map((i) => (
          <i key={i} className={i < g.playerCount ? "on" : ""} style={{ transitionDelay: `${i * 70}ms` }} />
        ))}
      </span>
      <span className={`st ${openSeat ? "open" : ""}`}>
        {PHASE_LABEL[g.phase]}
        {g.withJester && <span className="tag">jester</span>}
      </span>
      <span>{g.entryFee > 0n ? `${formatVale(g.entryFee)} VALE` : "free"}</span>
      <span className="go">{mine ? "Your seat →" : openSeat ? "Take a seat →" : "Watch →"}</span>
    </button>
  );
}

function CreateTable({ open }: { open: (id: bigint) => void }) {
  const { isConnected } = useAccount();
  const client = usePublicClient();
  const tx = useGameTx();
  const [max, setMax] = useState(7);
  const [times, setTimes] = useState<[number, number]>([90, 150]);
  const [fee, setFee] = useState("");
  const [jester, setJester] = useState(false);

  async function create() {
    const amount = fee ? parseUnits(fee, 6) : 0n;
    const hash = await tx.send("createGame", [max, times[0], times[1], amount ? TOKEN : "0x0000000000000000000000000000000000000000", amount, jester]);
    if (hash) {
      // Take the id from the receipt; a load-balanced RPC may still serve stale state right after mining.
      const receipt = await client!.getTransactionReceipt({ hash });
      const [created] = parseEventLogs({ abi: GAME_ABI, logs: receipt.logs, eventName: "GameCreated" }) as unknown as { args: { gameId: bigint } }[];
      open(created.args.gameId);
    }
  }

  return (
    <div className="ll-open">
      <h3>Open a table</h3>
      <div className="ll-field">
        <span className="lbl">Souls · {max >= 7 ? "2 Shades" : "1 Shade"}</span>
        <div className="ll-seg">
          {[5, 6, 7, 8].map((n) => (
            <button key={n} className={max === n ? "on" : ""} onClick={() => setMax(n)}>
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="ll-field">
        <span className="lbl">Night · Day (seconds)</span>
        <div className="ll-seg">
          {([[60, 90], [90, 150], [120, 240], [180, 360]] as [number, number][]).map((t) => (
            <button key={t[0]} className={times[0] === t[0] ? "on" : ""} onClick={() => setTimes(t)}>
              {t[0]} · {t[1]}
            </button>
          ))}
        </div>
      </div>
      <div className="ll-field">
        <label htmlFor="ll-fee">Entry fee (confidential VALE)</label>
        <input id="ll-fee" inputMode="decimal" placeholder="0 — free table" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^0-9.]/g, ""))} />
      </div>
      <div className="ll-field">
        <button className={`ll-toggle ${jester ? "on" : ""}`} onClick={() => setJester(!jester)} aria-pressed={jester}>
          <i />
          <span>
            Invite a <b>Jester</b>, who wins only if the village banishes them. The game then goes on.
          </span>
        </button>
      </div>
      <button className="ll-fire" style={{ width: "100%", marginTop: 8 }} disabled={!isConnected || tx.busy} onClick={create}>
        {!isConnected ? "Connect a wallet first" : tx.busy ? "Lighting…" : "Light the table"}
      </button>
      {tx.error && <p className="error">{tx.error}</p>}
      <p className="fine" style={{ marginTop: 14 }}>
        With a fee, players join with an encrypted ERC-7984 transfer. Winners split the encrypted pot.
      </p>
    </div>
  );
}
