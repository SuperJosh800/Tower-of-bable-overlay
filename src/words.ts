// The game's words (public/words.json, built by scripts/build-words.py) and what a rack can make.

export type Resource = "wood" | "crystal" | "ore";
const RESOURCE: Record<string, Resource> = { w: "wood", c: "crystal", o: "ore" };

export interface Tower {
  kind: "tower";
  word: string;
  power: number;
  health: number;
  armor: number;
  damage: number;
  /** Seconds between attacks. */
  interval: number;
  range: number;
  specials: [string, number][];
}

export interface Harvester {
  kind: "harvester";
  word: string;
  power: number;
  health: number;
  amount: number;
  /** Seconds between harvests. */
  interval: number;
  range: number;
  resources: Resource[];
  specials: [string, number][];
}

export interface Mod {
  kind: "mod";
  word: string;
  power: number;
  /** Adjectives (quality mods) change stats; verbs (action mods) mostly grant abilities. */
  verb: boolean;
  deltas: { stat: string; op: "add" | "mult" | "grant"; value: number }[];
}

export type Word = Tower | Harvester | Mod;

type Row = [string, string, number, ...unknown[]];

export function parseWords(rows: Row[]): Word[] {
  return rows.map((r): Word => {
    const [word, k, power] = r;
    if (k === "T") {
      const [, , , health, armor, damage, interval, range, specials] = r as [string, string, number, number, number, number, number, number, [string, number][]];
      return { kind: "tower", word, power, health, armor, damage, interval, range, specials };
    }
    if (k === "H") {
      const [, , , health, amount, interval, range, res, specials] = r as [string, string, number, number, number, number, number, string, [string, number][]];
      return { kind: "harvester", word, power, health, amount, interval, range, resources: [...res].map((c) => RESOURCE[c]!), specials };
    }
    const deltas = (r[3] as [string, "add" | "mult" | "grant", number][]).map(([stat, op, value]) => ({ stat, op, value }));
    return { kind: "mod", word, power, verb: k === "A", deltas };
  });
}

export async function loadWords(): Promise<Word[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}words.json`);
  return parseWords(((await res.json()) as { words: Row[] }).words);
}

/** Letters a–z in a rack, ignoring anything else (spaces, digits from tile values). */
export function rackLetters(text: string): string {
  return text.toLowerCase().replace(/[^a-z]/g, "");
}

function counts(s: string): Uint8Array {
  const c = new Uint8Array(26);
  for (let i = 0; i < s.length; i++) c[s.charCodeAt(i) - 97]!++;
  return c;
}

/** Every word the rack's tiles can spell, each tile used at most once. */
export function spellable(words: Word[], rack: string): Word[] {
  const have = counts(rackLetters(rack));
  const n = rack.length;
  return words.filter((w) => {
    if (w.word.length > n) return false;
    const need = new Uint8Array(26);
    for (let i = 0; i < w.word.length; i++) {
      const c = w.word.charCodeAt(i) - 97;
      if (++need[c]! > have[c]!) return false;
    }
    return true;
  });
}

/** One kind of thing you might want to build, and how to rank the words that make it. */
export interface Goal {
  id: string;
  group: "Resources" | "Towers" | "Modifiers";
  title: string;
  /** What it's for, in a few words. */
  hint: string;
  pick: (w: Word) => number | null;
}

const special = (w: Word, ...names: string[]) =>
  w.kind !== "mod" ? Math.max(0, ...w.specials.filter(([n]) => names.includes(n)).map(([, v]) => v)) || null : null;
const grants = (w: Word, ...stats: string[]) =>
  w.kind === "mod" && w.deltas.some((d) => stats.includes(d.stat)) ? w.power : null;
const harvests = (r: Resource) => (w: Word) =>
  w.kind === "harvester" && w.resources.includes(r) ? w.amount / w.interval : null;

/**
 * What to remind you about, in order. Harvesters rank by how fast they gather, towers with an
 * ability by how strong it is, and the rest by the word's power (the game's stat budget for it).
 */
export const GOALS: Goal[] = [
  { id: "wood", group: "Resources", title: "Wood", hint: "Buys a bigger rack", pick: harvests("wood") },
  { id: "crystal", group: "Resources", title: "Crystal", hint: "Upgrades letters", pick: harvests("crystal") },
  { id: "ore", group: "Resources", title: "Ore", hint: "Buys relics and rerolls", pick: harvests("ore") },
  { id: "strong", group: "Towers", title: "Strongest tower", hint: "Most power overall", pick: (w) => (w.kind === "tower" ? w.power : null) },
  { id: "damage", group: "Towers", title: "Damage", hint: "Most damage per second", pick: (w) => (w.kind === "tower" ? w.damage / w.interval : null) },
  { id: "tank", group: "Towers", title: "Tank", hint: "Health and armor, to hold the front", pick: (w) => (w.kind === "tower" ? w.health + w.armor * 10 : null) },
  { id: "heal", group: "Towers", title: "Healer", hint: "Heals buildings nearby", pick: (w) => special(w, "heal_aura") },
  { id: "splash", group: "Towers", title: "Splash", hint: "Hits groups", pick: (w) => special(w, "splash", "multishot", "chain", "pierce") },
  { id: "slow", group: "Towers", title: "Slow", hint: "Slows or stops enemies", pick: (w) => special(w, "slow", "slow_aura", "stun", "knockback") },
  { id: "burn", group: "Towers", title: "Burn and poison", hint: "Damage over time", pick: (w) => special(w, "burn_aura", "poison") },
  { id: "buff", group: "Towers", title: "Booster", hint: "Makes nearby towers stronger", pick: (w) => special(w, "dmg_buff_aura", "armor_buff_aura", "firerate_buff_aura") },
  { id: "mod-attack", group: "Modifiers", title: "More damage", hint: "Damage or attack speed", pick: (w) => grants(w, "damage", "attack_speed", "crit") },
  { id: "mod-tough", group: "Modifiers", title: "Tougher", hint: "Health or armor", pick: (w) => grants(w, "toughness", "armor") },
  { id: "mod-range", group: "Modifiers", title: "Range", hint: "Reaches further", pick: (w) => grants(w, "range") },
  { id: "mod-harvest", group: "Modifiers", title: "Faster harvest", hint: "For a harvester", pick: (w) => grants(w, "harvest_amount", "harvest_speed", "multi_harvest", "harvest_aura") },
  { id: "mod-heal", group: "Modifiers", title: "Adds healing", hint: "Gives a heal aura", pick: (w) => grants(w, "heal_aura") },
  { id: "mod-control", group: "Modifiers", title: "Adds slow or stun", hint: "Holds enemies back", pick: (w) => grants(w, "slow", "slow_aura", "stun") },
  {
    id: "mod-knockback", group: "Modifiers", title: "Knockback", hint: "Pushes enemies away",
    pick: (w) => (w.kind === "mod" ? w.deltas.find((d) => d.stat === "knockback")?.value ?? null : null),
  },
];

export interface Suggestion {
  goal: Goal;
  /** Best first. */
  words: Word[];
}

/** The letters a word needs that the rack doesn't have, one per missing tile. */
export function missingLetters(word: string, rack: string): string[] {
  const left = [...rackLetters(rack)];
  const miss: string[] = [];
  for (const c of rackLetters(word)) {
    const i = left.indexOf(c);
    if (i >= 0) left.splice(i, 1);
    else miss.push(c);
  }
  return miss;
}

/** For each goal, the best words the rack can spell, only those starting with `start` when given. */
export function suggest(words: Word[], rack: string, perGoal = 3, start = ""): Suggestion[] {
  const first = rackLetters(start);
  const can = spellable(words, rackLetters(rack)).filter((w) => w.word.startsWith(first));
  return GOALS.map((goal) => {
    const scored: [Word, number][] = [];
    for (const w of can) {
      const s = goal.pick(w);
      if (s !== null) scored.push([w, s]);
    }
    // Ties (common among short words) go to the more powerful word, then the shorter one.
    scored.sort((a, b) => b[1] - a[1] || b[0].power - a[0].power || a[0].word.length - b[0].word.length);
    return { goal, words: scored.slice(0, perGoal).map(([w]) => w) };
  });
}
