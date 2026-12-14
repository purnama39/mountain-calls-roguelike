// When the Mountain Calls — node entrypoint (main.ts).
// Runs a deterministic seeded autoplay (the expedition bot in bot.ts) and
// writes a run transcript to $MAKEFUN_OUTPUT_DIR/entry.txt (default /output).
// Same seed always yields the same transcript (run_deterministic-safe).
import { mkdirSync, writeFileSync } from 'node:fs';
import { newGame, render, hud, visibleTiles } from './engine.ts';
import { stepBot } from './bot.ts';

function playSeed(seed: string, maxTurns: number): string {
  const st = newGame(seed);
  st.quest.known = true; // the bot plays with the clue known (clue text is in the log)
  const lines: string[] = [];
  lines.push(`--- seed ${seed} ---`);
  lines.push(st.log[st.log.length - 1]);
  let snapshots = 0;
  while (!st.dead && !st.won && st.turn < maxTurns) {
    stepBot(st);
    if (st.turn % 120 === 0 && snapshots < 4) {
      snapshots++;
      lines.push(hud(st));
      lines.push(render(st, visibleTiles(st)));
    }
    if (st.dead) break;
  }
  const questDone = st.quest.kind === 'relic' ? st.relicHeld : st.quest.kind === 'curse' ? st.curseBroken : st.beastSlain;
  if (!st.won) lines.push('last events:', ...st.log.slice(-12));
  lines.push(`RESULT seed=${seed} outcome=${st.won ? 'VICTORY' : st.dead ? 'DEATH' : 'TIMEOUT'} turn=${st.turn} hp=${st.hp} quest=${questDone} region=${st.region + 1}/9 gear=${[...st.gear].join('+') || 'none'}`);
  return lines.join('\n');
}

function main(): void {
  const seeds = ['first-ascent', 'north-ridge', 'silent-hollow'];
  const report = seeds.map(s => playSeed(s, 1200)).join('\n\n');
  const transcript = [
    'WHEN THE MOUNTAIN CALLS — THE ASCII ROGUELIKE',
    'Deterministic autoplay transcript (3 seeds, expedition bot).',
    '',
    report,
    '',
    'HOW TO PLAY (browser client):',
    '  open index.html (or run: npx tsx client.ts) — move with hjkl or arrows,',
    '  a attack, r rest, e eat, g quest clue. Gear gates dangers: chasms need rope,',
    '  ice needs crampons, cursed fog needs lantern or talisman, the Beast wants a pike.',
  ].join('\n');
  console.log(transcript);
  const dir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  try {
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/entry.txt`, transcript + '\n');
  } catch (e) {
    console.error(`note: could not write ${dir}/entry.txt: ${e}`);
  }
}

main();
