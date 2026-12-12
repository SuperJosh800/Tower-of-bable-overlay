import { createWorker, PSM, type Worker } from "tesseract.js";

// The rack's tile grid, measured in pixels on 1920×1080 frames of the game: tiles are 57 px squares
// every 64 px, 17 to a row. The first row starts at (544, 939); a second row sits 64 px below it.
// Positions scale with the frame's height and are centred, so 1440p and 4K use the same layout.
const BASE_W = 1920;
const BASE_H = 1080;
const LEFT = 544;
const TOPS = [939, 1003];
const PITCH = 64;
const TILE = 57;
const COLUMNS = 17;
// The letter sits in the tile's top-left; the tile's point value is printed small in its
// bottom-right corner, so the read stops short of it.
const LETTER = { x: 4, y: 3, w: 45, h: 46 };
// Pixels darker than this (0–255) are ink. Tiles are cream, silver, gold or blue; letters are black.
const INK = 100;
// A slot with less ink than this share is empty.
const MIN_INK = 0.04;
// Letters are scaled to about this height for OCR.
const OCR_PX = 90;

export interface SlotRead {
  row: number;
  col: number;
  letter: string | null;
  /** OCR confidence, 0–100. */
  confidence: number;
}

export interface RackRead {
  /** The rack's letters, in slot order. */
  letters: string;
  slots: SlotRead[];
  /** The frame scaled down with every read slot outlined, when asked for. */
  overview?: string;
}

export class RackReader {
  private worker: Promise<Worker> | null = null;
  // OCR results by the letter's ink pattern: the same letter looks the same in any slot.
  private seen = new Map<string, { letter: string | null; confidence: number }>();

  private getWorker() {
    this.worker ??= createWorker("eng").then(async (w) => {
      await w.setParameters({ tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" });
      return w;
    });
    return this.worker;
  }

  async read(source: CanvasImageSource, width: number, height: number, overview = false): Promise<RackRead> {
    const scale = height / BASE_H;
    const offsetX = (width - BASE_W * scale) / 2;
    const frame = document.createElement("canvas");
    frame.width = width;
    frame.height = height;
    const ctx = frame.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(source, 0, 0, width, height);

    const slots: SlotRead[] = [];
    const boxes: { x: number; y: number; s: number; found: boolean }[] = [];
    for (let row = 0; row < TOPS.length; row++) {
      for (let col = 0; col < COLUMNS; col++) {
        const x = offsetX + (LEFT + col * PITCH) * scale;
        const y = TOPS[row]! * scale;
        const letter = this.letterImage(ctx, x + LETTER.x * scale, y + LETTER.y * scale, LETTER.w * scale, LETTER.h * scale);
        boxes.push({ x, y, s: TILE * scale, found: !!letter });
        if (!letter) continue;
        let hit = this.seen.get(letter.key);
        if (!hit) {
          hit = await this.ocr(letter.canvas);
          this.seen.set(letter.key, hit);
        }
        slots.push({ row, col, ...hit });
      }
    }
    const letters = slots.map((s) => s.letter ?? "").join("");
    return { letters, slots, overview: overview ? drawOverview(frame, boxes, scale, offsetX) : undefined };
  }

  /**
   * Single-character mode reads most tiles but returns nothing for R and B, which single-word mode
   * reads; single-word mode in turn misses Y, G, O, C, I and L. So try one, then the other.
   */
  private async ocr(canvas: HTMLCanvasElement) {
    const w = await this.getWorker();
    for (const mode of [PSM.SINGLE_CHAR, PSM.SINGLE_WORD]) {
      await w.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await w.recognize(canvas);
      const text = data.text.trim().toUpperCase();
      if (/^[A-Z]$/.test(text)) return { letter: text, confidence: Math.round(data.confidence) };
    }
    return { letter: null, confidence: 0 };
  }

  /** The slot's letter as black on white, scaled up and padded for OCR; null when the slot is empty. */
  private letterImage(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    const sx = Math.round(x);
    const sy = Math.round(y);
    const sw = Math.max(1, Math.round(w));
    const sh = Math.max(1, Math.round(h));
    if (sx < 0 || sy < 0 || sx + sw > ctx.canvas.width || sy + sh > ctx.canvas.height) return null;
    const px = ctx.getImageData(sx, sy, sw, sh).data;
    const ink = new Uint8Array(sw * sh);
    let count = 0;
    for (let i = 0; i < ink.length; i++) {
      const luma = 0.299 * px[i * 4]! + 0.587 * px[i * 4 + 1]! + 0.114 * px[i * 4 + 2]!;
      if (luma < INK) {
        ink[i] = 1;
        count++;
      }
    }
    if (count / ink.length < MIN_INK) return null;

    // A coarse 12×12 map of the ink: the cache key, so a letter is only OCR'd once.
    let key = "";
    for (let gy = 0; gy < 12; gy++) {
      for (let gx = 0; gx < 12; gx++) {
        let n = 0;
        let total = 0;
        for (let yy = Math.floor((gy * sh) / 12); yy < Math.floor(((gy + 1) * sh) / 12); yy++) {
          for (let xx = Math.floor((gx * sw) / 12); xx < Math.floor(((gx + 1) * sw) / 12); xx++) {
            n += ink[yy * sw + xx]!;
            total++;
          }
        }
        key += n * 2 > total ? "1" : "0";
      }
    }

    const small = document.createElement("canvas");
    small.width = sw;
    small.height = sh;
    const img = small.getContext("2d")!.createImageData(sw, sh);
    for (let i = 0; i < ink.length; i++) {
      const v = ink[i] ? 0 : 255;
      img.data.set([v, v, v, 255], i * 4);
    }
    small.getContext("2d")!.putImageData(img, 0, 0);
    const k = OCR_PX / sh;
    const pad = 20;
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(sw * k) + pad * 2;
    canvas.height = Math.round(sh * k) + pad * 2;
    const c = canvas.getContext("2d")!;
    c.fillStyle = "#fff";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(small, pad, pad, canvas.width - pad * 2, canvas.height - pad * 2);
    return { key, canvas };
  }

  async dispose() {
    await (await this.worker)?.terminate();
    this.worker = null;
  }
}

function drawOverview(frame: HTMLCanvasElement, boxes: { x: number; y: number; s: number; found: boolean }[], scale: number, offsetX: number) {
  // Just the rack panel, where the boxes are.
  const x0 = offsetX + 500 * scale;
  const y0 = 900 * scale;
  const w = 1160 * scale;
  const h = 180 * scale;
  const out = document.createElement("canvas");
  const k = 800 / w;
  out.width = 800;
  out.height = Math.round(h * k);
  const c = out.getContext("2d")!;
  c.drawImage(frame, x0, y0, w, h, 0, 0, out.width, out.height);
  c.lineWidth = 2;
  for (const b of boxes) {
    c.strokeStyle = b.found ? "#16a34a" : "#dc2626";
    c.strokeRect((b.x - x0) * k, (b.y - y0) * k, b.s * k, b.s * k);
  }
  return out.toDataURL("image/png");
}
