/** `yard runner add-org | remove-org | adopt-data-dir | org-layout`: the organizations one computer serves, and who owns its data. */
import { loadConfig } from "../config.ts";
import type { TokenCheck } from "../config-command.ts";
import { readOwner, releaseOwner } from "../data-dir-owner.ts";
import { yes } from "../docker-install.ts";
import { otherInstance, runningInstance } from "../instance-lock.ts";
import { addOrg, applyAddOrg, listOrgs, orgNamespace, type OrgTokenCheck, PRIMARY_ORG, planAddOrg, removeOrg, rollbackOrgLayout } from "../orgs.ts";
import { loadPersistedConfig, saveRotatedToken, tokenHash } from "../persist.ts";
import { yesNoPrompt } from "../setup-steps.ts";
import { forgetConnection, loadConnections, localIdFor, type Registration } from "./connect.ts";
import { checkOrgToken } from "./enroll.ts";
import { ask, dataDirFlag, fail, hasTerminal, say } from "./runner-shared.ts";
import { arg, has, serverFor } from "./util.ts";

const toOrgCheck = (check: TokenCheck): OrgTokenCheck => (check.ok ? { ok: true, runnerId: check.runnerId } : check);

/**
 * `yard runner add-org <id> <token>`, and option 1 of `yard runner up` on a machine that has a runner: checks the new
 * token, and the saved one when the org is listed already, then adds, updates or refuses (`planAddOrg`). A live runner
 * is replaced only with `replace` or a yes on the terminal. Throws with what to do when nothing was changed.
 */
export async function addOrgCommand(dataDir: string, apiUrl: string, id: string, token: string, replace: boolean, check: typeof checkOrgToken = checkOrgToken): Promise<string> {
	const saved = loadPersistedConfig(dataDir);
	const dir = orgNamespace(dataDir, id).dir;
	const existing = saved?.orgs?.find((o) => o.id === id);
	const quick = planAddOrg(saved, id, token);
	if (quick.action === "unchanged") return `Org ${id} is already added with this token; nothing changed.`;
	if (quick.action === "refuse" && !/already added/.test(quick.reason)) throw new Error(quick.reason);
	const next = await check(apiUrl, token, dir);
	const previous = existing && next.ok ? await check(apiUrl, existing.token, dir) : undefined;
	if (next.ok && previous?.ok && next.org && previous.org && next.org !== previous.org) throw new Error(`this token belongs to org ${next.org}, but ${id} is served with a token of org ${previous.org}; nothing was changed`);
	const checks = { next: toOrgCheck(next), previous: previous && toOrgCheck(previous), owner: readOwner(dir)?.runnerId ?? null, replace };
	let plan = planAddOrg(saved, id, token, checks);
	if (plan.action === "confirm") {
		const answer = hasTerminal() ? ask(yesNoPrompt(plan.question)) : null;
		if (answer === null) throw new Error(`${plan.question} Nothing was changed. To replace it: yard runner add-org ${id} <token> --replace${dataDirFlag(dataDir)}`);
		if (!yes(answer)) throw new Error("nothing was changed");
		plan = planAddOrg(saved, id, token, { ...checks, replace: true });
	}
	applyAddOrg(dataDir, id, token, plan);
	const running = otherInstance(dataDir);
	const session = running !== null ? `The running service (pid ${running}) opens its session within a few seconds.` : "Its session opens when Yard starts.";
	const released = "release" in plan && plan.release ? ` orgs/${id} belonged to computer ${plan.release}; it is released, so this token's computer claims it.` : "";
	if (plan.action === "update") return `Org ${id} updated with the new token${plan.replaces ? ` (it replaces computer ${plan.replaces})` : ""}.${released} ${session}`;
	return `Org ${id} added (${listOrgs(dataDir).length} extra).${released} ${session}`;
}

/**
 * `yard connect` again with the personal runner as this computer's primary: the new runner's token takes the primary's
 * place when it is a newer token of the same runner, or when the primary's runner is gone (removed in Yard). A primary
 * that still works is only replaced with a yes on the terminal. Throws with what to do when nothing was changed.
 */
async function renewPrimary(dataDir: string, apiUrl: string, token: string, check: typeof checkOrgToken = checkOrgToken): Promise<boolean> {
	const saved = loadPersistedConfig(dataDir);
	if (!saved?.token) throw new Error("this computer has no runner of its own yet; nothing was changed");
	if (saved.token === token || saved.replacedTokens?.includes(tokenHash(token))) return false;
	const next = await check(apiUrl, token, dataDir);
	if (!next.ok) throw new Error(next.refused ? `the API refused the new token: ${next.reason}` : `could not check the new token (${next.reason}); nothing was changed`);
	const previous = await check(apiUrl, saved.token, dataDir);
	if (!previous.ok && !previous.refused) throw new Error(`could not check the saved token (${previous.reason}); nothing was changed`);
	if (previous.ok && previous.runnerId !== next.runnerId) {
		const question = `Your own workspaces are served here by computer ${previous.runnerId}, which still works. Replace it with the new computer (${next.runnerId})?`;
		const answer = hasTerminal() ? ask(yesNoPrompt(question)) : null;
		if (answer === null || !yes(answer)) throw new Error(`${question.replace(/ Replace it.*$/, "")} Nothing was changed; remove the new computer in Yard, or run yard connect in a terminal to replace it.`);
	}
	saveRotatedToken(dataDir, saved.token, token);
	return true;
}

/** What `yard connect` did with one organization that came back: `error` when nothing was changed for it. */
export type ConnectedOrg = { reg: Registration; local: string; updated: boolean; error?: string };

/**
 * `yard connect` on a machine that runs already: every runner that came back is served as an organization. One this
 * computer serves already (its old runner removed in Yard, a session that failed) gets the new token the way
 * `yard runner add-org` gives it, keeping `orgs/<id>/` and what is in it. One that cannot be added is reported and
 * the others are still added. The personal runner, made anew by every `yard connect`, takes the place of the one
 * served here already (`localIdFor`): its org entry, or the primary (`renewPrimary`), never another `rnr_…` org.
 */
export async function addConnectedOrgs(dataDir: string, apiUrl: string, regs: Registration[], check: typeof checkOrgToken = checkOrgToken, primary = !!loadPersistedConfig(dataDir)?.token): Promise<ConnectedOrg[]> {
	const done: ConnectedOrg[] = [];
	for (const reg of regs) {
		const orgs = listOrgs(dataDir).map((o) => o.id);
		const local = localIdFor(reg, { connections: loadConnections(dataDir), orgs, primary });
		const listed = orgs.includes(local);
		try {
			if (local === PRIMARY_ORG) {
				await renewPrimary(dataDir, apiUrl, reg.token, check);
				done.push({ reg, local, updated: true });
				continue;
			}
			if (listed) await addOrgCommand(dataDir, apiUrl, local, reg.token, false, check);
			else addOrg(dataDir, local, reg.token);
			done.push({ reg, local, updated: listed });
		} catch (error) {
			done.push({ reg, local, updated: false, error: error instanceof Error ? error.message : String(error) });
		}
	}
	return done;
}

/** `yard runner add-org <org-id> <token> [--replace]` and `yard runner remove-org <org-id>`. */
export async function addRemoveOrgCommand(command: "add-org" | "remove-org"): Promise<number> {
	const config = loadConfig();
	const [id, token] = process.argv.slice(3).filter((a, i, all) => !a.startsWith("-") && !["--server", "--data-dir"].includes(all[i - 1] ?? ""));
	try {
		if (command === "remove-org") {
			if (!id) throw new Error("usage: yard runner remove-org <org-id>");
			removeOrg(config.dataDir, id);
			forgetConnection(config.dataDir, id);
			const running = otherInstance(config.dataDir);
			say(`Org ${id} removed from this computer${running !== null ? `; the running service (pid ${running}) closes its session within a few seconds` : ""}. Its data stays under ${config.dataDir}/orgs/${id}.`);
		} else {
			const t = token ?? process.env.RUNNER_ORG_TOKEN;
			if (!id || !t) throw new Error("usage: yard runner add-org <org-id> <token> [--replace]   (or RUNNER_ORG_TOKEN)");
			const api = serverFor(config.apiUrl);
			say(await addOrgCommand(config.dataDir, api, id, t, has("replace")));
		}
		return 0;
	} catch (error) {
		fail(error instanceof Error ? error.message : String(error));
		return 1;
	}
}

/** `yard runner adopt-data-dir [--org <id>] --yes`: lets the next computer to connect claim a data directory. */
export function adoptDataDirCommand(): number {
	const config = loadConfig();
	const org = arg("org");
	if (org) {
		// An org added with `add-org`: its own directory. The running service opens its session again by itself.
		if (!listOrgs(config.dataDir).some((o) => o.id === org)) {
			fail(`org ${org} is not added to this computer (yard runner status lists the orgs)`);
			return 1;
		}
		const dir = orgNamespace(config.dataDir, org).dir;
		const held = readOwner(dir);
		if (!held?.runnerId) {
			say(`${dir} is not claimed by any computer yet; org ${org}'s next connection claims it.`);
			return 0;
		}
		if (!has("yes")) {
			say(`${dir} belongs to computer ${held.runnerId} (claimed ${held.claimedAt ?? "earlier"} on ${held.host || "another host"}).`);
			say(`Org ${org}'s computer would take over every workspace in it. Only do this when ${held.runnerId} is gone for good.`);
			say("Run again with --yes to go ahead.");
			return 1;
		}
		releaseOwner(dir);
		const running = otherInstance(config.dataDir);
		say(`Released ${dir}: org ${org}'s computer claims it ${running !== null ? `when the running service (pid ${running}) opens its session again, within a few seconds` : "when Yard starts"}.`);
		return 0;
	}
	const owner = readOwner(config.dataDir);
	if (!owner?.runnerId) {
		say(`${config.dataDir} is not claimed by any computer yet; the next one to connect claims it.`);
		return 0;
	}
	const holder = runningInstance(config.dataDir);
	if (holder !== null) {
		fail(`Yard is running from ${config.dataDir} (pid ${holder}); stop it first.`);
		return 1;
	}
	if (!has("yes")) {
		say(`${config.dataDir} belongs to computer ${owner.runnerId} (claimed ${owner.claimedAt ?? "earlier"} on ${owner.host || "another host"}).`);
		say("The next computer to connect from it would take over every workspace in it. Only do this when that computer is gone for good.");
		say("Run again with --yes to go ahead.");
		return 1;
	}
	releaseOwner(config.dataDir);
	say(`Released ${config.dataDir}: the next computer to connect claims it.`);
	return 0;
}

/** `yard runner org-layout rollback`: the single-org layout back from its backup. */
export function orgLayoutCommand(): number {
	const config = loadConfig();
	if (process.argv[3] !== "rollback") {
		fail("usage: yard runner org-layout rollback   (restores the state taken before the per-org layout; stop Yard first, then start the previous version)");
		return 1;
	}
	const running = otherInstance(config.dataDir);
	if (running !== null) {
		fail(`Yard is running on this data directory (pid ${running}). Stop it first.`);
		return 1;
	}
	try {
		rollbackOrgLayout(config.dataDir);
		say(`Restored the single-org layout in ${config.dataDir} from backup-pre-orgs. Start the previous version of Yard now.`);
		return 0;
	} catch (error) {
		fail(error instanceof Error ? error.message : String(error));
		return 1;
	}
}
