import { mkdirSync, readdirSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { removeStaleTemps, sniffImage, writeAtomic } from "../images.ts";
import { log } from "../log.ts";
import type { GameProvider, ImageSize } from "../providers/types.ts";

/** Sizes kept on disk: Discover's covers and heroes. */
export type CachedSize = Extract<ImageSize, "cover" | "hero">;

export interface ArtRef {
  size: CachedSize;
  imageId: string;
}

/** Downloads at once while warming. */
const CONCURRENCY = 4;

const FILE = /^(cover|hero)-([a-z0-9]{1,40})\.img$/;

/** An image's file name. Only names that fit FILE are ever read or written: ids can come from a URL. */
const fileName = (size: CachedSize, imageId: string) => `${size}-${imageId}.img`;

/**
 * IGDB art Discover shows, kept on disk. Warmed after each refresh, so
 * browsing Discover's filters asks nothing of IGDB: which covers you look
 * at would otherwise tell IGDB's image servers what you filtered by.
 */
export class ArtCache {
  readonly dir: string;
  /** The files in `dir`. Kept in memory: browsing checks thousands of images per request. */
  private readonly files: Set<string>;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
    this.files = new Set(readdirSync(dir).filter((name) => FILE.test(name)));
  }

  has(size: CachedSize, imageId: string): boolean {
    return this.files.has(fileName(size, imageId));
  }

  async read(size: CachedSize, imageId: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const name = fileName(size, imageId);
    if (!FILE.test(name)) return null;
    try {
      return await readFile(join(this.dir, name));
    } catch {
      // Deleted by hand, maybe: the next warm downloads it again.
      this.files.delete(name);
      return null;
    }
  }

  /** The cached image, else downloads and keeps it. Only real images are kept. */
  async get(provider: GameProvider, size: CachedSize, imageId: string): Promise<Uint8Array<ArrayBuffer>> {
    return (await this.read(size, imageId)) ?? this.download(provider, size, imageId);
  }

  private async download(provider: GameProvider, size: CachedSize, imageId: string): Promise<Uint8Array<ArrayBuffer>> {
    const bytes = await provider.image(imageId, size);
    const name = fileName(size, imageId);
    if (FILE.test(name) && sniffImage(bytes)) {
      await writeAtomic(this.dir, join(this.dir, name), bytes);
      this.files.add(name);
    }
    return bytes;
  }

  /**
   * Downloads what's missing (a few at once; failures are skipped and tried
   * again next time), then drops every file not wanted any more. In the
   * order of their ids: `wanted` comes best fit first, and IGDB's image
   * servers must not see that ranking.
   */
  async warm(provider: GameProvider, wanted: ArtRef[]): Promise<void> {
    // By file name, once each: a picked game is in the pool too, and asking twice would point it out.
    const byName = new Map(wanted.map((w) => [fileName(w.size, w.imageId), w]));
    const missing = [...byName.values()].filter((w) => !this.has(w.size, w.imageId)).sort((a, b) => (a.imageId < b.imageId ? -1 : 1));
    const queue = missing.values();
    let failed = 0;
    const worker = async () => {
      for (const w of queue) {
        try {
          await this.download(provider, w.size, w.imageId);
        } catch {
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (missing.length) log.info({ fetched: missing.length - failed, failed }, "Discover art cached");
    await this.prune(new Set(byName.keys()));
  }

  private async prune(keep: Set<string>): Promise<void> {
    // From the folder, not from memory: a file someone put there goes too.
    for (const name of readdirSync(this.dir)) {
      if (!FILE.test(name) || keep.has(name)) continue;
      this.files.delete(name);
      await rm(join(this.dir, name), { force: true });
    }
    await removeStaleTemps(this.dir);
  }
}
