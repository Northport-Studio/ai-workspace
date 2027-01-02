/**
 * One walk over the web app and the shared UI for the source checks (check-stateless, check-tokens): each file is
 * listed and read once, however many checks look at it (`bun run check:source` runs both in one process).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

export interface SourceFile {
	/** Absolute path. */
	path: string;
	/** Path from the repository root, with `/`. */
	rel: string;
	/** The contents, read on first use and kept. */
	readonly text: string;
}

export const ROOT = join(import.meta.dir, "../..");
/** What the source checks look at. */
export const SOURCE_DIRS = ["apps/web/src", "packages/shared/ui"];

function file(path: string): SourceFile {
	let text: string | undefined;
	return {
		path,
		rel: relative(ROOT, path).replaceAll("\\", "/"),
		get text() {
			text ??= readFileSync(path, "utf8");
			return text;
		},
	};
}

function walk(dir: string, out: SourceFile[]): SourceFile[] {
	for (const name of readdirSync(dir)) {
		const path = join(dir, name);
		if (statSync(path).isDirectory()) walk(path, out);
		else if (/\.(svelte|ts|css)$/.test(name)) out.push(file(path));
	}
	return out;
}

/** Every `.svelte`, `.ts` and `.css` file under SOURCE_DIRS. */
export function sourceFiles(dirs: string[] = SOURCE_DIRS): SourceFile[] {
	const out: SourceFile[] = [];
	for (const dir of dirs) walk(join(ROOT, dir), out);
	return out;
}

/** The files under one directory (relative to the root, no trailing `/`). */
export function under(files: SourceFile[], dir: string): SourceFile[] {
	return files.filter((f) => f.rel.startsWith(`${dir}/`));
}
