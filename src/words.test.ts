import { expect, test } from "vitest";
import { parseWords, spellable, suggest } from "./words";

const words = parseWords([
  ["axe", "H", 31.5, 120, 3.5, 3.2, 3, "w", []],
  ["oak", "H", 20, 120, 2, 3.2, 3, "w", []],
  ["ore", "H", 20, 120, 9, 3.2, 3, "o", []],
  ["eel", "T", 10, 100, 1, 5, 1, 4, []],
  ["lee", "T", 50, 100, 1, 5, 1, 4, [["heal_aura", 4]]],
  ["quick", "Q", 105, [["attack_speed", "mult", 2.05]]],
  ["kick", "A", 40, [["knockback", "grant", 19.6]]],
  ["kicked", "A", 90, [["knockback", "grant", 35.7]]],
  ["hike", "A", 70, [["knockback", "grant", 5], ["damage", "add", 50]]],
]);

test("uses each tile once", () => {
  expect(spellable(words, "ELX").map((w) => w.word)).toEqual([]);
  expect(spellable(words, "EEL").map((w) => w.word)).toEqual(["eel", "lee"]);
  // Anything that isn't a letter, like a tile's point value, is ignored.
  expect(spellable(words, "a1 x8 e1").map((w) => w.word)).toEqual(["axe"]);
});

test("ranks harvesters for a resource by how fast they gather it", () => {
  const wood = suggest(words, "AXEOKR").find((s) => s.goal.id === "wood")!;
  expect(wood.words.map((w) => w.word)).toEqual(["axe", "oak"]);
  const heal = suggest(words, "EEL").find((s) => s.goal.id === "tower-heal_aura")!;
  expect(heal.words.map((w) => w.word)).toEqual(["lee"]);
});

test("keeps only words with the chosen first letter", () => {
  const wood = suggest(words, "AXEOKR", 3, "O").find((s) => s.goal.id === "wood")!;
  expect(wood.words.map((w) => w.word)).toEqual(["oak"]);
  const towers = suggest(words, "EEL", 3, "L").find((s) => s.goal.id === "tower-strong")!;
  expect(towers.words.map((w) => w.word)).toEqual(["lee"]);
});

test("ranks mods by the power they put into the card's stat", () => {
  const kb = suggest(words, "KICKEDH", 3).find((s) => s.goal.id === "mod-knockback")!;
  expect(kb.words.map((w) => w.word)).toEqual(["kicked", "kick", "hike"]);
});
