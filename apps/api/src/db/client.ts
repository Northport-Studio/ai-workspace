import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import * as schema from "./schema/index.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

export interface DbHandle {
	db: Db;
	kind: "postgres" | "pglite";
	migrate(): Promise<void>;
	close(): Promise<void>;
}

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "drizzle");

/**
 * `postgres://…` uses a real server. `pglite://<dir>` or `pglite://memory`
 * runs Postgres in-process, which is what development and tests use.
 */
export async function createDb(url: string): Promise<DbHandle> {
	if (url.startsWith("pglite://")) {
		const { PGlite } = await import("@electric-sql/pglite");
		const { drizzle } = await import("drizzle-orm/pglite");
		const { migrate } = await import("drizzle-orm/pglite/migrator");
		const target = url.slice("pglite://".length);
		let client: InstanceType<typeof PGlite>;
		if (target === "memory" || target === "") {
			client = new PGlite();
		} else {
			const dir = resolve(target);
			mkdirSync(dirname(dir), { recursive: true });
			client = new PGlite(dir);
		}
		const db = drizzle(client, { schema });
		return {
			db: db as unknown as Db,
			kind: "pglite",
			migrate: () => migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
			close: () => client.close(),
		};
	}
	const { default: postgres } = await import("postgres");
	const { drizzle } = await import("drizzle-orm/postgres-js");
	const { migrate } = await import("drizzle-orm/postgres-js/migrator");
	if (!URL.canParse(url)) {
		// Don't echo the URL: it usually carries the password.
		throw new Error(
			"DATABASE_URL is not a valid URL. Percent-encode special characters in the password, or leave it out of the URL and set PGPASSWORD.",
		);
	}
	const client = postgres(url, { max: 10, onnotice: () => {} });
	const db = drizzle(client, { schema });
	return {
		db: db as unknown as Db,
		kind: "postgres",
		migrate: () => migrate(db, { migrationsFolder: MIGRATIONS_DIR }),
		close: () => client.end({ timeout: 5 }),
	};
}

export function resolveDatabaseUrl(env: { DATABASE_URL?: string; NODE_ENV: string }): string {
	if (env.DATABASE_URL) return env.DATABASE_URL;
	if (env.NODE_ENV === "test") return "pglite://memory";
	return "pglite://./.data/pg";
}

export { schema };
