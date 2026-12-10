import { resolve } from "node:path";

/**
 * Whether this runner is the compiled executable (`bun build --compile`) rather than a checkout run with `bun`. Its
 * modules live in Bun's embedded file system: `/$bunfs/root/…` on macOS and Linux, `B:/~BUN/root/…` on Windows
 * (seen in a `--target=bun-windows-x64` build of Bun 1.4). The URL is decoded first and either slash accepted, so an
 * encoded (`%7EBUN`) or backslashed form counts too.
 */
export function isCompiledUrl(url: string): boolean {
	let decoded = url;
	try {
		decoded = decodeURIComponent(url);
	} catch {
		// Not valid percent-encoding: match it as it is.
	}
	return decoded.includes("/$bunfs/") || /(^|[\\/])[A-Za-z]:[\\/]~BUN[\\/]/.test(decoded) || /[\\/]~BUN[\\/]root[\\/]/.test(decoded);
}

/**
 * The second signal: a checkout always runs under `bun` (`bun.exe`, `bun-debug`), an installed build as itself
 * (`yard`, `yard.exe`). Builds before 0.50.2 only knew `/$bunfs/`, and every Windows build took itself for a checkout.
 */
export function isCompiledExecPath(execPath: string): boolean {
	const base = execPath.split(/[\\/]/).pop()?.toLowerCase() ?? "";
	return base !== "" && !/^bun(-debug|-profile)?(\.exe)?$/.test(base);
}

export const isCompiled = (url: string, execPath: string) => isCompiledUrl(url) || isCompiledExecPath(execPath);

export const compiled = isCompiled(import.meta.url, process.execPath);

/** A checkout's repository root (three folders above `apps/server/src`), where `git pull && bun install` updates it. Null for a build. */
export const checkoutRoot: string | null = compiled ? null : resolve(import.meta.dir, "..", "..", "..");
