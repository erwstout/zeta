import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import type { Plugin } from "vite";

const brotli = promisify(brotliCompress);
const gz = promisify(gzip);

/** Text only: fonts (woff2) and images are already compressed. Source maps are never loaded by the app. */
const TEXT = /\.(?:js|css|html|svg|json)$/;

/** Under about one network packet, compressing saves nothing. */
const MIN_BYTES = 1024;

/**
 * Writes a `.br` and a `.gz` next to each text file in the build (files from
 * public/ too), for the server to send as is. Done once here, at the strongest
 * settings, so a Raspberry Pi spends no CPU on it. Both are lossless: the
 * browser gets the same bytes.
 *
 * Both are needed: browsers only accept Brotli over HTTPS (or on localhost),
 * and most home servers are plain HTTP, where gzip is used.
 */
export function precompress(): Plugin {
  return {
    name: "zeta-precompress",
    apply: "build",
    // After the files are on disk, so nothing can change them any more.
    async writeBundle({ dir }) {
      if (!dir) return;
      const files = await readdir(dir, { recursive: true });
      await Promise.all(
        files
          .filter((name) => TEXT.test(name))
          .map(async (name) => {
            const file = join(dir, name);
            const source = await readFile(file);
            if (source.length < MIN_BYTES) return;
            const [br, gzipped] = await Promise.all([
              brotli(source, {
                params: {
                  [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
                  [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
                  [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
                  [constants.BROTLI_PARAM_SIZE_HINT]: source.length,
                },
              }),
              gz(source, { level: constants.Z_BEST_COMPRESSION }),
            ]);
            await Promise.all([writeFile(`${file}.br`, br), writeFile(`${file}.gz`, gzipped)]);
          }),
      );
    },
  };
}
