import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { sniffImage } from "../images.ts";
import { log } from "../log.ts";
import { IMAGE_ID } from "../providers/igdb.ts";
import type { GameProvider } from "../providers/types.ts";

/** Sizes kept on disk: Discover's covers and heroes. */
export type CachedSize = "cover" | "hero";

export interface ArtRef {
  size: CachedSize;
  imageId: string;
}

/** A temp file older than this was left by a crash. */
const STALE_TMP_MS = 60 * 60 * 1000;

/** Downloads at once while warming. */
const CONCURRENCY = 4;

const FILE = /^(cover|hero)-([a-z0-9]{1,40})\.img$/;

/**
 * IGDB art Discover shows, kept on disk. Warmed after each refresh, so
 * browsing Discover's filters asks nothing of IGDB: which covers you look
 * at would otherwise tell IGDB's image servers what you filtered by.
 */
export class ArtCache {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  private file(size: CachedSize, imageId: string): string | null {
    return IMAGE_ID.test(imageId) ? join(this.dir, `${size}-${imageId}.img`) : null;
  }

  has(size: CachedSize, imageId: string): boolean {
    const file = this.file(size, imageId);
    return !!file && existsSync(file);
  }

  async read(size: CachedSize, imageId: string): Promise<Uint8Array | null> {
    const file = this.file(size, imageId);
    if (!file) return null;
    try {
      return await readFile(file);
    } catch {
      return null;
    }
  }

  /** The cached image, else downloads and keeps it. Only real images are kept. */
  async get(provider: GameProvider, size: CachedSize, imageId: string): Promise<Uint8Array> {
    const cached = await this.read(size, imageId);
    if (cached) return cached;
    const bytes = await provider.image(imageId, size);
    const file = this.file(size, imageId);
    if (file && sniffImage(bytes)) {
      // Write then rename, so a crash never leaves half a file under a real name.
      const tmp = join(this.dir, `.${randomUUID()}.tmp`);
      await writeFile(tmp, bytes);
      await rename(tmp, file);
    }
    return bytes;
  }

  /**
   * Downloads what's missing (a few at once; failures are skipped and tried
   * again next time), then drops every file not wanted any more.
   */
  async warm(provider: GameProvider, wanted: ArtRef[]): Promise<void> {
    const missing = wanted.filter((w) => !this.has(w.size, w.imageId));
    let next = 0;
    let failed = 0;
    const worker = async () => {
      while (next < missing.length) {
        const w = missing[next++]!;
        try {
          await this.get(provider, w.size, w.imageId);
        } catch {
          failed++;
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    if (missing.length) log.info({ fetched: missing.length - failed, failed }, "Discover art cached");
    await this.prune(new Set(wanted.map((w) => `${w.size}-${w.imageId}.img`)));
  }

  private async prune(keep: Set<string>): Promise<void> {
    for (const name of await readdir(this.dir)) {
      const file = join(this.dir, name);
      if (FILE.test(name) && !keep.has(name)) await rm(file, { force: true });
      else if (name.endsWith(".tmp")) {
        const age = Date.now() - ((await stat(file).catch(() => null))?.mtimeMs ?? Date.now());
        if (age > STALE_TMP_MS) await rm(file, { force: true });
      }
    }
  }
}
