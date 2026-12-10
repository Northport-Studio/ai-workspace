/**
 * Machines that ran a hoster before hosting became part of the runner
 * (docs/hosting.md, Migration). Its settings were in
 * `<data>/hoster/hoster.json`; on the first start after the update they move:
 *
 * - `listen`, `cert`, `key` and `webUrl` into the runner's own config
 *   (`hosting`), where `yard server hosting set` changes them;
 * - the API URL and token too, when this machine had no runner of its own:
 *   the hoster's token is a runner token since the API's migration, so the
 *   same machine reconnects as the same (hosting-only) runner; and its device
 *   key (`<data>/hoster/device.key`), so it proves the machine it is pinned
 *   to instead of waiting for an admin to approve a "new" one;
 * - the directory's apps, sources, logs and proxy files to `<data>/hosting`.
 *
 * The file is then renamed `hoster.json.migrated`, so this runs once.
 */
import { chmodSync, copyFileSync, existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { log } from "../log.ts";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";

const OldConfig = z.object({
	apiUrl: z.string(),
	token: z.string(),
	domain: z.string().optional(),
	listen: z.string().optional(),
	tls: z.string().optional(),
	cert: z.string().optional(),
	key: z.string().optional(),
	webUrl: z.string().optional(),
	maxApps: z.number().optional(),
});

export const OLD_DIR = "hoster";
export const OLD_FILE = "hoster.json";
export const hostingDir = (dataDir: string) => join(dataDir, "hosting");

/** What happened, for the caller to say; null when there was nothing to migrate. */
export interface Migrated {
	/** The token went into the runner config (this machine had no runner of its own). */
	tookToken: boolean;
	domain: string | null;
}

export function migrateOldHostingConfig(dataDir: string): Migrated | null {
	const oldDir = join(dataDir, OLD_DIR);
	const file = join(oldDir, OLD_FILE);
	if (!existsSync(file)) return null;
	let old: z.infer<typeof OldConfig>;
	try {
		old = OldConfig.parse(JSON.parse(readFileSync(file, "utf8")));
	} catch (err) {
		log.warn("hosting_migration_unreadable", { file, error: String(err) });
		renameSync(file, `${file}.migrated`);
		return null;
	}
	const persisted = loadPersistedConfig(dataDir);
	const tookToken = !persisted?.token;
	updatePersistedConfig(dataDir, {
		...(tookToken ? { apiUrl: old.apiUrl.replace(/\/$/, ""), token: old.token, enrolledAt: new Date().toISOString() } : {}),
		hosting: {
			...(persisted?.hosting ?? {}),
			...(old.listen ? { listen: old.listen } : {}),
			...(old.cert ? { cert: old.cert } : {}),
			...(old.key ? { key: old.key } : {}),
			...(old.webUrl ? { webUrl: old.webUrl } : {}),
		},
	});
	renameSync(file, `${file}.migrated`);
	// The hoster proved its machine with its own key: the runner that takes its token takes its key too.
	const oldKey = join(oldDir, "device.key");
	const key = join(dataDir, "device.key");
	if (tookToken && existsSync(oldKey) && !existsSync(key)) {
		copyFileSync(oldKey, key);
		chmodSync(key, 0o600);
	}
	// Apps, sources, logs and the proxy's files go along, unless hosting already has a directory of its own.
	const target = hostingDir(dataDir);
	if (!existsSync(target)) renameSync(oldDir, target);
	log.info("hosting_migrated", { from: file, listen: old.listen ?? null, domain: old.domain ?? null, token: tookToken ? "moved into the runner config" : "kept the runner's own", note: "the hoster's settings are now the runner's hosting settings; turn hosting on in the runner's settings in Yard" });
	return { tookToken, domain: old.domain ?? null };
}
