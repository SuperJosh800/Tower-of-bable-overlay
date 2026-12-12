"""Builds public/words.json from the game data in Mootzfeldt/TowersOfBabbleWordFinder (MIT).

Usage: python3 scripts/build-words.py <path to TowersOfBabbleWordFinder/game_data>

That repository extracted units.json from the game's StreamingAssets. This keeps only the words the game
accepts (3+ letters, not on its blacklist) and drops cursed words, whose penalties make them a poor
suggestion. Each word becomes a short array, by kind:

  tower      [word, "T", power, health, armor, damage, attackInterval, range, specials]
  harvester  [word, "H", power, health, harvestAmount, harvestInterval, harvestRange, resources, specials]
  modifier   [word, "Q" (adjective, quality) or "A" (verb, action), power, deltas]

`power` is the game's stat budget for the word. `resources` is a string of w (wood), c (crystal), o (ore).
`specials` are [name, value] pairs; `deltas` are [stat, op, value] triples.
"""

import json
import sys
from pathlib import Path

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "public" / "words.json"

units = json.loads((src / "units.json").read_text())["units"]
blacklist = {w.strip().lower() for w in (src / "blacklist.txt").read_text().split()}
cursed = {u["word"] for u in json.loads((src / "cursed_words.json").read_text())["units"]}


def r(x: float) -> float:
    return round(x, 2)


def specials(u):
    return [[s["name"], r(s["value"])] for s in u.get("specials", [])]


words = []
for u in units:
    w = u["word"]
    if len(w) < 3 or not w.isalpha() or w in blacklist or w in cursed:
        continue
    k = u["kind"]
    if k == "TOWER":
        words.append([w, "T", r(u["budget"]), r(u["health"]), r(u.get("armor", 0)), r(u["damage"]),
                      r(u["attackInterval"]), r(u["range"]), specials(u)])
    elif k == "HARVESTER":
        res = "".join(x[0] for x in u["harvestResources"])
        words.append([w, "H", r(u["budget"]), r(u["health"]), r(u["harvestAmount"]), r(u["harvestInterval"]),
                      r(u["harvestRange"]), res, specials(u)])
    elif k in ("MODIFIER_QUALITY", "MODIFIER_ACTION"):
        words.append([w, "Q" if k == "MODIFIER_QUALITY" else "A", r(u["budget"]),
                      [[d["stat"], d["op"], r(d["value"])] for d in u.get("deltas", [])]])

out.write_text(json.dumps({"source": "Mootzfeldt/TowersOfBabbleWordFinder c4886de", "words": words},
                          separators=(",", ":")))
print(f"{len(words)} words -> {out} ({out.stat().st_size / 1e6:.1f} MB)")
