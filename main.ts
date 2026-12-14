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

function dossier(seeds: Array<{ seed: string; report: string }>): string {
  return JSON.stringify({
    game: 'When the Mountain Calls — The ASCII Roguelike',
    kind: 'roguelike',
    art: 'plain ASCII glyphs (original work; no external asset packs used)',
    engine: 'TypeScript, zero dependencies, seeded mulberry32 RNG (same seed = same mountain)',
    structure: {
      regions: 9,
      regionNames: ['Foothill Trail', 'Pine Shelf', 'Scree Fields', 'Cold Springs', 'Wind Gap', 'Frozen Ledges', 'Cloud Terrace', 'Cursed Hollow', 'Summit Gate'],
      questsPerSeed: ['recover a relic (★)', 'break a curse at the altar (A) with a talisman', 'drive out the Beast of the Pass from its lair (L) with an iron pike'],
      winCondition: 'complete the seed quest, then stand on the Summit Gate in region 9',
      deathEndsRun: true,
      passChangesOnTurnBack: 'broken curses stay broken, altars stay spent, slain beasts stay dead',
    },
    gear: {
      rope: 'cross chasms and climb sheer faces',
      crampons: 'walk ice safely, no stamina bleed',
      lantern: 'see in cursed fog, cures fog blindness damage',
      talisman: 'breaks the curse at the altar; cursed pilgrims recoil from it',
      pike: 'melee damage 2 instead of 1',
      rations: 'three meals: +4 HP and full stamina each',
      cloak: 'halves blizzard and avalanche damage',
    },
    dangers: ['chasms (^) — impassable without rope', 'ice (~) — slow and stamina-draining without crampons', 'cursed fog in the quest region — blinds and bites without lantern/talisman', 'blizzards — once per region visit, cloak halves them', 'wolves, harpies, ice trolls, cursed pilgrims — they chase, lunge and can miss'],
    tacticalChoices: 'every ordinary encounter is a choice: fight (spend stamina, risk HP), flee (mobs chase, lunge with 60% hit chance), rest to heal or top stamina (mobs close in), eat a ration, or route around dangers using gear — the encounter math makes fighting a troll without a pike or low HP a losing trade, so gear and routing decide fights before they start',
    clues: 'one true per-seed clue names the quest and hints the target region',
    controls: { move: 'hjkl or arrows', attack: 'a', rest: 'r', eat: 'e' },
    autoplayVerification: seeds,
  }, null, 2);
}

function main(): void {
  const seeds = ['first-ascent', 'north-ridge', 'silent-hollow'];
  const reports = seeds.map(s => ({ seed: s, report: playSeed(s, 1200) }));
  const report = reports.map(r => r.report).join('\n\n');
  const dossierText = dossier(reports.map(r => ({ seed: r.seed, summary: r.report.split('\n').find(l => l.startsWith('RESULT')) || '' })));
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
    writeFileSync(`${dir}/dossier.json`, dossierText + '\n');
  } catch (e) {
    console.error(`note: could not write ${dir}/entry.txt: ${e}`);
  }
}

main();
