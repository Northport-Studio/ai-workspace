/**
 * Where the `yard` CLI keeps what it signed in with (decision 17). The key
 * itself goes in the OS keychain where there is one: macOS Keychain
 * (`security`), libsecret on Linux desktops (`secret-tool`). Elsewhere (a
 * server, Windows, a container, `YARD_CREDENTIAL_STORE=file`) it goes in
 * `credentials.json`, readable only by this user (0600), as the runner keeps
 * its own token. The rest (which API, which key id, which org) is in
 * `config.json` beside it. One profile per API address.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { HostExec } from "../exec.ts";
import { writeFileAtomic } from "../persist.ts";

export interface Profile {
	keyId: string | null;
	email: string;
	name: string;
	store: "keychain" | "file";
	/** The organization `yard org use` picked: commands default to it. */
	org?: string;
}

interface Config {
	current: string | null;
	profiles: Record<string, Profile>;
}

const SERVICE = "yard-cli";

export function configDir(env = process.env): string {
	if (env.YARD_CONFIG_DIR) return env.YARD_CONFIG_DIR;
	if (process.platform === "win32") return join(env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "yard");
	return join(env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "yard");
}

const configFile = () => join(configDir(), "config.json");
const credentialsFile = () => join(configDir(), "credentials.json");

function readJson<T>(file: string, fallback: T): T {
	try {
		return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as T) : fallback;
	} catch {
		return fallback;
	}
}

export function loadConfig(): Config {
	return readJson<Config>(configFile(), { current: null, profiles: {} });
}

function saveConfig(config: Config): void {
	mkdirSync(configDir(), { recursive: true, mode: 0o700 });
	writeFileAtomic(configFile(), `${JSON.stringify(config, null, 2)}\n`, 0o600);
}

/** The keychain this machine has, or null to use the 0600 file. */
async function keychain(exec: HostExec): Promise<"security" | "secret-tool" | null> {
	if (process.env.YARD_CREDENTIAL_STORE === "file") return null;
	const present = async (tool: string) => (await exec(["sh", "-c", `command -v ${tool}`]).catch(() => ({ code: 1 }))).code === 0;
	if (process.platform === "darwin" && (await present("security"))) return "security";
	// libsecret needs a desktop session (a D-Bus secret service); a server has none.
	if (process.platform === "linux" && process.env.DBUS_SESSION_BUS_ADDRESS && (await present("secret-tool"))) return "secret-tool";
	return null;
}

/** Saves the key for an API and makes that API the current one. */
export async function saveLogin(exec: HostExec, apiUrl: string, secret: string, profile: Omit<Profile, "store">): Promise<Profile["store"]> {
	const tool = await keychain(exec);
	let store: Profile["store"] = "file";
	if (tool === "security") {
		// `security -i` reads the command from stdin: the key never appears in the process list, as `-w <key>` would.
		const quote = (v: string) => `"${v.replace(/(["\\])/g, "\\$1")}"`;
		const res = await exec(["security", "-i"], { stdin: `add-generic-password -U -s ${quote(SERVICE)} -a ${quote(apiUrl)} -w ${quote(secret)}\n` });
		if (res.code === 0) store = "keychain";
	} else if (tool === "secret-tool") {
		const res = await exec(["secret-tool", "store", "--label=yard CLI", "service", SERVICE, "account", apiUrl], { stdin: secret });
		if (res.code === 0) store = "keychain";
	}
	if (store === "file") {
		mkdirSync(configDir(), { recursive: true, mode: 0o700 });
		const all = readJson<Record<string, string>>(credentialsFile(), {});
		all[apiUrl] = secret;
		writeFileAtomic(credentialsFile(), `${JSON.stringify(all, null, 2)}\n`, 0o600);
		chmodSync(credentialsFile(), 0o600);
	}
	const config = loadConfig();
	config.profiles[apiUrl] = { ...profile, store, org: config.profiles[apiUrl]?.org ?? profile.org };
	config.current = apiUrl;
	saveConfig(config);
	return store;
}

/** The key for an API: `YARD_API_KEY` first, then the keychain or the file. */
export async function readKey(exec: HostExec, apiUrl: string): Promise<string | null> {
	if (process.env.YARD_API_KEY) return process.env.YARD_API_KEY;
	const profile = loadConfig().profiles[apiUrl];
	if (!profile) return null;
	if (profile.store === "keychain") {
		const res =
			process.platform === "darwin"
				? await exec(["security", "find-generic-password", "-s", SERVICE, "-a", apiUrl, "-w"])
				: await exec(["secret-tool", "lookup", "service", SERVICE, "account", apiUrl]);
		return res.code === 0 ? res.stdout.trim() || null : null;
	}
	return readJson<Record<string, string>>(credentialsFile(), {})[apiUrl] ?? null;
}

/** Forgets an API's key and profile. */
export async function forget(exec: HostExec, apiUrl: string): Promise<void> {
	const config = loadConfig();
	const profile = config.profiles[apiUrl];
	if (profile?.store === "keychain") {
		if (process.platform === "darwin") await exec(["security", "delete-generic-password", "-s", SERVICE, "-a", apiUrl]).catch(() => {});
		else await exec(["secret-tool", "clear", "service", SERVICE, "account", apiUrl]).catch(() => {});
	}
	const all = readJson<Record<string, string>>(credentialsFile(), {});
	if (apiUrl in all) {
		delete all[apiUrl];
		if (Object.keys(all).length) writeFileAtomic(credentialsFile(), `${JSON.stringify(all, null, 2)}\n`, 0o600);
		else rmSync(credentialsFile(), { force: true });
	}
	delete config.profiles[apiUrl];
	if (config.current === apiUrl) config.current = Object.keys(config.profiles)[0] ?? null;
	saveConfig(config);
}

/** Makes `apiUrl` the instance the CLI and the desktop app use, signed in there or not (the desktop's Server setting). */
export function useApi(apiUrl: string): void {
	const config = loadConfig();
	config.current = apiUrl;
	saveConfig(config);
}

export function setOrg(apiUrl: string, org: string): void {
	const config = loadConfig();
	const profile = config.profiles[apiUrl];
	if (!profile) return;
	profile.org = org;
	saveConfig(config);
}
