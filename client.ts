// When the Mountain Calls — browser client (run with npx tsx client.ts,
// or bundle with esbuild and open index.html). Keyboard-driven ASCII UI.
import { newGame, tryMove, attackHere, rest, eatRation, region, render, hud,
  visibleTiles, log as addLog, type GameState } from './engine.ts';

declare const process: { argv: string[] } | undefined;

function screen(st: GameState, seen: Set<string>): string {
  return `${hud(st)}\n\n${render(st, seen)}\n\n[log]\n${st.log.slice(-6).map(l => `  ${l}`).join('\n')}\n\nkeys: h/j/k/l or arrows move · a attack · r rest · e eat · n new seed`;
}

function runTerminal(): void {
  const st = newGame(String(process!.argv[2] || 'first-ascent'));
  const seenAll = new Set<string>();
  let out = '';
  const draw = () => {
    for (const t of visibleTiles(st)) seenAll.add(t);
    out = screen(st, seenAll);
  };
  draw();
  process!.stdout.write(`\x1b[2J\x1b[H${out}`);
  if (typeof process!.stdin.setRawMode === 'function') {
    process!.stdin.setRawMode(true);
  }
  process!.stdin.on('data', (buf: Buffer) => {
    const key = buf.toString();
    if (key === 'q' || key === '\x03') { process!.exit(0); }
    if (key === 'a') attackHere(st);
    else if (key === 'r') rest(st);
    else if (key === 'e') eatRation(st);
    else if (key === 'h' || key === '\x1b[D') tryMove(st, -1, 0);
    else if (key === 'l' || key === '\x1b[C') tryMove(st, 1, 0);
    else if (key === 'k' || key === '\x1b[A') tryMove(st, 0, -1);
    else if (key === 'j' || key === '\x1b[B') tryMove(st, 0, 1);
    draw();
    process!.stdout.write(`\x1b[2J\x1b[H${out}`);
  });
}

// Browser (window defined): DOM UI with keydown listener.
function runBrowser(): void {
  const st = newGame('first-ascent');
  const seenAll = new Set<string>();
  const pre = document.getElementById('game')!;
  const draw = () => {
    for (const t of visibleTiles(st)) seenAll.add(t);
    pre.textContent = screen(st, seenAll);
    if (st.dead) pre.textContent += '\n\nYOU DIED. Reload for a new climb.';
    if (st.won) pre.textContent += '\n\nVICTORY. The mountain lets you go. Reload to climb again.';
  };
  draw();
  window.addEventListener('keydown', (ev) => {
    const k = ev.key;
    if (k === 'a') attackHere(st);
    else if (k === 'r') rest(st);
    else if (k === 'e') eatRation(st);
    else if (k === 'h' || k === 'ArrowLeft') tryMove(st, -1, 0);
    else if (k === 'l' || k === 'ArrowRight') tryMove(st, 1, 0);
    else if (k === 'k' || k === 'ArrowUp') tryMove(st, 0, -1);
    else if (k === 'j' || k === 'ArrowDown') tryMove(st, 0, 1);
    else return;
    ev.preventDefault();
    draw();
  });
}

const hasWindow = typeof window !== 'undefined';
if (hasWindow) runBrowser();
else runTerminal();
