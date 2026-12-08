// The licences of every third-party dependency, in THIRD_PARTY_LICENSES.md.
//
//   bun run licenses           write the file
//   bun run licenses --check   fail when the file differs from what would be written (part of `bun run check`)
//
// npm packages come from bun.lock (every package any workspace reaches), with the licence and repository read from
// the installed package.json. Packages built for one platform (`os`/`cpu` in the lock, and what only they pull in)
// are not installed everywhere, so they are listed with the licence of the package that brings them in.
// Rust crates of apps/desktop/src-tauri come from `cargo metadata --offline` for the four desktop targets. Where cargo
// cannot resolve offline, the crates already in the file are kept; `--check` compares them only once
// apps/desktop/src-tauri/Cargo.lock is tracked by git, since without it each machine resolves its own versions.
//
// At the top the file lists what would block publishing the source as source-available: strong copyleft (GPL, AGPL,
// SSPL, EUPL, OSL, …) with no permissive alternative, UNLICENSED, and missing or unreadable licences.

import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const OUT = join(ROOT, "THIRD_PARTY_LICENSES.md");
const STORE = join(ROOT, "node_modules/.bun");
const TAURI = join(ROOT, "apps/desktop/src-tauri");
/** The desktop app's release targets (.github/workflows/desktop.yml). */
const RUST_TARGETS = ["aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu"];

type Use = "runtime" | "dev";
type Row = { name: string; version: string; license: string; use: Use; repository: string; note?: string };

// --- licences ---------------------------------------------------------------------------------------------------

const STRONG_COPYLEFT = /^(AGPL|GPL|SSPL|EUPL|OSL|RPL|CPAL|Sleepycat|CC-BY-SA|CC-BY-NC)/i;
const WEAK_COPYLEFT = /^(LGPL|MPL|EPL|CDDL|CPL|MS-RL)/i;

/** The alternatives of an SPDX expression (`A OR (B AND C)`), each as its licence ids; Cargo's old `A/B` is `A OR B`. */
function alternatives(expression: string): string[][] {
	return expression
		.split(/\s+OR\s+|\s*\/\s*/i)
		.map((alt) => alt.replace(/[()]/g, "").split(/\s+AND\s+/i).map((id) => id.replace(/\s+WITH\s+.*$/i, "").trim()));
}

/** Why a licence would block publishing the source, or null when it does not. */
function blocker(license: string): string | null {
	if (/^UNLICENSED$/i.test(license)) return "UNLICENSED: the author grants no licence to use it";
	if (license === UNKNOWN) return "no licence in its package.json and no LICENSE file that could be read";
	if (license === MISSING) return "not installed here, so its licence could not be read: run bun install";
	if (/^SEE LICENSE IN/i.test(license)) return "a custom licence: read the file it names";
	const alts = alternatives(license);
	if (alts.some((ids) => !ids.some((id) => STRONG_COPYLEFT.test(id)))) return null;
	return "strong copyleft with no permissive alternative: code that includes it must be released under the same licence";
}

const isWeakCopyleft = (license: string) => !blocker(license) && alternatives(license).every((ids) => ids.some((id) => WEAK_COPYLEFT.test(id)));

const UNKNOWN = "UNKNOWN";
const MISSING = "NOT INSTALLED";

/** A licence named only by a LICENSE file, recognised by its usual wording. */
function licenseFromFile(dir: string): string {
	const file = existsSync(dir) ? readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f)) : undefined;
	if (!file) return UNKNOWN;
	const text = readFileSync(join(dir, file), "utf8");
	if (/Permission is hereby granted, free of charge/.test(text)) return "MIT (LICENSE file)";
	if (/Apache License,?\s+Version 2\.0/.test(text)) return "Apache-2.0 (LICENSE file)";
	if (/Permission to use, copy, modify, and\/or distribute/.test(text)) return "ISC (LICENSE file)";
	if (/Redistribution and use in source and binary forms/.test(text)) return "BSD (LICENSE file)";
	return UNKNOWN;
}

function repositoryUrl(repo: unknown, homepage: unknown): string {
	let url = typeof repo === "string" ? repo : repo && typeof repo === "object" && "url" in repo ? String(repo.url) : "";
	if (!url && typeof homepage === "string") url = homepage;
	url = url.trim().replace(/^git\+/, "").replace(/\.git$/, "").replace(/^git:\/\//, "https://").replace(/^ssh:\/\/git@/, "https://");
	url = url.replace(/^git@github\.com:/, "https://github.com/");
	if (/^github:/.test(url)) url = `https://github.com/${url.slice(7)}`;
	else if (/^[\w.-]+\/[\w.-]+$/.test(url)) url = `https://github.com/${url}`;
	return url;
}

// --- npm ----------------------------------------------------------------------------------------------------------

type Meta = {
	dependencies?: Record<string, string>;
	optionalDependencies?: Record<string, string>;
	peerDependencies?: Record<string, string>;
	os?: unknown;
	cpu?: unknown;
};
type Lock = {
	workspaces: Record<string, { name: string } & Pick<Meta, "dependencies" | "optionalDependencies" | "peerDependencies"> & { devDependencies?: Record<string, string> }>;
	packages: Record<string, [string, string?, Meta?, string?]>;
};

/** `@scope/a/b/@scope/c` → `["@scope/a", "b", "@scope/c"]`: the chain of package names in a bun.lock key. */
function segments(key: string): string[] {
	const parts = key.split("/");
	const out: string[] = [];
	for (let i = 0; i < parts.length; i++) out.push(parts[i]!.startsWith("@") ? `${parts[i]}/${parts[++i]}` : parts[i]!);
	return out;
}

const nameVersion = (spec: string) => {
	const at = spec.lastIndexOf("@");
	return { name: spec.slice(0, at), version: spec.slice(at + 1) };
};

function npmRows(): { rows: Row[]; platform: Row[] } {
	const lock = Bun.JSONC.parse(readFileSync(join(ROOT, "bun.lock"), "utf8")) as Lock;
	const packages = lock.packages;
	/** The lock key a dependency named `dep` of the package at `from` resolves to: the nearest nested copy wins. */
	const resolve = (from: string[], dep: string) => {
		for (let i = from.length; i >= 0; i--) {
			const key = [...from.slice(0, i), dep].join("/");
			if (packages[key]) return key;
		}
		return undefined;
	};
	const isWorkspace = (key: string) => packages[key]![0].includes("@workspace:");
	const isPlatform = (key: string) => {
		const meta = packages[key]![2];
		return !!meta && ("os" in meta || "cpu" in meta);
	};

	// Walk from every workspace. A package keeps the best way it was reached: from `dependencies` (runtime) over
	// `devDependencies`, and without a platform-specific package on the way over through one.
	type Seen = { runtime: boolean; platformOnly: boolean; parent: string | null };
	const seen = new Map<string, Seen>();
	const queue: [string, Seen][] = [];
	const visit = (key: string | undefined, via: Seen) => {
		if (!key || isWorkspace(key)) return;
		const next: Seen = { runtime: via.runtime, platformOnly: via.platformOnly || isPlatform(key), parent: via.parent };
		const old = seen.get(key);
		if (old && (old.runtime || !next.runtime) && (!old.platformOnly || next.platformOnly)) return;
		const merged = old ? { runtime: old.runtime || next.runtime, platformOnly: old.platformOnly && next.platformOnly, parent: old.platformOnly && !next.platformOnly ? next.parent : old.parent } : next;
		seen.set(key, merged);
		queue.push([key, merged]);
	};
	for (const ws of Object.values(lock.workspaces)) {
		const from = [ws.name];
		for (const dep of Object.keys({ ...ws.dependencies, ...ws.optionalDependencies, ...ws.peerDependencies })) visit(resolve(from, dep), { runtime: true, platformOnly: false, parent: null });
		for (const dep of Object.keys(ws.devDependencies ?? {})) visit(resolve(from, dep), { runtime: false, platformOnly: false, parent: null });
	}
	while (queue.length) {
		const [key, state] = queue.shift()!;
		const meta = packages[key]![2] ?? {};
		const parent = state.platformOnly && !isPlatform(key) ? state.parent : state.platformOnly ? state.parent : key;
		for (const dep of Object.keys({ ...meta.dependencies, ...meta.optionalDependencies, ...meta.peerDependencies })) {
			visit(resolve(segments(key), dep), { runtime: state.runtime, platformOnly: state.platformOnly, parent: state.platformOnly ? state.parent : parent });
		}
	}

	const storeDirs = existsSync(STORE) ? readdirSync(STORE) : [];
	const installed = (name: string, version: string): string | null => {
		const prefix = `${name.replace("/", "+")}@${version}`;
		const dir = storeDirs.find((d) => d === prefix || d.startsWith(`${prefix}+`));
		const candidates = [dir && join(STORE, dir, "node_modules", name), join(ROOT, "node_modules", name)];
		for (const c of candidates) {
			if (c && existsSync(join(c, "package.json")) && JSON.parse(readFileSync(join(c, "package.json"), "utf8")).version === version) return c;
		}
		return null;
	};
	const read = (name: string, version: string): Pick<Row, "license" | "repository"> => {
		const dir = installed(name, version);
		if (!dir) return { license: MISSING, repository: "" };
		const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
		let license: string = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? "";
		if (!license && Array.isArray(pkg.licenses)) license = pkg.licenses.map((l: { type?: string } | string) => (typeof l === "string" ? l : l.type)).join(" OR ");
		return { license: license.trim() || licenseFromFile(dir), repository: repositoryUrl(pkg.repository, pkg.homepage) };
	};

	const rows = new Map<string, Row>();
	const platform = new Map<string, Row>();
	for (const [key, state] of seen) {
		const { name, version } = nameVersion(packages[key]![0]);
		const id = `${name}@${version}`;
		if (!state.platformOnly) {
			const row = rows.get(id) ?? { name, version, use: state.runtime ? "runtime" : "dev", ...read(name, version) };
			if (state.runtime) row.use = "runtime";
			rows.set(id, row);
		}
	}
	for (const [key, state] of seen) {
		const { name, version } = nameVersion(packages[key]![0]);
		const id = `${name}@${version}`;
		if (!state.platformOnly || rows.has(id)) continue;
		const parent = state.parent ? nameVersion(packages[state.parent]![0]) : null;
		const from = parent ? rows.get(`${parent.name}@${parent.version}`) : undefined;
		const row = platform.get(id) ?? { name, version, use: state.runtime ? "runtime" : "dev", license: from?.license ?? UNKNOWN, repository: from?.repository ?? "", note: parent?.name };
		if (state.runtime) row.use = "runtime";
		platform.set(id, row);
	}
	return { rows: [...rows.values()], platform: [...platform.values()] };
}

// --- Rust ---------------------------------------------------------------------------------------------------------

type CargoMeta = {
	packages: { id: string; name: string; version: string; license: string | null; license_file: string | null; repository: string | null; source: string | null }[];
	resolve: { root: string; nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] };
};

/** The crates the desktop app builds with, or null when cargo cannot resolve them offline. */
function rustRows(): Row[] | null {
	if (!existsSync(join(TAURI, "Cargo.toml")) || !Bun.which("cargo")) return null;
	const hadLock = existsSync(join(TAURI, "Cargo.lock"));
	const rows = new Map<string, Row>();
	try {
		for (const target of RUST_TARGETS) {
			const args = ["cargo", "metadata", "--format-version", "1", "--offline", "--filter-platform", target, ...(hadLock ? ["--locked"] : [])];
			const run = Bun.spawnSync(args, { cwd: TAURI, stdout: "pipe", stderr: "pipe" });
			if (run.exitCode !== 0) return null;
			const meta = JSON.parse(run.stdout.toString()) as CargoMeta;
			const byId = new Map(meta.packages.map((p) => [p.id, p]));
			const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
			// Normal dependencies are built into the app; build-only ones (build scripts, proc macros' builds) are "dev".
			const runtime = new Set<string>();
			const all = new Set<string>();
			const walk = (id: string, normal: boolean) => {
				if ((normal ? runtime : all).has(id)) return;
				(normal ? runtime : all).add(id);
				if (normal) all.add(id);
				for (const dep of nodes.get(id)?.deps ?? []) {
					const kinds = dep.dep_kinds.map((k) => k.kind);
					if (kinds.every((k) => k === "dev")) continue;
					walk(dep.pkg, normal && kinds.includes(null));
				}
			};
			walk(meta.resolve.root, true);
			for (const id of all) {
				const pkg = byId.get(id)!;
				if (pkg.source === null) continue; // the app itself
				const key = `${pkg.name}@${pkg.version}`;
				const row = rows.get(key) ?? {
					name: pkg.name,
					version: pkg.version,
					license: pkg.license ?? (pkg.license_file ? `SEE LICENSE IN ${pkg.license_file}` : UNKNOWN),
					use: "dev" as Use,
					repository: repositoryUrl(pkg.repository, null),
				};
				if (runtime.has(id)) row.use = "runtime";
				rows.set(key, row);
			}
		}
	} finally {
		if (!hadLock) rmSync(join(TAURI, "Cargo.lock"), { force: true });
	}
	return [...rows.values()];
}

const RUST_START = "<!-- rust crates: start -->";
const RUST_END = "<!-- rust crates: end -->";

/** The Rust rows already written in the file, to keep when cargo cannot resolve here. */
function rustRowsInFile(text: string): Row[] {
	const start = text.indexOf(RUST_START);
	const end = text.indexOf(RUST_END);
	if (start < 0 || end < 0) return [];
	return text
		.slice(start, end)
		.split("\n")
		.filter((line) => line.startsWith("| ") && !line.startsWith("| Crate") && !line.startsWith("| ---"))
		.map((line) => {
			const [name, version, license, use, repository] = line.slice(2, -2).split(" | ").map((c) => c.replace(/\\\|/g, "|").replace(/^`|`$/g, ""));
			return { name: name!, version: version!, license: license!, use: use as Use, repository: repository!.replace(/^<|>$/g, "") };
		});
}

// --- the file -----------------------------------------------------------------------------------------------------

const cell = (s: string) => s.replace(/\|/g, "\\|");
const byName = (a: Row, b: Row) => (a.name === b.name ? (a.version < b.version ? -1 : a.version > b.version ? 1 : 0) : a.name < b.name ? -1 : 1);
const link = (url: string) => (/^https?:\/\//.test(url) ? `<${url}>` : cell(url));

function table(head: string, rows: Row[], licenseOf = (r: Row) => r.license): string[] {
	return [
		`| ${head} | Version | Licence | Used | Repository |`,
		"| --- | --- | --- | --- | --- |",
		...[...rows].sort(byName).map((r) => `| \`${cell(r.name)}\` | ${cell(r.version)} | ${cell(licenseOf(r))} | ${r.use} | ${link(r.repository)} |`),
	];
}

function render(npm: Row[], platform: Row[], rust: Row[]): string {
	const all = [...npm.map((r) => ({ ...r, eco: "npm" })), ...platform.map((r) => ({ ...r, eco: "npm" })), ...rust.map((r) => ({ ...r, eco: "Rust" }))];
	const blocking = all.filter((r) => blocker(r.license)).sort(byName);
	const weak = all.filter((r) => isWeakCopyleft(r.license)).sort(byName);
	const counts = new Map<string, { npm: number; rust: number }>();
	for (const r of all) {
		const c = counts.get(r.license) ?? { npm: 0, rust: 0 };
		if (r.eco === "npm") c.npm++;
		else c.rust++;
		counts.set(r.license, c);
	}
	const lines = [
		"# Third-party licences",
		"",
		"Generated by `bun run licenses` (`scripts/licenses.ts`) from `bun.lock` with the installed packages, and from",
		"`cargo metadata` for `apps/desktop/src-tauri`. Do not edit it by hand: `bun run check` fails when it is stale.",
		"",
		`${npm.length + platform.length} npm packages and ${rust.length} Rust crates. **Used**: \`runtime\` when a workspace reaches it`,
		"through `dependencies` (npm) or a normal dependency (Rust); `dev` when only through `devDependencies` or build",
		"dependencies. The web and desktop apps bundle some `dev` packages into their build (Svelte's runtime, for one), so a",
		"licence is checked whatever its column says.",
		"",
		"## Licences that would block publishing the source",
		"",
		"Publishing the source as source-available is blocked by a dependency under strong copyleft (GPL, AGPL, SSPL, EUPL,",
		"OSL, …) with no permissive alternative in its licence expression, one marked UNLICENSED, and one whose licence is",
		"missing or could not be read.",
		"",
	];
	if (!blocking.length) lines.push("None found.");
	else {
		lines.push("| Package | Version | Ecosystem | Licence | Used | Why |", "| --- | --- | --- | --- | --- | --- |");
		for (const r of blocking) lines.push(`| \`${cell(r.name)}\` | ${cell(r.version)} | ${r.eco} | ${cell(r.license)} | ${r.use} | ${blocker(r.license)} |`);
	}
	lines.push(
		"",
		"### Weak copyleft (does not block)",
		"",
		"These may be shipped in a closed or source-available product. Keep their licence notices, and publish the source of",
		"any change made to their own files.",
		"",
	);
	if (!weak.length) lines.push("None.");
	else for (const r of weak) lines.push(`- \`${r.name}\` ${r.version} (${r.eco}): ${r.license}`);
	lines.push("", "## Licences in use", "", "| Licence | npm | Rust |", "| --- | --- | --- |");
	for (const [license, c] of [...counts].sort((a, b) => b[1].npm + b[1].rust - (a[1].npm + a[1].rust) || (a[0] < b[0] ? -1 : 1))) lines.push(`| ${cell(license)} | ${c.npm} | ${c.rust} |`);
	lines.push("", `## npm packages (${npm.length})`, "", ...table("Package", npm));
	lines.push(
		"",
		`### Built for one platform (${platform.length})`,
		"",
		"Native builds that bun installs only on a matching OS and CPU, and what only they pull in. They are not installed",
		"on every machine, so the licence and repository shown are those of the package that brings them in (`as …`). For",
		"the native builds that is the same project; for the WebAssembly helpers they pull in (`@emnapi/*`, `@napi-rs/*`,",
		"`@tybys/*`) it is an assumption to confirm if a WebAssembly build is ever shipped.",
		"",
		...table("Package", platform, (r) => `${r.license} (as \`${r.note ?? "?"}\`)`),
	);
	lines.push(
		"",
		`## Rust crates of the desktop app (${rust.length})`,
		"",
		`Every crate \`cargo metadata\` resolves for the desktop targets (${RUST_TARGETS.map((t) => `\`${t}\``).join(", ")}).`,
		"`apps/desktop/src-tauri/Cargo.lock` is not committed, so this is the resolution of the last time the file was",
		"written on a machine where cargo could resolve offline (run `cargo fetch` in `apps/desktop/src-tauri` once). Until",
		"that lock is tracked, `--check` keeps this list as it is.",
		"",
		RUST_START,
		...table("Crate", rust),
		RUST_END,
		"",
	);
	return lines.join("\n");
}

if (import.meta.main) {
	const check = process.argv.includes("--check");
	const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
	const lockTracked = Bun.spawnSync(["git", "ls-files", "--error-unmatch", "apps/desktop/src-tauri/Cargo.lock"], { cwd: ROOT, stdout: "ignore", stderr: "ignore" }).exitCode === 0;
	const fresh = !check || lockTracked ? rustRows() : null;
	if (!fresh && !check) console.warn("· cargo could not resolve apps/desktop/src-tauri offline: the Rust crates already in the file are kept");
	const rust = fresh ?? rustRowsInFile(current);
	const { rows, platform } = npmRows();
	const text = render(rows, platform, rust);
	if (check) {
		if (text === current) {
			console.log("licenses ok");
			process.exit(0);
		}
		const want = new Set(text.split("\n"));
		const have = new Set(current.split("\n"));
		const diff = [...text.split("\n").filter((l) => !have.has(l)).map((l) => `+ ${l}`), ...current.split("\n").filter((l) => !want.has(l)).map((l) => `- ${l}`)];
		console.error(`${diff.slice(0, 20).join("\n")}${diff.length > 20 ? `\n… ${diff.length - 20} more` : ""}`);
		console.error("✗ THIRD_PARTY_LICENSES.md is stale: run bun run licenses");
		process.exit(1);
	}
	writeFileSync(OUT, text);
	const blocking = [...rows, ...platform, ...rust].filter((r) => blocker(r.license));
	console.log(`THIRD_PARTY_LICENSES.md: ${rows.length + platform.length} npm packages, ${rust.length} Rust crates, ${blocking.length} that would block publishing`);
}
