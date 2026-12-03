// Geometry of the valley scene (viewBox 1000 x 700).

export const SCENE_W = 1000;
export const SCENE_H = 700;
export const FIRE = { x: 500, y: 420 };

/** Position of a seat as percentages of the scene box. */
export function seatPosition(seat: number, count: number) {
  const angle = (-90 + (360 / count) * seat) * (Math.PI / 180);
  const x = FIRE.x + 330 * Math.cos(angle);
  const y = FIRE.y + 178 * Math.sin(angle);
  return { left: (x / SCENE_W) * 100, top: (y / SCENE_H) * 100, depth: y };
}
