// Expedition bot: deterministic autoplay policy used by main.ts demos.
import { tryMove, attackHere, rest, eatRation, region, type GameState } from './engine.ts';

const DIRS: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1]];

interface Pt { x: number; y: number; }

export function bfsPath(st: GameState, goal: Pt): Array<[number, number]> | null {
  const a = region(st);
  const key = (x: number, y: number) => y * a.w + x;
  const prev = new Map<number, number>();
  const startK = key(st.px, st.py);
  prev.set(startK, -1);
  const q: number[] = [startK];
  while (q.length) {
    const cur = q.shift()!;
    const cx = cur % a.w, cy = (cur / a.w) | 0;
    if (cx === goal.x && cy === goal.y) {
      const path: Array<[number, number]> = [];
      let c = cur;
      while (prev.get(c) !== -1) {
        const p = prev.get(c)!;
        path.push([(c % a.w) - (p % a.w), ((c / a.w) | 0) - ((p / a.w) | 0)]);
        c = p;
      }
      return path.reverse();
    }
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= a.w || ny >= a.h) continue;
      const t = a.tiles[ny][nx];
      if (t === '#' || (t === '^' && !st.gear.has('rope'))) continue;
      const k = key(nx, ny);
      if (!prev.has(k)) { prev.set(k, cur); q.push(k); }
    }
  }
  return null;
}

export function nearestGate(st: GameState): Pt {
  const a = region(st);
  const gates: Pt[] = [];
  for (let y = 0; y < a.h; y++) {
    const x = a.tiles[y].indexOf('G');
    if (x >= 0) gates.push({ x, y });
  }
  gates.sort((p, q) => (Math.abs(p.x - st.px) + Math.abs(p.y - st.py)) - (Math.abs(q.x - st.px) + Math.abs(q.y - st.py)));
  const near = gates[0];
  if (near && Math.abs(near.x - st.px) + Math.abs(near.y - st.py) > 1) return near;
  return gates[1] || near || { x: 1, y: 1 };
}

export function farGate(st: GameState, dir: number): Pt {
  const a = region(st);
  for (let y = 0; y < a.h; y++) {
    const x = a.tiles[y].indexOf('G');
    if (x >= 0) {
      if (dir > 0 && y > a.h / 2) return { x, y };
      if (dir < 0 && y <= a.h / 2) return { x, y };
    }
  }
  return nearestGate(st);
}

export function questDone(st: GameState): boolean {
  return st.quest.kind === 'relic' ? st.relicHeld : st.quest.kind === 'curse' ? st.curseBroken : st.beastSlain;
}

// The bot's current objective tile in the active region (or null).
export function currentGoal(st: GameState): Pt | null {
  const a = region(st);
  const items: Pt[] = [];
  for (const [k] of a.items) items.push({ x: Number(k.split(',')[0]), y: Number(k.split(',')[1]) });
  // gear first: nearest loose item in this region
  items.sort((p, q) => (Math.abs(p.x - st.px) + Math.abs(p.y - st.py)) - (Math.abs(q.x - st.px) + Math.abs(q.y - st.py)));
  if (!questDone(st) && st.region === st.quest.targetRegion) {
    for (let y = 0; y < a.h; y++) {
      const x = a.tiles[y].findIndex(t => t === '★' || t === 'A' || t === 'L');
      if (x < 0) continue;
      // check we can actually complete it here; else fetch gear first
      const canComplete = st.quest.kind === 'relic'
        || (st.quest.kind === 'curse' && st.gear.has('talisman'))
        || (st.quest.kind === 'beast' && st.gear.has('pike'));
      if (canComplete) return { x, y };
      break;
    }
  }
  if (questDone(st) && st.region === 8) {
    for (let y = 1; y < a.h; y++) {
      const x = a.tiles[y].indexOf('G');
      if (x >= 0) return { x, y };
    }
  }
  if (items.length && !questDone(st)) return items[0];
  if (questDone(st)) {
    if (st.region === 8) return nearestGate(st);
    return farGate(st, 1);
  }
  if (st.region !== 8) return farGate(st, st.region < st.quest.targetRegion ? 1 : -1);
  return nearestGate(st);
}

function safeFleeScore(st: GameState, x: number, y: number): number {
  let minD = 99;
  for (const m of st.mobs) {
    if (m.hp > 0 && m.region === st.region) minD = Math.min(minD, Math.abs(m.x - x) + Math.abs(m.y - y));
  }
  return minD;
}

export function stepBot(st: GameState): void {
  const a = region(st);
  const adjMob = st.mobs.find(m => m.hp > 0 && m.region === st.region
    && Math.abs(m.x - st.px) + Math.abs(m.y - st.py) === 1);
  if (adjMob) {
    const brave = st.gear.has('pike') || st.hp >= 7 || adjMob.hp <= 1;
    if (brave && st.stamina > 0) { attackHere(st); return; }
    // prefer a safe step that also follows the BFS path to the goal
    const goal = currentGoal(st);
    const path = goal ? bfsPath(st, goal) : null;
    if (path && path.length) {
      const nx = st.px + path[0][0], ny = st.py + path[0][1];
      const t = a.tiles[ny]?.[nx];
      if (t && t !== '#' && t !== '^' && safeFleeScore(st, nx, ny) >= 2) { tryMove(st, path[0][0], path[0][1]); return; }
    }
    let best: { dx: number; dy: number; score: number } | null = null;
    for (const [dx, dy] of DIRS) {
      const nx = st.px + dx, ny = st.py + dy;
      const t = a.tiles[ny]?.[nx];
      if (!t || t === '#' || t === '^' || nx < 1 || ny < 1 || nx >= a.w - 1 || ny >= a.h - 1) continue;
      const s = safeFleeScore(st, nx, ny);
      if (!best || s > best.score) best = { dx, dy, score: s };
    }
    if (best && best.score >= 2 && st.stamina > 0) { tryMove(st, best.dx, best.dy); return; }
    attackHere(st); return; // cornered or exhausted: fight (attacks cost no stamina)
  }
  if (st.stamina < 2) { rest(st); return; }
  if (st.hp < st.maxHp - 3 && st.rationsLeft > 0) { eatRation(st); return; }
  // heal up fully before pressing on (resting fills stamina, then heals HP)
  if (st.hp < st.maxHp) { rest(st); return; }
  // top up stamina while healthy (resting restores 3 stamina per rest)
  if (st.stamina < st.maxStamina && st.hp >= st.maxHp) { rest(st); return; }
  const goal = currentGoal(st);
  if (goal) {
    const path = bfsPath(st, goal);
    if (path && path.length) { tryMove(st, path[0][0], path[0][1]); return; }
  }
  rest(st);
}
