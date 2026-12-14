// When the Mountain Calls — core engine (TypeScript, stdlib only).
// Seeded roguelike: nine mountain regions, one quest per seed, gear-gated dangers.

export type RNG = () => number;

export function mulberry32(seed: number): RNG {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------------------------------------------------------------- tiles
export const T = {
  FLOOR: '.', SNOW: ',', SCREE: ':', ICE: '~', WALL: '#', CHASM: '^',
  WATER: '=', CAMP: 'C', GATE: 'G', RELIC: '★', BEAST_LAIR: 'L',
  ALTAR: 'A', TREE: 'T',
} as const;
export type Tile = string;

export const WALKABLE: Record<string, boolean> = {
  '.': true, ',': true, ':': true, '~': true, 'C': true, 'G': true,
  '★': true, 'L': true, 'A': true, 'T': true,
};
export const SLOW: Record<string, number> = { ',': 0, ':': 1, '~': 2, '.': 0 };

// ---------------------------------------------------------------- gear
export type GearId = 'rope' | 'crampons' | 'lantern' | 'talisman' | 'pike' | 'rations' | 'cloak';
export interface GearDef { id: GearId; name: string; glyph: string; desc: string; }
export const GEAR: Record<GearId, GearDef> = {
  rope:      { id: 'rope',      name: 'rope',      glyph: 'r', desc: 'Cross chasms and climb sheer faces.' },
  crampons:  { id: 'crampons',  name: 'crampons',  glyph: 'c', desc: 'Walk ice safely; ice stops slowing you.' },
  lantern:   { id: 'lantern',   name: 'lantern',   glyph: 'l', desc: 'See in fog and caves; cures curse-fog blindness.' },
  talisman:  { id: 'talisman',  name: 'talisman',  glyph: 't', desc: 'Breaks curses and wards cursed beasts.' },
  pike:      { id: 'pike',      name: 'iron pike', glyph: 'p', desc: 'Deal 2 damage in melee instead of 1.' },
  rations:   { id: 'rations',   name: 'rations',   glyph: 'f', desc: 'Three meals: restore 4 stamina each.' },
  cloak:     { id: 'cloak',     name: 'storm cloak', glyph: 'w', desc: 'Halve blizzard and avalanche damage.' },
};

// ---------------------------------------------------------------- map
export interface Region {
  index: number;
  name: string;
  w: number; h: number;
  tiles: Tile[][];         // [y][x]
  items: Map<string, GearId>;
  known: boolean;          // clue revealed?
}
export interface Mob {
  id: number; kind: string; glyph: string; x: number; y: number; region: number;
  hp: number; maxHp: number; dmg: number; cursed: boolean; asleep: boolean;
}
export interface GameState {
  seed: string;
  quest: { kind: 'relic' | 'curse' | 'beast'; clue: string; targetRegion: number };
  regions: Region[];
  region: number;
  px: number; py: number;
  hp: number; maxHp: number;
  stamina: number; maxStamina: number;
  gear: Set<GearId>;
  rationsLeft: number;
  mobs: Mob[];
  turn: number;
  log: string[];
  dead: boolean; won: boolean;
  curseBroken: boolean; relicHeld: boolean; beastSlain: boolean;
  seenBlizzard: boolean;
  blizzardSeen: Set<number>;
}

const REGION_NAMES = [
  'Foothill Trail', 'Pine Shelf', 'Scree Fields', 'Cold Springs', 'Wind Gap',
  'Frozen Ledges', 'Cloud Terrace', 'Cursed Hollow', 'Summit Gate',
];

function genRegion(r: RNG, index: number): Region {
  const w = 40 + ((r() * 8) | 0), h = 20 + ((r() * 6) | 0);
  const tiles: Tile[][] = [];
  for (let y = 0; y < h; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < w; x++) {
      const e = r();
      row.push(e < 0.10 ? T.WALL : e < 0.30 ? T.SNOW : e < 0.45 ? T.SCREE : e < 0.55 ? T.ICE : e < 0.58 ? T.TREE : T.FLOOR);
    }
    tiles.push(row);
  }
  // Border walls
  for (let x = 0; x < w; x++) { tiles[0][x] = T.WALL; tiles[h - 1][x] = T.WALL; }
  for (let y = 0; y < h; y++) { tiles[y][0] = T.WALL; tiles[y][w - 1] = T.WALL; }
  // Chasms: guaranteed obstacles that demand rope; keep density low
  const chasms = 2 + ((r() * 3) | 0);
  for (let i = 0; i < chasms; i++) {
    const cx = 4 + ((r() * (w - 8)) | 0), cy = 2 + ((r() * (h - 4)) | 0);
    const len = 2 + ((r() * 3) | 0);
    const horiz = r() < 0.5;
    for (let k = 0; k < len; k++) {
      const x = horiz ? cx + k : cx, y = horiz ? cy : cy + k;
      if (x > 0 && x < w - 1 && y > 0 && y < h - 1) tiles[y][x] = T.CHASM;
    }
  }
  const items = new Map<string, GearId>();
  return { index, name: REGION_NAMES[index], w, h, tiles, items, known: false };
}

function connectRegions(regions: Region[], r: RNG): Map<number, [number, number][]> {
  // Trail gates: carve openings in vertical walls between adjacent regions
  // Regions are conceptually walked 0..8; each pair shares a gate tile.
  const gates = new Map<number, [number, number][]>();
  for (let i = 0; i < regions.length - 1; i++) {
    const a = regions[i], b = regions[i + 1];
    const ga: [number, number] = [2 + ((r() * (a.w - 4)) | 0), a.h - 1];
    const gb: [number, number] = [2 + ((r() * (b.w - 4)) | 0), 0];
    a.tiles[ga[1]][ga[0]] = T.GATE;
    b.tiles[gb[1]][gb[0]] = T.GATE;
    // clear the approach so gates are never sealed by walls or chasms
    for (const reg of [a, b]) {
      for (const [gx, gy] of (reg === a ? [ga] : [gb]) as Array<[number, number]>) {
        const inner = gy === 0 ? gy + 1 : gy - 1;
        for (const [tx, ty] of [[gx, inner], [gx - 1, inner], [gx + 1, inner], [gx, gy]] as Array<[number, number]>) {
          if (reg.tiles[ty]?.[tx] !== undefined && reg.tiles[ty][tx] !== T.GATE) reg.tiles[ty][tx] = T.FLOOR;
        }
      }
    }
    gates.set(i, [ga, gb]);
  }
  // carve a guaranteed trail inside each region: top gate -> bottom gate,
  // so every region is always traversable no matter what generation did
  for (const reg of regions) {
    let topX = -1, botX = -1;
    for (let x = 0; x < reg.w; x++) {
      if (reg.tiles[0][x] === T.GATE) topX = x;
      if (reg.tiles[reg.h - 1][x] === T.GATE) botX = x;
    }
    if (topX < 0 || botX < 0) continue;
    for (let y = 1; y < reg.h - 1; y++) {
      const t = (y - 1) / (reg.h - 3);
      const x = Math.round(topX + (botX - topX) * t);
      if (reg.tiles[y][x] === T.WALL || reg.tiles[y][x] === T.CHASM) reg.tiles[y][x] = T.FLOOR;
    }
  }
  return gates;
}

function scatter(a: Region, r: RNG, id: GearId, count = 1): void {
  for (let i = 0; i < count; i++) {
    for (let tries = 0; tries < 200; tries++) {
      const x = 1 + ((r() * (a.w - 2)) | 0), y = 1 + ((r() * (a.h - 2)) | 0);
      if (WALKABLE[a.tiles[y][x]] && !a.items.has(`${x},${y}`)) {
        a.items.set(`${x},${y}`, id);
        break;
      }
    }
  }
}

export function newGame(seed: string): GameState {
  const r = mulberry32(hashSeed(seed));
  const questKinds: Array<'relic' | 'curse' | 'beast'> = ['relic', 'curse', 'beast'];
  const kind = questKinds[(r() * 3) | 0];
  const targetRegion = 3 + ((r() * 5) | 0); // somewhere mid-pass
  const clues = {
    relic: [
      'A hermit mutters: "The relic sleeps where the springs run cold."',
      'Crows wheel over the high shelf — they nest on shining things.',
      'A carved sign: BEYOND THE LEDGES, A LIGHT THAT DOES NOT FADE.',
    ],
    curse: [
      'Fog with a voice in it drifts down from the hollow.',
      'A pilgrim coughs black snow: "The hollow below the terrace is sick."',
      'Ink on the chapel wall: THE HOLLOW BREATHES. TAKE THE CHARM.',
    ],
    beast: [
      'Shepherds: "Something with too many legs denned past the gap."',
      'Torn harnesses litter the scree — the lair is close to them.',
      'A hunter scratched WOLF-KING, LEDGES, in the ice with a nail.',
    ],
  };
  const clue = clues[kind][(r() * 3) | 0];

  const regions: Region[] = [];
  for (let i = 0; i < 9; i++) regions.push(genRegion(r, i));
  connectRegions(regions, r);

  // Gear economy: rope and crampons early, quest tools mid, luxury late.
  scatter(regions[1], r, 'rope', 1);
  scatter(regions[2], r, 'crampons', 1);
  scatter(regions[2], r, 'rations', 1);
  if (kind === 'curse') { scatter(regions[4], r, 'talisman', 1); scatter(regions[5], r, 'lantern', 1); }
  if (kind === 'relic') { scatter(regions[4], r, 'lantern', 1); scatter(regions[6], r, 'pike', 1); }
  if (kind === 'beast') { scatter(regions[3], r, 'pike', 1); scatter(regions[5], r, 'cloak', 1); }
  scatter(regions[6], r, 'cloak', 1);
  scatter(regions[7], r, 'rations', 1);

  // Quest site furniture
  const tgt = regions[targetRegion];
  if (kind === 'relic') { place(tgt, r, T.RELIC); }
  if (kind === 'curse') { place(tgt, r, T.ALTAR); }
  if (kind === 'beast') { place(tgt, r, T.BEAST_LAIR); }
  place(regions[8], r, T.GATE);

  const st: GameState = {
    seed, quest: { kind, clue, targetRegion }, regions, region: 0,
    px: 2, py: 2, hp: 10, maxHp: 10, stamina: 8, maxStamina: 8,
    gear: new Set(), rationsLeft: 0, mobs: [], turn: 0, log: [],
    dead: false, won: false, curseBroken: false, relicHeld: false,
    beastSlain: false, seenBlizzard: false, blizzardSeen: new Set(),
  };
  st.log.push(`The mountain calls. Quest of this seed: ${kind}. ${clue}`);
  ensureReachable(regions);
  spawnMobs(st, r);
  return st;
}

// Flood fill each region from its two gates; relocate anything unreachable.
function ensureReachable(regions: Region[]): void {
  for (const reg of regions) {
    const starts: Array<[number, number]> = [];
    for (let y = 0; y < reg.h; y++) {
      for (let x = 0; x < reg.w; x++) {
        if (reg.tiles[y][x] === T.GATE) starts.push([x, y]);
      }
    }
    const seen = new Set<string>();
    const q = starts.slice();
    for (const [x, y] of q) seen.add(`${x},${y}`);
    while (q.length) {
      const [x, y] = q.shift()!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= reg.w || ny >= reg.h) continue;
        const k = `${nx},${ny}`;
        if (seen.has(k)) continue;
        if (!WALKABLE[reg.tiles[ny][nx]]) continue;
        seen.add(k);
        q.push([nx, ny]);
      }
    }
    // relocate quest tiles
    const questTiles: Tile[] = [T.RELIC, T.ALTAR, T.BEAST_LAIR];
    for (const qt of questTiles) {
      for (let y = 0; y < reg.h; y++) {
        const x = reg.tiles[y].indexOf(qt);
        if (x < 0) continue;
        if (seen.has(`${x},${y}`)) continue;
        reg.tiles[y][x] = T.FLOOR;
        for (let tries = 0; tries < 400; tries++) {
          const nx = 1 + ((hashSeed(`${reg.index}:${x}:${y}:${tries}`) % (reg.w - 2)) | 0);
          const ny = 1 + ((hashSeed(`${reg.index}:${y}:${x}:${tries}b`) % (reg.h - 2)) | 0);
          if (WALKABLE[reg.tiles[ny][nx]] && seen.has(`${nx},${ny}`) && reg.tiles[ny][nx] !== T.GATE) {
            reg.tiles[ny][nx] = qt;
            break;
          }
        }
      }
    }
    // relocate items
    for (const [k, id] of [...reg.items]) {
      if (seen.has(k)) continue;
      reg.items.delete(k);
      for (let tries = 0; tries < 400; tries++) {
        const nx = 1 + ((hashSeed(`${reg.index}:i:${k}:${tries}`) % (reg.w - 2)) | 0);
        const ny = 1 + ((hashSeed(`${reg.index}:j:${k}:${tries}`) % (reg.h - 2)) | 0);
        const kk = `${nx},${ny}`;
        if (WALKABLE[reg.tiles[ny][nx]] && seen.has(kk) && !reg.items.has(kk) && reg.tiles[ny][nx] !== T.GATE) {
          reg.items.set(kk, id);
          break;
        }
      }
    }
    // relocate mobs handled implicitly: mobs on unreachable tiles just idle
  }
}

function place(a: Region, r: RNG, tile: Tile): void {
  for (let tries = 0; tries < 300; tries++) {
    const x = 3 + ((r() * (a.w - 6)) | 0), y = 3 + ((r() * (a.h - 6)) | 0);
    if (WALKABLE[a.tiles[y][x]]) { a.tiles[y][x] = tile; return; }
  }
}

const MOB_KINDS = [
  { kind: 'wolf', glyph: 'w', hp: 3, dmg: 1 },
  { kind: 'ice troll', glyph: 'i', hp: 6, dmg: 2 },
  { kind: 'harpy', glyph: 'h', hp: 2, dmg: 1 },
  { kind: 'cursed pilgrim', glyph: 'z', hp: 4, dmg: 1, cursed: true },
];
let mobSeq = 0;
export function spawnMobs(st: GameState, r: RNG): void {
  for (let i = 1; i < st.regions.length - 1; i++) {
    const a = st.regions[i];
    const n = 1 + ((r() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const def = MOB_KINDS[(r() * MOB_KINDS.length) | 0];
      for (let tries = 0; tries < 200; tries++) {
        const x = 1 + ((r() * (a.w - 2)) | 0), y = 1 + ((r() * (a.h - 2)) | 0);
        if (WALKABLE[a.tiles[y][x]] && a.tiles[y][x] !== T.GATE) {
          st.mobs.push({ id: ++mobSeq, kind: def.kind, glyph: def.glyph, x, y, region: i,
            hp: def.hp, maxHp: def.hp, dmg: def.dmg, cursed: !!def.cursed, asleep: r() < 0.4 });
          break;
        }
      }
    }
  }
}

// ---------------------------------------------------------------- mechanics
export function region(st: GameState): Region { return st.regions[st.region]; }

export function visibleTiles(st: GameState): Set<string> {
  const a = region(st);
  const out = new Set<string>();
  const rad = st.gear.has('lantern') && fogHere(st) ? 6 : 7;
  for (let dy = -rad; dy <= rad; dy++) {
    for (let dx = -rad; dx <= rad; dx++) {
      if (dx * dx + dy * dy <= rad * rad) {
        const x = st.px + dx, y = st.py + dy;
        if (x >= 0 && y >= 0 && x < a.w && y < a.h) out.add(`${x},${y}`);
      }
    }
  }
  return out;
}

export function fogHere(st: GameState): boolean {
  return st.quest.kind === 'curse' && st.region === st.quest.targetRegion && !st.curseBroken;
}

export function log(st: GameState, msg: string): void {
  st.log.push(msg);
  if (st.log.length > 200) st.log.shift();
}

export interface MoveResult { ok: boolean; note?: string; }

export function tryMove(st: GameState, dx: number, dy: number): MoveResult {
  if (st.dead || st.won) return { ok: false };
  const a = region(st);
  const nx = st.px + dx, ny = st.py + dy;
  if (nx < 0 || ny < 0 || nx >= a.w || ny >= a.h) return { ok: false };
  const t = a.tiles[ny][nx];
  if (t === T.WALL) return { ok: false };
  if (t === T.CHASM) {
    if (st.gear.has('rope')) {
      if (st.stamina < 1) return { ok: false, note: 'Too exhausted to rope across. Rest first.' };
      st.stamina -= 1;
      st.px = nx; st.py = ny; st.turn++;
      log(st, 'You rope across the chasm.');
      afterMove(st);
      return { ok: true };
    }
    return { ok: false, note: 'A black chasm. You need rope to cross.' };
  }
  if (t === T.ICE && !st.gear.has('crampons') && st.stamina >= 1) {
    st.stamina -= 1; // ice is slow and risky without crampons
  }
  if (st.stamina < 1) {
    if (st.rationsLeft > 0) { st.rationsLeft--; st.stamina = st.maxStamina; st.hp = Math.min(st.maxHp, st.hp + 4); log(st, 'You eat a ration.'); }
    else if (st.hp > 1) { st.hp -= 1; st.stamina = 2; log(st, 'Starving: you push on and lose 1 HP.'); }
    else { st.dead = true; log(st, 'You collapse on the trail. The mountain keeps you.'); return { ok: false }; }
  }
  const cost = t === T.ICE ? (st.gear.has('crampons') ? 1 : 2) : t === T.SCREE ? 2 : 1;
  st.stamina -= Math.max(0, cost - 1);
  st.px = nx; st.py = ny; st.turn++;
  if (t === T.GATE) {
    // move to the connected region; step one tile inside so we don't stand on the gate
    const nextIdx = ny === 0 ? st.region - 1 : st.region + 1;
    if (nextIdx < 0 || nextIdx >= st.regions.length) return { ok: false };
    const other = st.regions[nextIdx];
    let gx = -1, gy = -1;
    for (let y = 0; y < other.h && gx < 0; y++) {
      const x = other.tiles[y].indexOf(T.GATE);
      if (x >= 0) { gx = x; gy = y; }
    }
    if (gx < 0) return { ok: false };
    st.region = nextIdx;
    st.px = gx;
    st.py = gy === 0 ? 1 : other.h - 2;
    if (other.tiles[st.py][st.px] === T.WALL || other.tiles[st.py][st.px] === T.CHASM) {
      for (let d = 1; d < other.w - 1; d++) {
        if (other.tiles[st.py][d] !== T.WALL && other.tiles[st.py][d] !== T.CHASM) { st.px = d; break; }
      }
    }
    log(st, `You pass the gate into ${other.name}.`);
    afterMove(st);
    return { ok: true };
  }
  afterMove(st);
  return { ok: true };
}

export function afterMove(st: GameState): void {
  const a = region(st);
  const key = `${st.px},${st.py}`;
  const t = a.tiles[st.py][st.px];
  // pick up items
  const item = a.items.get(key);
  if (item) {
    a.items.delete(key);
    if (item === 'rations') {
      st.rationsLeft += 3;
      log(st, 'You find rations: three meals packed in wax cloth.');
    } else {
      st.gear.add(item);
      log(st, `You find: ${GEAR[item].name}. ${GEAR[item].desc}`);
    }
  }
  // quest tiles
  if (t === T.RELIC && st.quest.kind === 'relic') {
    st.relicHeld = true;
    a.tiles[st.py][st.px] = T.FLOOR;
    log(st, 'You lift the mountain relic. Its weight feels right. Now reach the Summit Gate.');
  }
  if (t === T.ALTAR && st.quest.kind === 'curse') {
    if (st.gear.has('talisman')) {
      st.curseBroken = true;
      a.tiles[st.py][st.px] = T.FLOOR;
      log(st, 'You set the talisman on the altar. The cursed fog thins and the voice goes quiet.');
    } else {
      log(st, 'A cracked altar breathes cursed fog. Without a talisman you can only cough and leave.');
      if (!st.gear.has('lantern')) {
        st.hp -= 1;
        log(st, 'The fog bites: 1 damage. Find a lantern or a talisman.');
        if (st.hp <= 0) { st.dead = true; log(st, 'The fog takes you.'); }
      }
    }
  }
  if (t === T.BEAST_LAIR && st.quest.kind === 'beast') {
    bossFight(st);
  }
  // blizzard hazard: at most once per region visit
  const visitKey = `${st.region}:${st.blizzardSeen.has(st.region)}`;
  if (!st.blizzardSeen.has(st.region)) {
    const rr = mulberry32(hashSeed(st.seed) ^ (st.region * 7919) ^ st.turn);
    if (rr() < 0.15) {
      st.blizzardSeen.add(st.region);
      st.seenBlizzard = true;
      const dmg = st.gear.has('cloak') ? 1 : 2;
      st.hp -= dmg;
      st.stamina = Math.max(0, st.stamina - 1);
      log(st, `A blizzard slams the pass! ${dmg} damage${st.gear.has('cloak') ? ' (cloak halved it)' : ''}.`);
      if (st.hp <= 0) { st.dead = true; log(st, 'The storm buries you.'); }
    }
  }
  void visitKey;
  checkWin(st);
}

export function bossFight(st: GameState): void {
  const lair = region(st);
  if (st.quest.kind !== 'beast') return;
  const beast = { kind: 'the Beast of the Pass', glyph: 'B', hp: 8, dmg: 2 };
  log(st, 'The lair stirs. The Beast of the Pass rises, all spine and hunger!');
  let beastHp = beast.hp;
  while (beastHp > 0 && !st.dead) {
    const myDmg = st.gear.has('pike') ? 2 : 1;
    if (st.stamina < 1) {
      if (st.rationsLeft > 0) { st.rationsLeft--; st.stamina = st.maxStamina; log(st, 'You gulp a ration mid-fight.'); }
      else { st.hp -= beast.dmg; log(st, 'Exhausted, you take a raking hit.'); if (st.hp <= 0) { st.dead = true; log(st, 'The Beast wins. The pass is silent again.'); return; } }
    } else {
      st.stamina -= 1;
      beastHp -= myDmg;
      log(st, `You strike with your ${st.gear.has('pike') ? 'iron pike' : 'hands'} for ${myDmg}. Beast at ${beastHp}.`);
    }
    if (beastHp > 0) {
      let bd = beast.dmg;
      if (st.gear.has('cloak')) bd = 1;
      st.hp -= bd;
      log(st, `The Beast hits you for ${bd}.`);
      if (st.hp <= 0) { st.dead = true; log(st, 'The Beast wins. The pass is silent again.'); return; }
    }
  }
  st.beastSlain = true;
  lair.tiles[st.py][st.px] = T.FLOOR;
  log(st, 'The Beast of the Pass falls. The shepherds will sing of this. Reach the Summit Gate.');
  checkWin(st);
}

export function checkWin(st: GameState): void {
  if (st.dead || st.won) return;
  const a = region(st);
  const atGate = a.tiles[st.py][st.px] === T.GATE || st.region === 8;
  const questDone = st.quest.kind === 'relic' ? st.relicHeld
    : st.quest.kind === 'curse' ? st.curseBroken
    : st.beastSlain;
  if (atGate && questDone && st.region === 8) {
    st.won = true;
    log(st, 'You plant your quest-mark on the Summit Gate cairn. The mountain lets you go. VICTORY.');
  }
}

export function rest(st: GameState): void {
  if (st.dead || st.won) return;
  st.turn++;
  if (st.stamina < st.maxStamina) st.stamina = Math.min(st.maxStamina, st.stamina + 3);
  else if (st.rationsLeft > 0) { st.rationsLeft--; st.hp = Math.min(st.maxHp, st.hp + 4); log(st, 'You eat a ration and heal.'); }
  else if (st.hp < st.maxHp) { st.hp = Math.min(st.maxHp, st.hp + 1); log(st, 'You rest and recover 1 HP.'); }
  else log(st, 'You rest. The wind talks to itself.');
  // mobs get a free turn while you sleep
  mobTurns(st, true);
}

export function eatRation(st: GameState): void {
  if (st.rationsLeft > 0) {
    st.rationsLeft--;
    st.stamina = st.maxStamina;
    st.hp = Math.min(st.maxHp, st.hp + 4);
    log(st, 'You eat a ration. Warmth returns.');
    st.turn++;
    mobTurns(st, true);
  } else log(st, 'No rations left.');
}

export function mobTurns(st: GameState, playerResting: boolean): void {
  for (const m of st.mobs) {
    if (m.hp <= 0) continue;
    if (m.region !== st.region) continue;
    if (m.asleep) { if (mulberry32(m.id * 131 + st.turn)() < 0.3) m.asleep = false; continue; }
    const dist = Math.abs(m.x - st.px) + Math.abs(m.y - st.py);
    if (dist > 5) continue;
    if (dist === 1) {
      const hitRoll = mulberry32(hashSeed(st.seed) ^ (m.id * 7717) ^ st.turn * 31)();
      const dmg = (m.cursed && st.gear.has('talisman')) || hitRoll > 0.6 ? 0 : m.dmg;
      if (m.cursed && st.gear.has('talisman')) log(st, `The ${m.kind} recoils from your talisman.`);
      else if (dmg === 0) log(st, `The ${m.kind} lunges and misses.`);
      if (dmg > 0) { st.hp -= dmg; log(st, `The ${m.kind} hits you for ${dmg}.`); }
      if (st.hp <= 0) { st.dead = true; log(st, `A ${m.kind} ends your climb.`); return; }
    } else if (dist <= 9) {
      const sx = Math.sign(st.px - m.x), sy = Math.sign(st.py - m.y);
      const a = region(st);
      const tryX = WALKABLE[a.tiles[m.y]?.[m.x + sx]] && a.tiles[m.y][m.x + sx] !== T.CHASM;
      const tryY = WALKABLE[a.tiles[m.y + sy]?.[m.x]] && a.tiles[m.y + sy][m.x] !== T.CHASM;
      if (tryX) m.x += sx; else if (tryY) m.y += sy;
    }
  }
}

export function attackHere(st: GameState): void {
  if (st.dead || st.won) return;
  const targets = st.mobs.filter(m => m.hp > 0 && m.region === st.region && Math.abs(m.x - st.px) + Math.abs(m.y - st.py) === 1);
  if (targets.length === 0) { log(st, 'You swing at thin air.'); st.turn++; return; }
  const m = targets[0];
  const dmg = st.gear.has('pike') ? 2 : 1;
  m.hp -= dmg;
  m.asleep = false;
  log(st, `You hit the ${m.kind} for ${dmg}.`);
  if (m.hp <= 0) {
    log(st, `The ${m.kind} is down.`);
    if (st.quest.kind === 'beast' && m.kind.includes('troll') && st.region === st.quest.targetRegion) {
      log(st, 'A larger shape behind it growls... the lair itself must be faced.');
    }
  } else {
    const hitRoll = mulberry32(hashSeed(st.seed) ^ (m.id * 991) ^ st.turn * 17)();
    const dmgBack = (m.cursed && st.gear.has('talisman')) || hitRoll > 0.6 ? 0 : m.dmg;
    if (m.cursed && st.gear.has('talisman')) log(st, `The ${m.kind} recoils from your talisman.`);
    else if (dmgBack === 0) log(st, `The ${m.kind} swings wide.`);
    if (dmgBack > 0) { st.hp -= dmgBack; log(st, `The ${m.kind} hits you for ${dmgBack}.`); }
    if (st.hp <= 0) { st.dead = true; log(st, `A ${m.kind} ends your climb.`); return; }
  }
  st.turn++;
  mobTurns(st, false);
}

export function render(st: GameState, seen: Set<string>): string {
  const a = region(st);
  const rows: string[] = [];
  for (let y = 0; y < a.h; y++) {
    let row = '';
    for (let x = 0; x < a.w; x++) {
      if (x === st.px && y === st.py) { row += '@'; continue; }
      if (!seen.has(`${x},${y}`)) { row += ' '; continue; }
      const mob = st.mobs.find(m => m.hp > 0 && m.region === st.region && m.x === x && m.y === y);
      if (mob) { row += mob.glyph; continue; }
      const it = a.items.get(`${x},${y}`);
      if (it) { row += GEAR[it].glyph.toUpperCase(); continue; }
      row += a.tiles[y][x];
    }
    rows.push(row);
  }
  return rows.join('\n');
}

export function hud(st: GameState): string {
  const a = region(st);
  const questDone = st.quest.kind === 'relic' ? st.relicHeld : st.quest.kind === 'curse' ? st.curseBroken : st.beastSlain;
  const gearList = [...st.gear].map(g => GEAR[g].name).join(', ') || 'none';
  return [
    `== When the Mountain Calls == seed:${st.seed}  turn:${st.turn}`,
    `${a.name} (region ${st.region + 1}/9)   HP:${st.hp}/${st.maxHp}  STA:${st.stamina}/${st.maxStamina}  rations:${st.rationsLeft}`,
    `Quest: ${st.quest.kind} — ${questDone ? 'DONE, reach the Summit Gate (region 9)' : 'in progress'}   target region: ${st.quest.known ? st.quest.targetRegion + 1 : '?'}`,
    `Gear: ${gearList}${fogHere(st) ? '   [CURSED FOG — vision and HP at risk]' : ''}`,
  ].join('\n');
}
