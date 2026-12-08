/**
 * Where API tests keep their data. Without `TEST_DATABASE_URL` every test app gets its own in-memory PGlite, loaded from
 * one migrated template (`pgliteTemplate`). With it (a Postgres server URL, e.g. what `yard pg start` prints), every
 * test app gets a fresh database on that server, reached through `postgres-js` as in production, and the database is
 * dropped again when the app closes.
 */
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, MIGRATIONS_DIR, type DbHandle } from "../db/client.ts";

export interface TestDatabase {
	/** `pglite://memory`, or the new database's URL. Never print it: it may carry a password. */
	url: string;
	/** A migrated handle on it. */
	open(): Promise<DbHandle>;
	drop(): Promise<void>;
}

export const testServerUrl = (): string | undefined => process.env.TEST_DATABASE_URL || undefined;

export async function createTestDatabase(): Promise<TestDatabase> {
	const server = testServerUrl();
	if (!server) {
		return { url: "pglite://memory", open: async () => createDb("pglite://memory", { pglite: { loadDataDir: await pgliteTemplate() } }), drop: async () => {} };
	}
	if (!URL.canParse(server)) throw new Error("TEST_DATABASE_URL is not a valid URL.");
	const name = `test_${randomBytes(8).toString("hex")}`;
	await admin(server, (sql) => sql.unsafe(`create database "${name}"`));
	const url = new URL(server);
	url.pathname = `/${name}`;
	return {
		url: url.toString(),
		async open() {
			const handle = await createDb(url.toString());
			await handle.migrate().catch(async (error) => {
				await handle.close();
				throw error;
			});
			return handle;
		},
		// `with (force)` ends connections a test left open, so nothing is left behind.
		drop: () => admin(server, (sql) => sql.unsafe(`drop database if exists "${name}" with (force)`)),
	};
}

let template: Promise<Blob> | undefined;

/**
 * A dump of a PGlite database with every migration applied. Migrating takes seconds and loading a dump a fraction of
 * one, so it is built once per set of migrations and kept in the temp directory, where every test process (and the
 * next run) finds it. A lock file keeps parallel test processes from all building it at once.
 */
export function pgliteTemplate(): Promise<Blob> {
	template ??= loadTemplate();
	return template;
}

async function loadTemplate(): Promise<Blob> {
	const hash = createHash("sha256");
	for (const file of readdirSync(MIGRATIONS_DIR, { recursive: true, encoding: "utf8" }).sort()) {
		const path = join(MIGRATIONS_DIR, file);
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
			if (!existsSync(path)) await buildTemplate(path);
		} finally {
			closeSync(fd);
			rmSync(lock, { force: true });
		}
	}
	return new Blob([readFileSync(path)]);
}

async function buildTemplate(path: string): Promise<void> {
	const handle = await createDb("pglite://memory");
	try {
		await handle.migrate();
		const client = (handle.db as unknown as { $client: { dumpDataDir(compression: "none"): Promise<Blob> } }).$client;
		const dump = await client.dumpDataDir("none");
		const partial = `${path}.${process.pid}`;
		writeFileSync(partial, new Uint8Array(await dump.arrayBuffer()));
		renameSync(partial, path);
	} finally {
		await handle.close();
	}
}

/** One short-lived connection to the server's own database, for creating and dropping test databases. */
async function admin(server: string, run: (sql: import("postgres").Sql) => Promise<unknown>): Promise<void> {
	const { default: postgres } = await import("postgres");
	const sql = postgres(server, { max: 1, onnotice: () => {} });
	try {
		await run(sql);
	} finally {
		await sql.end({ timeout: 5 });
	}
}
