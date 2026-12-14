import { useEffect, useMemo, useRef, useState } from "react";
import { loadWords, missingLetters, rackLetters, suggest, type Word } from "./words";
import { RackReader, type RackRead } from "./reader";

const STAT: Record<string, string> = {
  attack_speed: "attack speed", damage: "damage", toughness: "health", armor: "armor", range: "range",
  crit: "crit", heal_aura: "heal aura", slow: "slow", slow_aura: "slow aura", stun: "stun", knockback: "knockback",
  splash: "splash", multishot: "multishot", pierce: "pierce", chain: "chain", poison: "poison", burn_aura: "burn aura",
  armor_shred: "armor shred", dmg_buff_aura: "damage boost aura", armor_buff_aura: "armor boost aura",
  firerate_buff_aura: "fire rate aura", harvest_amount: "harvest amount", harvest_speed: "harvest speed",
  multi_harvest: "multi harvest", harvest_aura: "harvest aura",
};
const stat = (s: string) => STAT[s] ?? s.replace(/_/g, " ");
const n = (x: number) => (x >= 100 ? Math.round(x).toString() : String(Math.round(x * 10) / 10));

/** What a word builds, in a few plain words. */
function describe(w: Word): string {
  if (w.kind === "harvester") {
    return `Harvester · ${w.resources.join(" + ")} · ${n(w.amount)} every ${n(w.interval)}s`;
  }
  if (w.kind === "tower") {
    const extra = w.specials.map(([s, v]) => `${stat(s)} ${n(v)}`);
    return [`Tower · ${n(w.health)} health · ${n(w.damage / w.interval)} damage/s`, ...extra].join(" · ");
  }
  const parts = w.deltas.map((d) => (d.op === "grant" ? `adds ${stat(d.stat)} ${n(d.value)}` : d.op === "mult" ? `${stat(d.stat)} ×${n(d.value)}` : `+${n(d.value)} ${stat(d.stat)}`));
  return `${w.verb ? "Verb" : "Adjective"} mod · ${parts.join(" · ")}`;
}

function say(word: string) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(word.toLowerCase());
  u.rate = 0.8;
  speechSynthesis.speak(u);
}

function Tiles({ word, size = "md" }: { word: string; size?: "md" | "lg" }) {
  return (
    <span className={`tiles ${size}`} aria-label={word}>
      {[...word.toUpperCase()].map((c, i) => (
        <span key={i} className="tile">{c}</span>
      ))}
    </span>
  );
}

function WordRow({ w, pinned, onPin }: { w: Word; pinned: boolean; onPin: (word: string) => void }) {
  return (
    <div className="word-row">
      <button className={`word-button ${pinned ? "pinned" : ""}`} onClick={() => onPin(w.word)} title={pinned ? "Unpin this word" : "Pin this word to the top, to read its spelling"}>
        <Tiles word={w.word} />
      </button>
      <button className="say" onClick={() => say(w.word)} title="Say it out loud" aria-label={`Say ${w.word}`}>🔊</button>
      <div className="desc">{describe(w)}</div>
    </div>
  );
}

const READ_EVERY_MS = 1000;

export function App() {
  const [words, setWords] = useState<Word[] | null>(null);
  const [rack, setRack] = useState(() => localStorage.getItem("rack") ?? "");
  const [check, setCheck] = useState("");
  const [startLetter, setStartLetter] = useState("");
  const [pinned, setPinned] = useState<string[]>(() => JSON.parse(localStorage.getItem("pinned") ?? "[]"));
  const [font, setFont] = useState(() => localStorage.getItem("font") ?? "dyslexic");
  const [live, setLive] = useState(false);
  const [status, setStatus] = useState("");
  const [debug, setDebug] = useState(false);
  const [lastRead, setLastRead] = useState<RackRead | null>(null);
  const reader = useRef<RackReader | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const debugRef = useRef(debug);
  debugRef.current = debug;

  useEffect(() => void loadWords().then(setWords), []);
  useEffect(() => localStorage.setItem("rack", rack), [rack]);
  useEffect(() => localStorage.setItem("font", font), [font]);
  useEffect(() => localStorage.setItem("pinned", JSON.stringify(pinned)), [pinned]);

  const letters = rackLetters(rack);
  const byWord = useMemo(() => new Map(words?.map((w) => [w.word, w])), [words]);
  // A starting letter that left the rack (after a reroll) no longer filters anything.
  const first = letters.includes(startLetter) ? startLetter : "";
  const suggestions = useMemo(() => (words && letters.length >= 3 ? suggest(words, letters, 3, first) : []), [words, letters, first]);
  const togglePin = (word: string) => setPinned((p) => (p.includes(word) ? p.filter((x) => x !== word) : [word, ...p]));

  const readImage = async (source: CanvasImageSource, w: number, h: number) => {
    reader.current ??= new RackReader();
    const r = await reader.current.read(source, w, h, debugRef.current);
    setLastRead(r);
    // A frame without the rack (a menu, a level picker) reads nothing; keep the last rack then.
    if (r.letters) setRack(r.letters);
    setStatus(r.letters ? `Read ${r.letters.length} letters` : "No letters found on screen");
  };

  const readFile = async (file: Blob) => {
    setStatus("Reading screenshot…");
    const bmp = await createImageBitmap(file);
    await readImage(bmp, bmp.width, bmp.height);
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith("image/"));
      if (file) void readFile(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  const stop = () => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setLive(false);
  };

  const start = async () => {
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
      stream.current = s;
      s.getVideoTracks()[0]!.addEventListener("ended", stop);
      const video = document.createElement("video");
      video.muted = true;
      video.srcObject = s;
      await video.play();
      setLive(true);
      const loop = async () => {
        if (stream.current !== s) return;
        try {
          await readImage(video, video.videoWidth, video.videoHeight);
        } catch (err) {
          setStatus(String(err));
        }
        setTimeout(loop, READ_EVERY_MS);
      };
      void loop();
    } catch (err) {
      setStatus(`Screen reading did not start: ${err instanceof Error ? err.message : err}`);
    }
  };

  useEffect(() => stop, []);

  const checked = rackLetters(check);
  const checkedWord = byWord.get(checked);
  const missing = missingLetters(checked, letters);

  const groups = ["Resources", "Towers", "Modifiers"] as const;
  const stickyRef = useRef<HTMLDivElement>(null);
  const [jumpOpen, setJumpOpen] = useState(() => localStorage.getItem("jump") !== "hidden");
  useEffect(() => localStorage.setItem("jump", jumpOpen ? "shown" : "hidden"), [jumpOpen]);
  // Scrolls a card to just below the pinned words and jump buttons, which stay on top, and flashes it.
  const jumpTo = (id: string) => {
    const card = document.getElementById(`card-${id}`);
    if (!card) return;
    const top = card.getBoundingClientRect().top + window.scrollY - (stickyRef.current?.offsetHeight ?? 0) - 12;
    window.scrollTo({ top, behavior: "smooth" });
    card.classList.remove("flash");
    void card.offsetWidth;
    card.classList.add("flash");
  };

  return (
    <div className={`app font-${font}`}>
      <header>
        <h1>Towers of Babble helper</h1>
        <div className="controls">
          <button className={live ? "on" : ""} onClick={live ? stop : start} title="Share the game window to read your rack">
            {live ? "Stop reading" : "Read screen"}
          </button>
          <label className="button" title="Pick a screenshot, or paste one with Ctrl+V">
            Read screenshot
            <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && void readFile(e.target.files[0])} />
          </label>
          <button className={debug ? "on" : ""} onClick={() => setDebug(!debug)}>Debug</button>
          <select value={font} onChange={(e) => setFont(e.target.value)} aria-label="Font">
            <option value="dyslexic">OpenDyslexic</option>
            <option value="lexend">Lexend</option>
            <option value="system">Plain font</option>
          </select>
        </div>
      </header>

      <div className="sticky-top" ref={stickyRef}>
      {pinned.length > 0 && (
        <section className="pins" aria-label="Pinned words">
          {pinned.map((p) => {
            const w = byWord.get(p);
            const miss = missingLetters(p, letters);
            return (
              <div key={p} className="pin">
                <Tiles word={p} size="lg" />
                <div className="pin-info">
                  <div>
                    <strong>{p.toUpperCase()}</strong> <span className="muted">· {p.length} letters</span>
                  </div>
                  {w && <div className="muted small">{describe(w)}</div>}
                  {letters && (miss.length ? <div className="bad small">Needs {miss.map((c) => c.toUpperCase()).join(", ")}</div> : <div className="good small">You have the letters</div>)}
                </div>
                <button className="say" onClick={() => say(p)} aria-label={`Say ${p}`}>🔊</button>
                <button onClick={() => togglePin(p)} aria-label={`Unpin ${p}`} title="Unpin">✕</button>
              </div>
            );
          })}
        </section>
      )}
      {suggestions.some((s) => s.words.length) && (
        <nav className="jump" aria-label="Jump to a card">
          <button className="jump-toggle" onClick={() => setJumpOpen(!jumpOpen)} aria-expanded={jumpOpen}>
            {jumpOpen ? "Hide jump buttons ▴" : "Jump to a card ▾"}
          </button>
          {jumpOpen && groups.map((g) => {
            const cards = suggestions.filter((s) => s.goal.group === g && s.words.length);
            return cards.length ? (
              <div key={g} className="jump-row">
                <span className="jump-label">{g}</span>
                <div className="jump-buttons">
                  {cards.map((s) => (
                    <button key={s.goal.id} onClick={() => jumpTo(s.goal.id)}>{s.goal.title}</button>
                  ))}
                </div>
              </div>
            ) : null;
          })}
        </nav>
      )}
      </div>

      <section className="rack">
        <label htmlFor="rack">Your letters</label>
        <input
          id="rack"
          value={rack}
          onChange={(e) => setRack(e.target.value.toUpperCase())}
          placeholder="Type your tiles, or Read screen"
          autoComplete="off"
          spellCheck={false}
        />
        {letters && (
          <>
            <div className="tiles lg pick" role="group" aria-label="Pick a starting letter">
              {[...letters].map((c, i) => (
                <button key={i} className={`tile ${c === first ? "chosen" : ""}`} onClick={() => setStartLetter(c === first ? "" : c)} aria-pressed={c === first}>
                  {c.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="muted small">
              {first ? (
                <>
                  Showing words that start with <strong>{first.toUpperCase()}</strong>.{" "}
                  <button className="link" onClick={() => setStartLetter("")}>Show all words</button>
                </>
              ) : (
                "Tap a letter to only see words that start with it."
              )}
            </div>
          </>
        )}
        {status && <div className="muted">{status}</div>}
        {debug && lastRead && (
          <div className="debug">
            {lastRead.overview && <img src={lastRead.overview} alt="The rack with each read slot outlined" />}
            <div className="muted">
              {lastRead.slots.map((s) => `${s.letter ?? "?"} ${s.confidence}%`).join(" · ") || "No tiles found"}
            </div>
          </div>
        )}
      </section>

      <section className="check">
        <label htmlFor="check">Check a word</label>
        <input id="check" value={check} onChange={(e) => setCheck(e.target.value.toUpperCase())} placeholder="Try a word" autoComplete="off" spellCheck={false} />
        {checked.length > 0 && (
          <div className="check-result">
            {checked.length < 3 ? (
              <span className="muted">Words need 3 letters or more.</span>
            ) : !words ? (
              <span className="muted">Loading words…</span>
            ) : checkedWord ? (
              <>
                <WordRow w={checkedWord} pinned={pinned.includes(checkedWord.word)} onPin={togglePin} />
                {missing.length > 0 ? (
                  <div className="bad">You need {missing.map((c) => c.toUpperCase()).join(", ")} for this.</div>
                ) : (
                  <div className="good">You can make this now.</div>
                )}
              </>
            ) : (
              <div className="bad">{checked.toUpperCase()} is not in the game's dictionary.</div>
            )}
          </div>
        )}
      </section>

      {!words ? (
        <p className="muted">Loading the game's 195,000 words…</p>
      ) : letters.length < 3 ? (
        <p className="muted">Add at least 3 letters to see what you can build.</p>
      ) : (
        groups.map((g) => {
          const cards = suggestions.filter((s) => s.goal.group === g);
          const none = cards.filter((s) => !s.words.length);
          return (
            <section key={g} className="group">
              <h2>{g}</h2>
              <div className="cards">
                {cards.filter((s) => s.words.length).map((s) => (
                  <div key={s.goal.id} id={`card-${s.goal.id}`} className="card">
                    <div className="card-head">
                      <strong>{s.goal.title}</strong>
                      <span className="muted">{s.goal.hint}</span>
                    </div>
                    {s.words.map((w) => <WordRow key={w.word} w={w} pinned={pinned.includes(w.word)} onPin={togglePin} />)}
                  </div>
                ))}
              </div>
              {none.length > 0 && (
                <p className="muted small">Nothing with these letters for: {none.map((s) => s.goal.title).join(", ")}</p>
              )}
            </section>
          );
        })
      )}
      <footer className="muted">
        Word stats come from the game's files, via Mootzfeldt/TowersOfBabbleWordFinder.
      </footer>
    </div>
  );
}
