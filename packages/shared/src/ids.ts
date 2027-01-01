/** Prefixed, sortable-enough ids: `<prefix>_<26 base32 chars>` from 16 random bytes. */
export const ID_PREFIXES = [
	"usr", "org", "ws", "ctr", "rnr", "rpo", "cht", "msg", "blk", "inv", "ses", "sec", "upl", "pky", "fbk", "dpd",
	"ntf", "agt", "evc", "que", "trm", "ghi", "ctx", "cfl", "key", "cli", "rdc", "rpr", "dtk", "adc", "aud", "eml", "usg", "bkt", "smg", "hst", "app", "cth", "cmt", "aen", "hin", "hdc", "sht", "mqi", "oom", "tcf", "tbl", "trn", "trr", "cbk", "edg", "crn", "chk", "hdm", "phn", "ppt",
	"flw", "frn", "menv", "cmon", "cpg", "cex", "isrc", "ibrd", "icrd", "isnp", "malr", "mach", "mvar",
	"stp", "stc", "inc", "incu", "ipm", "mnt", "ssub", "idrf", "iev", "snev",
	"brd", "msrc",
	"catt",
	"fbf", "fbe",
	"vlt", "vgr",
	"doc",
	"plv",
	"lic",
	"rvd",
	"gol", "gst", "gch", "git",
	"dsh",
	"wag", "crw",
	"ded",
	"apenv",
	"act", "acv", "acg", "acr", "acs", "acx", "acf",
	"rrn",
	// A remote run's permission answer (wave 21).
	"rrd",
	"rcn",
	"lnk",
	"cnv", "cvm", "prp", "apr",
	"cyc", "cgl", "tsk", "cal",
	"ent",
	"mdi", "mdr", "mdd", "mda",
	// Where a switchable core feature is on or off (spec D5, `feature_switch`).
	"fts",
	// The new model (plan D, section 3.1): items, aliases, named agents, machine pins, GitHub connections, secret
	// names, data migration runs, sync peers. `ghi` was taken by `github_installation`, hence `ghc`.
	"itm", "als", "agn", "pin", "ghc", "snm", "dmg", "syp",
	// A member asking for GitHub access to a project's repository (DM37).
	"rar",
	// Work apps (plan W): saved views, inbox threads, messages, sources, rules, folders. Pins reuse `pin`.
	"svw", "inb", "ibm", "ibs", "ibr", "ibf",
	// The object registry (DM14): one row per thing a link can point at.
	"obj",
	// Work apps (plan W): item relations, the start-work queue, the run index and its chart notes.
	"irl", "iqu", "run", "ran",
	// A run moved between machines (DM34, W46).
	"rmv",
	// Automations (DM20, A54): an index row's versions; the login vault (DM39).
	"atv", "lgn",
	// Automation runs on the merged engine (A55).
	"atr",
	// Integrations built by agents (A64): an integration's versions.
	"itv",
	// Photos (plan A37): the photo index.
	"pho",
	// Project templates (plan O, O4); rows the legacy archive (DM43) set aside.
	"ptp", "lga",
	// Hosted apps (A72): an app's deploy history.
	"adp",
	// Machines (plan O, O19): a one-time code for adding a machine.
	"mcd",
	// The research library (wave 17): a research doc, an example of it, a use of it.
	"res", "rex", "rus",
	// The model change's rollout record (DM44): an org going live, a rollback, a cleanup step.
	"mge",
	// Item labels (wave 18): an org's or a project's label set.
	"lbl",
	// An item's description (wave 21): one row per saved version.
	"idv",
] as const;
export type IdPrefix = (typeof ID_PREFIXES)[number];

const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

/** Crockford-style lowercase base32 (no padding), the alphabet of every id. */
export function base32(bytes: Uint8Array): string {
	let bits = 0;
	let value = 0;
	let out = "";
	for (const byte of bytes) {
		value = (value << 8) | byte;
		bits += 8;
		while (bits >= 5) {
			out += ALPHABET[(value >>> (bits - 5)) & 31];
			bits -= 5;
		}
	}
	if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
	return out;
}

export function newId(prefix: IdPrefix): string {
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);
	return `${prefix}_${base32(bytes)}`;
}

/** Random URL-safe token (base64url of `bytes` random bytes). */
export function randomToken(bytes = 32): string {
	const buf = new Uint8Array(bytes);
	crypto.getRandomValues(buf);
	let bin = "";
	for (const b of buf) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(input: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
