/**
 * A dump of an in-memory PGlite database with every migration applied. Replaying the migrations takes seconds and
 * loading a dump a fraction of one, so `createDb("pglite://memory")` starts from it: tests, the runner's test stack and
 * `bun run perf`. It is built once per set of migrations and kept in the temp directory, where every process (and the
 * next run) finds it. A lock file keeps parallel processes from all building it at once. Production uses a real
 * Postgres, and an on-disk PGlite keeps its own data, so neither goes through here.
 */
import { createHash } from "node:crypto";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const images = new Map<string, Promise<string>>();

/**
 * The migrated image for the migrations in `migrationsFolder`, built the first time any process asks for it. It is
 * read from the file when PGlite loads it, so no copy stays in memory once the database is up.
 */
export async function pgliteImage(migrationsFolder: string): Promise<Blob> {
	let image = images.get(migrationsFolder);
	if (!image) {
		image = imagePath(migrationsFolder);
		images.set(migrationsFolder, image);
		// A failed build is not kept: the next caller tries again.
		image.catch(() => images.delete(migrationsFolder));
	}
	const path = await image;
	if (existsSync(path)) return Bun.file(path);
	// The temp directory was cleaned since: build it again.
	images.delete(migrationsFolder);
	return pgliteImage(migrationsFolder);
}

async function imagePath(migrationsFolder: string): Promise<string> {
	const hash = createHash("sha256");
	for (const file of readdirSync(migrationsFolder, { recursive: true, encoding: "utf8" }).sort()) {
		const path = join(migrationsFolder, file);
		if (statSync(path).isFile()) hash.update(file).update(readFileSync(path));
	}
	const path = join(tmpdir(), `yard-api-template-${hash.digest("hex").slice(0, 16)}.tar`);
	const lock = `${path}.lock`;
	for (const started = Date.now(); !existsSync(path); await Bun.sleep(50)) {
		let fd: number;
		try {
			fd = openSync(lock, "wx");
		} catch {
			// Another process is building it; take over a lock left by one that died.
			if (Date.now() - started > 60_000) rmSync(lock, { force: true });
			continue;
		}
		try {
			if (!existsSync(path)) await buildImage(migrationsFolder, path);
		} finally {
			closeSync(fd);
			rmSync(lock, { force: true });
		}
	}
	return path;
}

async function buildImage(migrationsFolder: string, path: string): Promise<void> {
	const { PGlite } = await import("@electric-sql/pglite");
	const { drizzle } = await import("drizzle-orm/pglite");
	const { migrate } = await import("drizzle-orm/pglite/migrator");
	const client = new PGlite();
	try {
		await migrate(drizzle(client), { migrationsFolder });
		const dump = await client.dumpDataDir("none");
		const partial = `${path}.${process.pid}`;
		writeFileSync(partial, new Uint8Array(await dump.arrayBuffer()));
		renameSync(partial, path);
	} finally {
		await client.close();
	}
}
