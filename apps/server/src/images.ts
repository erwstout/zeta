import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Largest image we accept, from an upload or the game database. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const types = {
  jpg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
} as const;
type Ext = keyof typeof types;

/** Stored names are content hashes, so a name never points at changed bytes. */
const NAME = /^[a-f0-9]{32}\.(jpg|png|gif|webp|avif)$/;

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

/**
 * Image type from its first bytes, never from a file name or header we were
 * sent. SVG and anything else is refused: it could carry script.
 */
export function sniffImage(bytes: Uint8Array): Ext | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === "PNG") return "png";
  if (ascii(bytes, 0, 4) === "GIF8") return "gif";
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return "webp";
  if (ascii(bytes, 4, 8) === "ftyp" && ftypBrands(bytes).some((b) => b === "avif" || b === "avis")) return "avif";
  return null;
}

/** Major and compatible brands of an ISO-BMFF ftyp box (e.g. "mif1" + "avif"). */
function ftypBrands(bytes: Uint8Array): string[] {
  const size = Math.min(((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0, bytes.length, 256);
  const brands = [ascii(bytes, 8, 12)];
  for (let i = 16; i + 4 <= size; i += 4) brands.push(ascii(bytes, i, i + 4));
  return brands;
}

export class ImageError extends Error {}

/** Game art on disk, under the data dir's images folder. */
export class ImageStore {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  /** Saves the bytes and returns the stored name. Same bytes, same name. */
  async save(bytes: Uint8Array): Promise<string> {
    if (bytes.length > MAX_IMAGE_BYTES) throw new ImageError("Image is larger than 10 MB");
    const ext = sniffImage(bytes);
    if (!ext) throw new ImageError("Not a supported image (JPEG, PNG, GIF, WebP or AVIF)");
    const name = `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${ext}`;
    const file = join(this.dir, name);
    if (!(await exists(file))) {
      // Write then rename, so a crash never leaves half a file under a real name.
      const tmp = join(this.dir, `.${randomUUID()}.tmp`);
      await writeFile(tmp, bytes);
      await rename(tmp, file);
    }
    return name;
  }

  /** Bytes and type of a stored image, or null for an unknown or invalid name. */
  async read(name: string): Promise<{ bytes: Uint8Array; type: string } | null> {
    const match = NAME.exec(name);
    if (!match) return null;
    try {
      return { bytes: await readFile(join(this.dir, name)), type: types[match[1] as Ext] };
    } catch {
      return null;
    }
  }

  async remove(name: string): Promise<void> {
    if (NAME.test(name)) await rm(join(this.dir, name), { force: true });
  }
}

/** URL the web app loads a stored image from. */
export const imageUrl = (name: string | null) => (name ? `/api/images/${name}` : null);

async function exists(file: string) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}
