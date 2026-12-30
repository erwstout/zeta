import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { IMAGE_TOO_LARGE, imageTypes, MAX_IMAGE_BYTES } from "@zeta/shared";
import { AppError } from "./errors.ts";
import type { ImageSize } from "./providers/types.ts";
import { HOUR } from "./time.ts";

type Ext = keyof typeof imageTypes;
const isExt = (ext: string | undefined): ext is Ext => ext !== undefined && Object.hasOwn(imageTypes, ext);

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

export interface ImageDimensions {
  width: number;
  height: number;
}

/** A JPEG's size in pixels, from its header. Null for anything else. */
export function jpegSize(bytes: Uint8Array): ImageDimensions | null {
  if (sniffImage(bytes) !== "jpg") return null;
  const word = (at: number) => (bytes[at]! << 8) | bytes[at + 1]!;
  // Segments: 0xff, a marker, then a length that counts itself. The frame header (C0 to CF, less three others) has the size.
  for (let i = 2; i + 9 <= bytes.length && bytes[i] === 0xff; i += 2 + word(i + 2)) {
    const marker = bytes[i + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: word(i + 5), width: word(i + 7) };
  }
  return null;
}

/** Writes a file in `dir`: to a temp file, then renamed, so a crash never leaves half a file under a real name. */
export async function writeAtomic(dir: string, file: string, bytes: Uint8Array): Promise<void> {
  const tmp = join(dir, `.${randomUUID()}.tmp`);
  try {
    await writeFile(tmp, bytes);
    await rename(tmp, file);
  } catch (err) {
    // On a full disk, what was written of it would only make things worse.
    await rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/** Deletes temp files a crash left in `dir`: writeAtomic is never at one for an hour. */
export async function removeStaleTemps(dir: string): Promise<void> {
  for (const name of await readdir(dir)) {
    if (!name.endsWith(".tmp")) continue;
    const file = join(dir, name);
    const age = Date.now() - ((await stat(file).catch(() => null))?.mtimeMs ?? Date.now());
    if (age > HOUR) await rm(file, { force: true });
  }
}

/** An image that can't be used. */
class ImageError extends AppError {
  constructor(message: string) {
    super(message, 400);
  }
}

/** Game art on disk, under the data dir's images folder. */
export class ImageStore {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  /** Saves the bytes and returns the stored name. Same bytes, same name. */
  async save(bytes: Uint8Array): Promise<string> {
    if (bytes.length > MAX_IMAGE_BYTES) throw new ImageError(IMAGE_TOO_LARGE);
    const ext = sniffImage(bytes);
    if (!ext) throw new ImageError("Not a supported image (JPEG, PNG, GIF, WebP or AVIF)");
    const name = `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${ext}`;
    const file = join(this.dir, name);
    if (!(await exists(file))) {
      await writeAtomic(this.dir, file, bytes);
    }
    return name;
  }

  /** Bytes and type of a stored image, or null for an unknown or invalid name. */
  async read(name: string): Promise<{ bytes: Uint8Array<ArrayBuffer>; type: string } | null> {
    const ext = NAME.exec(name)?.[1];
    if (!isExt(ext)) return null;
    try {
      return { bytes: await readFile(join(this.dir, name)), type: imageTypes[ext] };
    } catch {
      return null;
    }
  }

  async remove(name: string): Promise<void> {
    if (NAME.test(name)) await rm(join(this.dir, name), { force: true });
  }
}

/**
 * URL the web app loads a game database image from, before a game is in the
 * library. It goes through this server: the browser never talks to IGDB.
 */
export const providerImageUrl = (size: ImageSize, imageId: string | null) => (imageId ? `/api/lookups/${size}/${imageId}` : null);

/** URL the web app loads a stored image from. */
export const imageUrl = (name: string | null) => (name ? `/api/images/${name}` : null);

/** The stored name in an `imageUrl`. */
export const imageName = (url: string | null) => url?.slice(url.lastIndexOf("/") + 1) ?? null;

async function exists(file: string) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}
