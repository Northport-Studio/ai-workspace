/**
 * Where API tests keep their data. Without `TEST_DATABASE_URL` every test app gets its own in-memory PGlite. With it
 * (a Postgres server URL, e.g. what `yard pg start` prints), every test app gets a fresh database on that server,
 * reached through `postgres-js` as in production, and the database is dropped again when the app closes.
 */
import { randomBytes } from "node:crypto";

export interface TestDatabase {
	/** What to hand `createDb`: `pglite://memory`, or the new database's URL. Never print it: it may carry a password. */
	url: string;
	drop(): Promise<void>;
}

export const testServerUrl = (): string | undefined => process.env.TEST_DATABASE_URL || undefined;

export async function createTestDatabase(): Promise<TestDatabase> {
	const server = testServerUrl();
	if (!server) return { url: "pglite://memory", drop: async () => {} };
	if (!URL.canParse(server)) throw new Error("TEST_DATABASE_URL is not a valid URL.");
	const name = `test_${randomBytes(8).toString("hex")}`;
	await admin(server, (sql) => sql.unsafe(`create database "${name}"`));
	const url = new URL(server);
	url.pathname = `/${name}`;
	return {
		url: url.toString(),
		// `with (force)` ends connections a test left open, so nothing is left behind.
		drop: () => admin(server, (sql) => sql.unsafe(`drop database if exists "${name}" with (force)`)),
	};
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
