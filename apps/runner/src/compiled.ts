/**
 * Whether this runner is the compiled executable (`bun build --compile`) rather than a checkout run with `bun`. Its
 * modules live in Bun's embedded file system: `/$bunfs/root/…` on macOS and Linux, `B:/~BUN/root/…` on Windows.
 */
export const isCompiledUrl = (url: string) => url.includes("/$bunfs/") || /[\\/]~BUN[\\/]/.test(url);

export const compiled = isCompiledUrl(import.meta.url);
