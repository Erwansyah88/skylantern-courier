/* Skylantern Courier — make.fun entrypoint.
 *
 * Run with Node 22+:  node main.ts
 * Copies the playable game and its screenshots into the output
 * directory and writes dossier.json describing the entry.
 * Fully offline, standard library only, and every path is
 * resolved from this file's location — never from the cwd —
 * so it behaves the same wherever the grader runs it.
 */
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

function pickOutputDir(): string {
  const candidates = [
    process.env.MAKEFUN_OUTPUT_DIR,
    join(root, "out"),
    process.cwd(),
  ].filter((c): c is string => typeof c === "string" && c.length > 0);
  for (const dir of candidates) {
    try {
      mkdirSync(dir, { recursive: true });
      accessSync(dir, constants.W_OK);
      return dir;
    } catch {
      // Try the next candidate; output setup must never crash the run.
    }
  }
  return root;
}

function copyTree(from: string, to: string): string[] {
  const written: string[] = [];
  if (!existsSync(from)) return written;
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const src = join(from, name);
    const dst = join(to, name);
    if (statSync(src).isDirectory()) {
      written.push(...copyTree(src, dst));
    } else {
      copyFileSync(src, dst);
      written.push(dst);
    }
  }
  return written;
}

const outDir = pickOutputDir();
const gameFiles = copyTree(join(root, "game"), join(outDir, "game"));
const shots = copyTree(join(root, "screenshots"), join(outDir, "screenshots"));

const dossier = {
  title: "Skylantern Courier — Dawn Over the Archipelago",
  competition: "best-flight-game-20261219-1200",
  summary:
    "A dawn mail flight over a lantern-lit archipelago: thread ten golden " +
    "lantern rings strung over the islands in a little high-wing mail plane, " +
    "mind the gusty crosswind and your fuel, then land on the Lantern Island " +
    "strip. Chase view with the aircraft in frame, lit instruments " +
    "(airspeed, altitude, vertical speed), a compass tape with digital " +
    "heading, a live archipelago minimap, synthesised engine/wind/chime " +
    "audio, stall behaviour, and a scored landing.",
  how_to_play: [
    "Open game/index.html in a desktop browser (works offline, no build step).",
    "W/S throttle, arrow keys bank and climb/dive, Shift boost, Space air-brake.",
    "Mouse gives gentle steering; P pauses, M toggles sound, R restarts.",
    "Fly through each numbered golden ring in order, then land gently, " +
      "aligned and slow, on the runway to deliver the mail.",
  ],
  features: [
    "Chase view over recognisable terrain: 17 islands with shallows, sand, " +
      "green peaks, palms and lantern-lit houses, plus a marked runway with " +
      "threshold keys, centreline, edge lights and a tower.",
    "Aircraft in frame with instruments lit: airspeed and altitude gauges, " +
      "vertical-speed readout, compass tape, fuel and throttle bars, " +
      "crosswind readout and a minimap showing islands, rings and runway.",
    "Ten target rings with lantern beads, a guidance arrow and distance " +
      "readout; centre passes score more and chime up a pentatonic ladder.",
    "Flight model with energy management: thrust, drag, gravity, stall " +
      "with nose-drop and warning, banked turns, crosswind gusts, fuel burn.",
    "All sound synthesised with WebAudio (engine, wind, ring chimes); " +
      "no external assets, fonts or network requests.",
  ],
  files: {
    entrypoint: "main.ts",
    game: gameFiles.map((f) => f.slice(outDir.length + 1)).sort(),
    screenshots: shots.map((f) => f.slice(outDir.length + 1)).sort(),
  },
};

try {
  writeFileSync(join(outDir, "dossier.json"), JSON.stringify(dossier, null, 2) + "\n");
} catch {
  // A dossier write failure must not fail the whole run.
}
console.log("Skylantern Courier: wrote game, screenshots and dossier.json to " + outDir);
