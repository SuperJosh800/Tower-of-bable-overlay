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

const harvests = (r: Resource) => (w: Word) =>
  w.kind === "harvester" && w.resources.includes(r) ? w.amount / w.interval : null;
const tower = (f: (t: Tower) => number) => (w: Word) => (w.kind === "tower" ? f(w) : null);
const special = (name: string) => (w: Word) =>
  w.kind === "mod" ? null : w.specials.find(([n]) => n === name)?.[1] ?? null;
/**
 * A mod that changes this stat, ranked by its share of the word's power (the game's stat budget):
 * one ranking works for added, multiplied and granted stats alike, and a word that spreads its
 * budget over two stats ranks lower than one that puts it all into this one.
 */
const modStat = (stat: string) => (w: Word) =>
  w.kind === "mod" && w.deltas.some((d) => d.stat === stat) ? w.power / w.deltas.length : null;

/** Abilities that both towers (built in) and mods (added) can have. */
const ABILITIES: [stat: string, title: string, hint: string][] = [
  ["heal_aura", "Healing", "Heals buildings nearby"],
  ["splash", "Splash", "Hits enemies around the target"],
  ["multishot", "Multishot", "Shoots several enemies at once"],
  ["chain", "Chain", "Shots bounce between enemies"],
  ["pierce", "Pierce", "Shots go through enemies"],
  ["crit", "Crit", "Sometimes hits much harder"],
  ["slow", "Slow", "Slows enemies it hits"],
  ["slow_aura", "Slow aura", "Slows enemies nearby"],
  ["stun", "Stun", "Stops enemies for a moment"],
  ["knockback", "Knockback", "Pushes enemies away"],
  ["burn_aura", "Burn aura", "Burns enemies nearby"],
  ["poison", "Poison", "Damage over time"],
  ["armor_shred", "Armor shred", "Lowers enemy armor"],
  ["dmg_buff_aura", "Damage boost", "More damage for towers nearby"],
  ["armor_buff_aura", "Armor boost", "More armor for buildings nearby"],
  ["firerate_buff_aura", "Fire rate boost", "Faster attacks for towers nearby"],
];

const MOD_STATS: [stat: string, title: string, hint: string][] = [
  ["damage", "Damage", "More damage per hit"],
  ["attack_speed", "Attack speed", "Attacks more often"],
  ["toughness", "Health", "More health"],
  ["armor", "Armor", "Takes less damage"],
  ["range", "Range", "Reaches further"],
  ["harvest_amount", "Harvest amount", "Gathers more each time"],
  ["harvest_speed", "Harvest speed", "Gathers more often"],
  ["multi_harvest", "Multi harvest", "Gathers more than one resource"],
  ["harvest_aura", "Harvest aura", "Boosts harvesters nearby"],
];

/**
 * What to remind you about, in order, one card each. Harvesters rank by how fast they gather,
 * towers by the stat or ability the card is about, and mods by their power put into it.
 */
export const GOALS: Goal[] = [
  { id: "wood", group: "Resources", title: "Wood", hint: "Buys a bigger rack", pick: harvests("wood") },
  { id: "crystal", group: "Resources", title: "Crystal", hint: "Upgrades letters", pick: harvests("crystal") },
  { id: "ore", group: "Resources", title: "Ore", hint: "Buys relics and rerolls", pick: harvests("ore") },
  { id: "tower-strong", group: "Towers", title: "Strongest tower", hint: "Most power overall", pick: tower((t) => t.power) },
  { id: "tower-damage", group: "Towers", title: "Damage", hint: "Most damage per second", pick: tower((t) => t.damage / t.interval) },
  { id: "tower-attack_speed", group: "Towers", title: "Attack speed", hint: "Attacks most often", pick: tower((t) => 1 / t.interval) },
  { id: "tower-health", group: "Towers", title: "Health", hint: "Holds the front line", pick: tower((t) => t.health) },
  { id: "tower-armor", group: "Towers", title: "Armor", hint: "Takes less damage", pick: tower((t) => t.armor) },
  { id: "tower-range", group: "Towers", title: "Range", hint: "Reaches furthest", pick: tower((t) => t.range) },
  ...ABILITIES.map(([stat, title, hint]): Goal => ({ id: `tower-${stat}`, group: "Towers", title, hint, pick: special(stat) })),
  ...[...MOD_STATS, ...ABILITIES].map(([stat, title, hint]): Goal => ({ id: `mod-${stat}`, group: "Modifiers", title, hint, pick: modStat(stat) })),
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
