# Towers of Babble helper

A second-monitor companion for [Towers of Babble](https://store.steampowered.com/app/4984400/Towers_of_Babble/), built for players who find spelling hard. It reads the letter tiles on your rack and shows what you can build with them right now:

- **Resources:** the best harvester you can spell for wood, crystal and ore, ranked by how fast it gathers.
- **Towers:** the strongest tower, the most damage, a tank, a healer, splash, slow, burn and poison, and boosters.
- **Modifiers:** adjectives and verbs that add damage, toughness, range, harvest speed, healing or slow.

Every word is shown as tiles, letter by letter, with a 🔊 button that says it out loud. **Check a word** tells you whether a word is in the game's dictionary, what it builds, and which letters you're missing. The page uses the OpenDyslexic font by default; Lexend and a plain font are in the menu.

## Run it

Needs Node.js 22+ and pnpm (`npm install -g pnpm`).

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm test
pnpm typecheck
```

## Reading the rack

**Read screen** shares your game window and reads the rack once a second. **Read screenshot** reads one picture, also by pasting with Ctrl+V. You can always type or fix the letters by hand.

The reader looks at the tile grid under the map, measured on 1920×1080 frames and scaled for 1440p and 4K (16:9, default UI scale). Each tile's letter is turned black on white and read with Tesseract; the same letter is only read once. **Debug** shows the rack with every slot outlined, green where it found a tile, and what it read in each.

## Word data

`public/words.json` holds the game's 195,198 playable words with their building stats. `scripts/build-words.py` builds it from the data that [Mootzfeldt/TowersOfBabbleWordFinder](https://github.com/Mootzfeldt/TowersOfBabbleWordFinder) (MIT) extracted from the game's `StreamingAssets/units.json`. It drops two-letter words, the game's blacklist and cursed words. To rebuild after a game patch:

```sh
git clone https://github.com/Mootzfeldt/TowersOfBabbleWordFinder /tmp/wf
python3 scripts/build-words.py /tmp/wf/game_data
```

Or point it at a folder holding your own copy of the game's `units.json`, `blacklist.txt` and `cursed_words.json`.

## On the home server

GitHub Actions builds the page into `ghcr.io/superjosh800/tower-of-bable-overlay:latest` after every push to `main`. The server runs it with Docker on `127.0.0.1:8091` and `deploy/update.sh`, run from cron every 5 minutes, pulls new versions. Cloudflare Tunnel publishes it, the same way as the chess app.

```sh
mkdir -p ~/apps/babble && cd ~/apps/babble
curl -fsSLO https://raw.githubusercontent.com/SuperJosh800/Tower-of-bable-overlay/main/deploy/compose.yml
curl -fsSLO https://raw.githubusercontent.com/SuperJosh800/Tower-of-bable-overlay/main/deploy/update.sh
chmod +x update.sh && ./update.sh
(crontab -l 2>/dev/null; echo "*/5 * * * * $HOME/apps/babble/update.sh >> $HOME/apps/babble/update.log 2>&1") | crontab -
```

Screen reading needs HTTPS (the Cloudflare address), not `http://` on the LAN.
