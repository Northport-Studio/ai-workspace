/**
 * `yard secrets …` (plan O, O30): a project's secrets from a terminal.
 *
 *   yard secrets set <NAME> [--project <slug|id>] [--visibility owners|members]   the value from stdin, or typed (hidden)
 *   yard secrets list [--project <slug|id>] [--json]                              names only, never a value
 *
 * The value is never an argument (other people on the machine can read a command line) and never logged: it is read
 * from stdin or a hidden prompt, sealed here with the organization's vault key, and only the sealed envelope is sent
 * (`PUT /v1/projects/{project}/secrets/{name}`). The API cannot open it.
 */
import type { SealedSecret, SecretNameList, SecretNameView } from "@yard/shared/contract";
import { sealSecret, type VaultPublic } from "@yard/shared/vault";
import { explain, type Session, session, unwrap } from "./api.ts";
import { askSecret } from "./runner-shared.ts";
import { arg, fail, has, positionals, say } from "./util.ts";
import { workspaceOf } from "./workspace.ts";

const VALUE_FLAGS = ["server", "api", "org", "project", "workspace", "visibility"];
export const USAGE = `usage:
  yard secrets set <NAME> [--project <slug|id>] [--visibility owners|members]
                                    Set a project secret. The value is read from stdin, or typed (not shown); never give it as an argument
  yard secrets list [--project <slug|id>] [--json]
                                    The project's secrets, by name only
  (--project defaults to $YARD_WORKSPACE inside a box)`;

const NAME = /^[A-Z][A-Z0-9_]{0,99}$/;

export interface SecretsDeps {
	session: () => Promise<Session>;
	/** The value: stdin when it is not a terminal, else a hidden prompt. Null: nothing given. */
	readValue: (name: string) => Promise<string | null>;
	say: (line: string) => void;
}

async function readStdin(): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Uint8Array));
	return Buffer.concat(chunks).toString("utf8");
}

const defaultDeps: SecretsDeps = {
	session,
	readValue: async (name) => {
		if (!process.stdin.isTTY) {
			// A trailing newline is the pipe's (`echo value |`), not the secret's.
			const text = (await readStdin()).replace(/\r?\n$/, "");
			return text.length ? text : null;
		}
		return askSecret(`Value for ${name} (not shown): `);
	},
	say,
};

/** The project a command is about, with its org's vault. */
async function projectOf(s: Session): Promise<{ id: string; orgId: string; vault: VaultPublic | null }> {
	const ref = arg("project") ?? arg("workspace") ?? process.env.YARD_WORKSPACE;
	if (!ref) throw new Error("which project? Give --project <slug|id>");
	const ws = await workspaceOf(s, ref);
	const got = await unwrap(s.client.GET("/v1/workspaces/{ws}/vault", { params: { path: { ws: ws.id } } }));
	return { id: ws.id, orgId: got.orgId, vault: got.vault };
}

/** Seals `value` for the project's org: what is sent instead of the value. */
export async function sealFor(vault: VaultPublic | null, orgId: string, value: string): Promise<SealedSecret> {
	if (!vault) throw new Error("this organization has no vault yet, so secrets cannot be sealed. An org admin sets it up in Settings → Secrets.");
	return sealSecret(vault, "org", orgId, value);
}

export async function secretsCommand(deps: SecretsDeps = defaultDeps): Promise<number> {
	const [action, name] = positionals(1, VALUE_FLAGS);
	try {
		if (!action || action === "help" || has("help")) {
			deps.say(USAGE);
			return action && action !== "help" ? 1 : 0;
		}
		if (action === "set") {
			if (!name || !NAME.test(name)) throw new Error("usage: yard secrets set <NAME> (upper case letters, digits and _), the value on stdin");
			const extra = positionals(1, VALUE_FLAGS).slice(2);
			if (extra.length) throw new Error("the value is never an argument: pipe it in (… | yard secrets set NAME) or type it when asked");
			const visibility = arg("visibility");
			if (visibility && visibility !== "owners" && visibility !== "members") throw new Error("--visibility is owners or members");
			const s = await deps.session();
			const project = await projectOf(s);
			const value = await deps.readValue(name);
			if (!value) throw new Error("no value given: pipe it in, or type it when asked");
			const sealed = await sealFor(project.vault, project.orgId, value);
			const saved = await unwrap(
				s.client.PUT("/v1/projects/{project}/secrets/{name}", { params: { path: { project: project.id, name } }, body: { sealed, ...(visibility ? { visibility: visibility as "owners" | "members" } : {}) } }),
			);
			deps.say(has("json") ? JSON.stringify(saved) : `set ${saved.name} (${saved.visibility === "owners" ? "you and org admins" : "every member"} can see it is there)`);
			return 0;
		}
		if (action === "list" || action === "ls") {
			const s = await deps.session();
			const project = await projectOf(s);
			const list: SecretNameList = await unwrap(s.client.GET("/v1/projects/{project}/secrets", { params: { path: { project: project.id } } }));
			if (has("json")) deps.say(JSON.stringify(list.names.map((n: SecretNameView) => ({ name: n.name, state: n.state, visibility: n.visibility })), null, 2));
			else if (!list.names.length) deps.say("no secrets in this project yet. Add one: … | yard secrets set NAME");
			else for (const n of list.names) deps.say(`${n.name.padEnd(32)} ${n.state.padEnd(9)} ${n.visibility}`);
			return 0;
		}
		deps.say(USAGE);
		return 1;
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}
