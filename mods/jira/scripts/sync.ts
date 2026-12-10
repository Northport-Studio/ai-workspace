/**
 * The Jira sync's outside half (`actions/sync.yaml`): pages through the issues changed since the cursor with Jira
 * Cloud's enhanced search, `GET /rest/api/3/search/jql` (`nextPageToken` paging), and prints them, trimmed to what
 * `actions/upsert.yaml` maps, with the new cursor. It reads `{ site, projects, state, timeZone, email, token }` as JSON
 * on stdin. Saving the issues and the cursor is the steps' work, not this script's.
 *
 * - First run (no cursor): the issues updated in the last BACKFILL_DAYS days, oldest first.
 * - Later runs: `updated >= "<cursor - OVERLAP_MIN, yyyy/MM/dd HH:mm>"`. JQL reads that time in the Jira user's own
 *   time zone (`timeZone` of /myself), and to the minute only, so the overlap re-reads a few issues; the upsert skips
 *   those that are not newer. The overlap also covers Jira's search index lagging behind a write.
 * - At most MAX_ISSUES a run; the rest come next run (`more: true`), from the new cursor.
 * - 401 or 403: fails with the status in words, which Report broken reads as a refused key.
 * - 429: waits `Retry-After` when that is short, else stops and keeps `waitUntil` so the next runs wait.
 */

export const BACKFILL_DAYS = 30;
export const MAX_ISSUES = 500;
export const PAGE_SIZE = 100;
export const OVERLAP_MIN = 2;
/** The longest one 429 is waited out in the run; longer ones end the run. */
const MAX_WAIT_S = 20;
/** Time in the run for waiting on 429s, inside the step's 120 s. */
const WAIT_BUDGET_MS = 60_000;
const FIELDS = "summary,status,updated";

export interface SyncState {
	/** The newest `updated` seen, ISO. */
	cursor: string | null;
	/** Jira asked to slow down until then, ISO. */
	waitUntil: string | null;
}

export interface SyncInput {
	site: string;
	/** Project keys, `ENG, OPS`; all the key can see when empty. */
	projects?: string | null;
	state?: Partial<SyncState> | null;
	timeZone?: string | null;
	email: string;
	token: string;
}

/** An issue as the upsert maps it: the same shape as the webhook's `issue`, trimmed. */
export interface SyncedIssue {
	key: string;
	self: string;
	fields: { summary: string; updated: string; status: { name: string; statusCategory: { key: string } } };
}

export interface SyncResult {
	issues: SyncedIssue[];
	state: SyncState;
	fetched: number;
	pages: number;
	/** The cap was hit: more issues wait for the next run. */
	more: boolean;
	jql: string | null;
	waiting?: string;
}

export interface SyncDeps {
	fetch: (url: string, init: RequestInit) => Promise<Response>;
	now: () => number;
	sleep: (ms: number) => Promise<void>;
}

export class JiraError extends Error {}

/** `ENG, ops` → `project in ("ENG", "OPS") AND `; keys that are not keys are dropped. */
export function projectClause(projects: string | null | undefined): string {
	const keys = [...new Set((projects ?? "").split(/[\s,]+/).map((k) => k.trim().toUpperCase()).filter((k) => /^[A-Z][A-Z0-9_]{0,254}$/.test(k)))];
	return keys.length ? `project in (${keys.map((k) => `"${k}"`).join(", ")}) AND ` : "";
}

/** A time as JQL wants it, `yyyy/MM/dd HH:mm`, in the Jira user's time zone. */
export function jqlTime(ms: number, timeZone: string): string {
	const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
	return `${parts.year}/${parts.month}/${parts.day} ${parts.hour}:${parts.minute}`;
}

const validZone = (zone: string | null | undefined): zone is string => {
	if (!zone) return false;
	try {
		new Intl.DateTimeFormat("en-GB", { timeZone: zone });
		return true;
	} catch {
		return false;
	}
};

export function buildJql(input: Pick<SyncInput, "projects" | "timeZone">, cursor: string | null): string {
	const scope = projectClause(input.projects);
	if (!cursor) return `${scope}updated >= -${BACKFILL_DAYS}d ORDER BY updated ASC`;
	// Without a time zone, UTC less the widest offset: never later than the cursor anywhere.
	const zone = validZone(input.timeZone) ? input.timeZone : "UTC";
	const margin = (OVERLAP_MIN + (zone === input.timeZone ? 0 : 14 * 60)) * 60_000;
	return `${scope}updated >= "${jqlTime(Date.parse(cursor) - margin, zone)}" ORDER BY updated ASC`;
}

/** Seconds from `Retry-After`: a number, or an HTTP date. */
const retryAfter = (value: string | null, now: number): number => {
	const n = Number(value);
	if (value && Number.isFinite(n)) return Math.max(1, n);
	const at = value ? Date.parse(value) : Number.NaN;
	return Number.isFinite(at) ? Math.max(1, Math.ceil((at - now) / 1000)) : 60;
};

const trim = (issue: Record<string, unknown>): SyncedIssue | null => {
	const f = (issue.fields ?? {}) as { summary?: string; updated?: string; status?: { name?: string; statusCategory?: { key?: string } } };
	if (typeof issue.key !== "string" || typeof f.updated !== "string") return null;
	return { key: issue.key, self: String(issue.self ?? ""), fields: { summary: f.summary ?? "", updated: f.updated, status: { name: f.status?.name ?? "", statusCategory: { key: f.status?.statusCategory?.key ?? "" } } } };
};

const errorText = async (res: Response): Promise<string> => {
	const text = await res.text().catch(() => "");
	try {
		const body = JSON.parse(text) as { errorMessages?: string[]; errors?: Record<string, string> };
		return [...(body.errorMessages ?? []), ...Object.values(body.errors ?? {})].join("; ").slice(0, 300);
	} catch {
		return text.replace(/\s+/g, " ").slice(0, 200);
	}
};

const defaultDeps: SyncDeps = { fetch: (url, init) => fetch(url, init), now: () => Date.now(), sleep: (ms) => Bun.sleep(ms) };

export async function sync(input: SyncInput, deps: SyncDeps = defaultDeps): Promise<SyncResult> {
	const started = deps.now();
	const state: SyncState = { cursor: input.state?.cursor ?? null, waitUntil: input.state?.waitUntil ?? null };
	if (!input.site) throw new JiraError("No Jira site: run Set the Jira site first");
	if (state.waitUntil && Date.parse(state.waitUntil) > started) return { issues: [], state, fetched: 0, pages: 0, more: false, jql: null, waiting: state.waitUntil };
	state.waitUntil = null;

	const jql = buildJql(input, state.cursor);
	const auth = `Basic ${Buffer.from(`${input.email}:${input.token}`).toString("base64")}`;
	const byKey = new Map<string, SyncedIssue>();
	let newest = state.cursor ? Date.parse(state.cursor) : 0;
	let fetched = 0;
	let pages = 0;
	let token: string | undefined;
	let waited = 0;
	let more = false;

	while (true) {
		const params = new URLSearchParams({ jql, fields: FIELDS, maxResults: String(PAGE_SIZE) });
		if (token) params.set("nextPageToken", token);
		const res = await deps.fetch(`https://${input.site}/rest/api/3/search/jql?${params}`, { headers: { authorization: auth, accept: "application/json" } });
		if (res.status === 429) {
			const wait = retryAfter(res.headers.get("retry-after"), deps.now());
			if (wait <= MAX_WAIT_S && waited + wait * 1000 <= WAIT_BUDGET_MS) {
				waited += wait * 1000;
				await deps.sleep(wait * 1000);
				continue;
			}
			state.waitUntil = new Date(deps.now() + wait * 1000).toISOString();
			console.error(`Jira answered 429: rate limited, waiting ${wait} s`);
			more = true;
			break;
		}
		if (res.status === 401) throw new JiraError(`Jira answered 401 Unauthorized: the email and API token were refused. ${await errorText(res)}`.trim());
		if (res.status === 403) throw new JiraError(`Jira answered 403 Forbidden: the API token may not search issues. ${await errorText(res)}`.trim());
		if (!res.ok) throw new JiraError(`Jira answered ${res.status} to the search: ${await errorText(res)}`.trim());
		const page = (await res.json()) as { issues?: Record<string, unknown>[]; nextPageToken?: string | null; isLast?: boolean };
		pages++;
		for (const raw of page.issues ?? []) {
			fetched++;
			const issue = trim(raw);
			if (!issue) continue;
			byKey.set(issue.key, issue);
			const at = Date.parse(issue.fields.updated);
			if (at > newest) newest = at;
		}
		token = page.nextPageToken ?? undefined;
		if (page.isLast === true || !token) break;
		if (fetched >= MAX_ISSUES) {
			more = true;
			break;
		}
	}

	// No issue yet in the backfill: start from now, less the overlap the next query adds anyway.
	if (newest) state.cursor = new Date(newest).toISOString();
	else if (!state.cursor && !state.waitUntil) state.cursor = new Date(started).toISOString();
	return { issues: [...byKey.values()], state, fetched, pages, more, jql };
}

if (import.meta.main) {
	try {
		const input = (await Bun.stdin.json()) as SyncInput;
		console.log(JSON.stringify(await sync(input)));
	} catch (err) {
		console.error(err instanceof Error ? err.message : String(err));
		process.exit(1);
	}
}
