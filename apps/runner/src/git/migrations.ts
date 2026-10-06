/**
 * Drizzle migrations that two branches numbered the same. Each branch adds `NNNN_<name>.sql` with the next number
 * after what it saw, so two projects that both change the schema add `0042_a.sql` and `0042_b.sql`. git merges the
 * SQL files without a word (they have different names) and stops on `meta/_journal.json` and the snapshots. That
 * conflict is mechanical: base keeps its numbers, ours move up after base's highest, and the journal and snapshots
 * are regenerated. Only drizzle's layout is known here: a `drizzle/` directory with `meta/_journal.json`.
 */
import type { BoxSpec } from "../box/driver.ts";
import type { Git } from "./run.ts";

/** A migration of ours that moved: `apps/api/drizzle/0042_a.sql` → `apps/api/drizzle/0043_a.sql`. */
export interface Renumbered {
	from: string;
	to: string;
}

interface Journal {
	version?: string;
	dialect?: string;
	entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
}

const SQL = /^(?<dir>(?:.*\/)?drizzle)\/(?<num>\d{4})_(?<name>[^/]+)\.sql$/;
/** Files drizzle writes for a migration: renumbering settles conflicts in these and nothing else. */
const DRIZZLE_FILE = /^(?:.*\/)?drizzle\/(?:meta\/_journal\.json|meta\/\d{4}_snapshot\.json|\d{4}_[^/]+\.sql)$/;

/** True when every one of these conflicted files is one drizzle writes, so renumbering can settle them all. */
export function onlyMigrations(files: string[]): boolean {
	return files.length > 0 && files.every((f) => DRIZZLE_FILE.test(f));
}

const pad = (n: number) => String(n).padStart(4, "0");

export class MigrationRenumber {
	constructor(private readonly git: Git) {}

	/**
	 * Renumbers our migrations that clash with base's, in a checkout where `base` was just merged into `ours` (the merge
	 * is committed, or half done with only drizzle files in conflict). Base's journal and snapshots are taken as they
	 * are; ours are regenerated with the repository's `drizzle-kit generate` when it is installed, or else rewritten
	 * entry by entry. Everything is staged; the caller commits. Empty when nothing clashed.
	 */
	async renumber(spec: BoxSpec, dir: string, ours: string, base: string): Promise<Renumbered[]> {
		const mergeBase = (await this.git.run(spec, dir, ["merge-base", ours, base], { allowFail: true })).stdout.trim();
		if (!mergeBase) return [];
		const added = async (to: string) => (await this.git.run(spec, dir, ["diff", "--name-only", "--no-renames", "--diff-filter=A", "-z", mergeBase, to, "--"], { maxBytes: 16 * 1024 * 1024 })).stdout.split("\0").filter((f) => SQL.test(f));
		const ourNew = await added(ours);
		if (!ourNew.length) return [];
		const byDir = new Map<string, string[]>();
		for (const file of ourNew) {
			const dir = file.match(SQL)!.groups!.dir!;
			byDir.set(dir, [...(byDir.get(dir) ?? []), file]);
		}
		const moved: Renumbered[] = [];
		for (const [drizzle, files] of byDir) moved.push(...(await this.renumberDir(spec, dir, drizzle, files.sort(), ours, base)));
		return moved;
	}

	private async renumberDir(spec: BoxSpec, dir: string, drizzle: string, ourFiles: string[], ours: string, base: string): Promise<Renumbered[]> {
		const baseJournal = await this.readJson<Journal>(spec, dir, `${base}:${drizzle}/meta/_journal.json`);
		const ourJournal = await this.readJson<Journal>(spec, dir, `${ours}:${drizzle}/meta/_journal.json`);
		if (!baseJournal?.entries || !ourJournal?.entries) return [];
		const baseTags = new Set(baseJournal.entries.map((e) => e.tag));
		const top = Math.max(-1, ...baseJournal.entries.map((e) => Number(e.tag.slice(0, 4))).filter(Number.isFinite));
		// Ours that base's numbering already used: everything from the first clash on moves, so ours keep their order.
		const clashing = ourFiles.filter((f) => !baseTags.has(tagOf(f)) && Number(f.match(SQL)!.groups!.num) <= top);
		if (!clashing.length) return [];
		const first = Math.min(...clashing.map((f) => Number(f.match(SQL)!.groups!.num)));
		const moving = ourFiles.filter((f) => !baseTags.has(tagOf(f)) && Number(f.match(SQL)!.groups!.num) >= first);
		const plan = moving.map((from, i) => {
			const { name } = from.match(SQL)!.groups!;
			return { from, to: `${drizzle}/${pad(top + 1 + i)}_${name}.sql` };
		});

		// Our snapshots of the moving migrations, before base's take their place.
		const ourSnapshots = new Map<string, Record<string, unknown> | null>();
		for (const { from } of plan) ourSnapshots.set(from, await this.readJson(spec, dir, `${ours}:${drizzle}/meta/${from.match(SQL)!.groups!.num}_snapshot.json`));

		// Base's journal and snapshots, as base has them.
		await this.git.run(spec, dir, ["checkout", base, "--", `${drizzle}/meta`]);
		for (const { from, to } of plan) await this.git.run(spec, dir, ["mv", "-f", from, to]);

		if (await this.generate(spec, dir, drizzle, plan, base)) return plan;

		// No drizzle-kit to run: ours are added to base's journal, each with its own snapshot chained after base's last.
		const journal: Journal = { ...baseJournal, entries: [...baseJournal.entries] };
		let prevId = (await this.readJson<{ id?: string }>(spec, dir, `${base}:${drizzle}/meta/${pad(top)}_snapshot.json`))?.id ?? null;
		for (const { from, to } of plan) {
			const was = ourJournal.entries.find((e) => e.tag === tagOf(from));
			const num = Number(to.match(SQL)!.groups!.num);
			journal.entries.push({ idx: journal.entries.length, version: was?.version ?? journal.entries.at(-1)?.version ?? "7", when: was?.when ?? Date.now(), tag: tagOf(to), breakpoints: was?.breakpoints ?? true });
			const snapshot = ourSnapshots.get(from);
			if (snapshot) {
				const next = { ...snapshot, ...(prevId ? { prevId } : {}) };
				await this.write(spec, dir, `${drizzle}/meta/${pad(num)}_snapshot.json`, JSON.stringify(next, null, 2));
				prevId = typeof snapshot.id === "string" ? snapshot.id : prevId;
			}
		}
		await this.write(spec, dir, `${drizzle}/meta/_journal.json`, JSON.stringify(journal, null, 2));
		await this.git.run(spec, dir, ["add", "-A", "--", drizzle]);
		return plan;
	}

	/**
	 * Ours are made again by the repository's own `drizzle-kit generate`, from the merged schema against base's last
	 * snapshot: what it writes is what `db:generate` would have written had ours been made after base's. False, with
	 * the tree as it was, when drizzle-kit is not installed in the checkout or did not write one migration per ours.
	 */
	private async generate(spec: BoxSpec, dir: string, drizzle: string, plan: Renumbered[], base: string): Promise<boolean> {
		if (plan.length !== 1) return false;
		const pkg = drizzle.includes("/") ? `${dir}/${drizzle.slice(0, drizzle.lastIndexOf("/"))}` : dir;
		// The package's own drizzle-kit, or the workspace root's; never one fetched from the network.
		const found = await this.git.exec(spec, pkg, ["sh", "-c", 'for p in "$PWD/node_modules/.bin/drizzle-kit" "$1/node_modules/.bin/drizzle-kit"; do [ -x "$p" ] && { echo "$p"; exit 0; }; done; exit 1', "sh", dir]);
		const bin = found.code === 0 ? found.stdout.trim() : "";
		if (!bin) return false;
		const target = plan[0]!.to;
		const moved = (await this.git.run(spec, dir, ["show", `:${target}`], { allowFail: true })).stdout;
		await this.git.run(spec, dir, ["rm", "-q", "-f", "--", target]);
		const res = await this.git.exec(spec, pkg, ["timeout", "120", bin, "generate", "--name", target.match(SQL)!.groups!.name!]);
		const status = (await this.git.run(spec, dir, ["status", "--porcelain", "-z", "--untracked-files=all", "--", drizzle])).stdout.split("\0").filter(Boolean);
		const written = status.map((l) => l.slice(3)).filter((f) => SQL.test(f));
		if (res.code === 0 && written.length === 1 && written[0] === target) {
			await this.git.run(spec, dir, ["add", "-A", "--", drizzle]);
			return true;
		}
		// Not what was expected: put back base's journal and snapshots and ours as moved, and rewrite the journal instead.
		await this.git.run(spec, dir, ["clean", "-q", "-f", "--", drizzle], { allowFail: true });
		await this.git.run(spec, dir, ["checkout", base, "--", `${drizzle}/meta`], { allowFail: true });
		await this.write(spec, dir, target, moved);
		return false;
	}

	private async readJson<T = Record<string, unknown>>(spec: BoxSpec, dir: string, rev: string): Promise<T | null> {
		const res = await this.git.run(spec, dir, ["show", rev], { allowFail: true, maxBytes: 64 * 1024 * 1024 });
		if (res.code !== 0) return null;
		try {
			return JSON.parse(res.stdout) as T;
		} catch {
			return null;
		}
	}

	/** Writes a file of the checkout through git (stored as an object, then checked out), so nothing else runs. */
	private async write(spec: BoxSpec, dir: string, path: string, content: string): Promise<void> {
		const sha = (await this.git.run(spec, dir, ["hash-object", "-w", "--stdin"], { stdin: content })).stdout.trim();
		await this.git.run(spec, dir, ["update-index", "--add", "--cacheinfo", `100644,${sha},${path}`]);
		await this.git.run(spec, dir, ["checkout", "--", path]);
	}
}

/** `apps/api/drizzle/0042_a.sql` → `0042_a`. */
const tagOf = (file: string) => file.slice(file.lastIndexOf("/") + 1).replace(/\.sql$/, "");

/** The commit message of a renumbering made after a clean merge. */
export const renumberMessage = (moved: Renumbered[]) => `chore: renumber migrations after merging the base\n\n${moved.map((m) => `${m.from} → ${m.to}`).join("\n")}`;
