import { createHash } from "node:crypto";
import { BOX_CLI_DIR, BoxCliOp, BoxCliRequest, BoxCliRequestName, type BoxCliProof, type BoxCliResult } from "@yard/shared/protocol";
import { RUNNER_VERSION } from "../version.ts";
import { log } from "../log.ts";
import { safeList, safeRead, safeRemove, safeWrite } from "../fs/safe.ts";
import { type BoxSpec, memberCliDir } from "./driver.ts";

interface Held {
	spec: BoxSpec;
	/** Where its requests are: a member's own directory (`<member>/run/cli/<box id>`), or the box's run directory. */
	root: string;
	dir: string;
	count: number;
	timer: ReturnType<typeof setInterval>;
	inFlight: Set<string>;
	/** Requests left in place because they carry another box's session (`sessionContainer`): never read again. */
	foreign: Set<string>;
}

const POLL_MS = 250;
const MAX_REQUEST = 64 * 1024;
const MAX_IN_FLIGHT = 4;

export interface BoxCliCall {
	workspaceId: string;
	container: string | null;
	session?: string;
	/** In place of `session`: the box's proof, with the digest of the request's JSON as it was written. */
	proof?: BoxCliProof & { digest: string };
	request: BoxCliRequest["request"];
}

/**
 * Carries what the `yard` command in a box asks (`docker/box/yard.ts`) to the
 * API over the runner's link. The box leaves `<run dir>/cli/<id>.json`; this
 * reads it through the path jail (the box owns that directory and can plant
 * symlinks in it), checks it, and calls `box.call` with the workspace and
 * project of the box it was found in, never with any the request names. The
 * answer goes to `<id>.result.json`.
 *
 * A box is only looked at while a turn or terminal that was handed a box
 * session runs in it (`hold`).
 */
export class BoxCliRelay {
	private readonly held = new Map<string, Held>();

	constructor(private readonly call: (params: BoxCliCall) => Promise<BoxCliResult>) {}

	/** Starts answering requests from this box until every holder has let go. */
	hold(spec: BoxSpec): () => void {
		// A member's requests are looked for in their own directory, apart from every other member's in the same box, and
		// in this box's folder of it: the member's directory is the same in every box of the workspace.
		const key = spec.member ? `${spec.id}:${spec.member.user}` : spec.id;
		let entry = this.held.get(key);
		if (!entry) {
			const created: Held = { spec, root: spec.member ? spec.member.dir : spec.runDir, dir: spec.member ? memberCliDir(spec) : BOX_CLI_DIR, count: 0, inFlight: new Set<string>(), foreign: new Set<string>(), timer: setInterval(() => this.sweep(created), POLL_MS) };
			created.timer.unref?.();
			this.held.set(key, created);
			entry = created;
		}
		entry.count++;
		let released = false;
		return () => {
			if (released) return;
			released = true;
			const current = this.held.get(key);
			if (!current || --current.count > 0) return;
			clearInterval(current.timer);
			this.held.delete(key);
		};
	}

	stop(): void {
		for (const entry of this.held.values()) clearInterval(entry.timer);
		this.held.clear();
	}

	private sweep(entry: Held): void {
		const { spec, root, dir } = entry;
		const names = safeList(root, dir);
		// Forget what the box it was meant for has taken (or its `yard` gave up on).
		for (const name of entry.foreign) if (!names.includes(name)) entry.foreign.delete(name);
		for (const name of names) {
			if (entry.inFlight.size >= MAX_IN_FLIGHT) return;
			if (!BoxCliRequestName.test(name) || name.endsWith(".result.json") || entry.inFlight.has(name) || entry.foreign.has(name)) continue;
			const rel = `${dir}/${name}`;
			const raw = safeRead(root, rel, MAX_REQUEST + 1);
			if (!raw) {
				safeRemove(root, rel);
				continue;
			}
			// A folder shared with another box (a member's, before 0.56.0, or any copy of it): a request with another box's
			// session is that box's to answer. Left in place, never sent as from this one; the API checks the claim anyway.
			const claimed = sessionContainer(raw);
			if (claimed !== undefined && claimed !== (spec.container ?? null)) {
				entry.foreign.add(name);
				continue;
			}
			safeRemove(root, rel);
			entry.inFlight.add(name);
			void this.answer(spec, raw)
				.then((result) => {
					try {
						safeWrite(root, `${dir}/${name.replace(/\.json$/, ".result.json")}`, JSON.stringify(result));
					} catch (err) {
						log.warn("box_cli_result_failed", { boxId: spec.id, error: String(err) });
					}
					if (!result.ok) log.info("box_cli_refused", { boxId: spec.id, code: result.code });
				})
				.finally(() => entry.inFlight.delete(name));
		}
	}

	private async answer(spec: BoxSpec, raw: Buffer): Promise<BoxCliResult> {
		if (raw.length > MAX_REQUEST) return { ok: false, code: "invalid_request", error: "The request is too large." };
		let json: unknown;
		try {
			json = JSON.parse(raw.toString("utf8"));
		} catch {
			return { ok: false, code: "invalid_request", error: "The request is not JSON." };
		}
		const parsed = BoxCliRequest.safeParse(json);
		if (!parsed.success) return newerThanRunner(json) ?? { ok: false, code: "invalid_request", error: parsed.error.issues[0]?.message ?? "invalid request" };
		try {
			const { session, proof } = parsed.data;
			// The digest of the request as the box wrote it, before anything here changes it (a secret is sealed later).
			const digest = createHash("sha256").update(JSON.stringify((json as { request: unknown }).request)).digest("hex");
			return await this.call({ workspaceId: spec.workspaceId, container: spec.container, ...(proof ? { proof: { ...proof, digest } } : { session }), request: parsed.data.request });
		} catch (err) {
			const code = (err as { code?: string }).code ?? "unavailable";
			// The runner knew the command and Yard's server did not: the server is the older one.
			if (code === "invalid_params") return { ok: false, code: "api_too_old", error: `Yard's server does not know this command yet (this computer's Yard, ${RUNNER_VERSION}, is newer). It works once the server is updated.` };
			return { ok: false, code, error: code === "link_closed" ? "The computer is not connected to Yard right now; try again in a moment." : (err as Error).message || "The request failed." };
		}
	}
}

/**
 * The project a request's box session names (null: the workspace's box), read from the session's public half: its
 * proof's `claims`, or an older `yard`'s whole session. Unsigned here, so it only decides which box answers; the API
 * verifies it. Undefined when the request does not say (not JSON, no session, claims unreadable).
 */
export function sessionContainer(raw: Buffer): string | null | undefined {
	try {
		const json = JSON.parse(raw.toString("utf8")) as { proof?: { claims?: unknown }; session?: unknown };
		const body = typeof json.proof?.claims === "string" ? json.proof.claims : typeof json.session === "string" ? json.session.split(".")[0] : undefined;
		if (!body) return undefined;
		const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { container?: unknown };
		if (!claims || typeof claims !== "object") return undefined;
		return typeof claims.container === "string" ? claims.container : null;
	} catch {
		return undefined;
	}
}

/**
 * A request this runner's schema refuses because the `yard` command in the box is newer than the runner: a command it
 * does not know at all. The box gets its tools from the runner, so this happens while the runner itself waits for an
 * update (or a box kept an older runner's tools); the answer says so instead of "Invalid discriminator value".
 */
export function newerThanRunner(json: unknown): BoxCliResult | null {
	const request = (json as { request?: { op?: unknown } } | null)?.request;
	if (!request || typeof request.op !== "string") return null;
	// A command it knows with a field it refuses is a bad request (`../repos`), not a newer command.
	if (BoxCliOp.options.some((option) => option.shape.op.safeParse(request.op).success)) return null;
	return { ok: false, code: "runner_too_old", error: `This command needs a newer Yard on this computer (yours is ${RUNNER_VERSION}). Update it: Update on the Computers page, or yard update on its machine.` };
}
