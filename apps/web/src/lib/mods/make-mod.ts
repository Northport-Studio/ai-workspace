/**
 * Making a mod with an agent (docs/public/mods/make-with-ai.md): the mod's id from its name, the project its chat lives
 * in ("Mod: <id>"), and what the agent is asked first. The agent writes the folder on its computer, checks it and sends
 * it as a draft; every change after that is a new draft, which replaces the one before.
 */
import { MOD_ID } from "@yard/shared/contract";

/** "Payout card!" → "payout-card"; "" when nothing usable is left. A leading digit gets a "mod-" in front. */
export function modIdOf(name: string): string {
	let id = name
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[̀-ͯ]/g, "")
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "");
	if (/^[0-9]/.test(id)) id = `mod-${id}`;
	id = id.slice(0, 40).replace(/-+$/, "");
	return MOD_ID.test(id) ? id : "";
}

/** The project a mod's chat with the agent lives in. */
export const modChatTitle = (id: string) => `Mod: ${id}`;

/** The first message: what the mod should do, and how the agent hands it over. */
export function makeModMessage(input: { id: string; name: string; what: string; home: "workspace" | "user" | "org" }): string {
	const where = input.home === "user" ? "just for me" : input.home === "org" ? "for the whole org" : "for this workspace";
	return [
		`Make a mod "${input.name}" (id \`${input.id}\`), ${where}.`,
		"",
		"What it should do:",
		input.what.trim(),
		"",
		`Write it in a folder \`${input.id}/\`: a \`mod.json\` with id "${input.id}" and name "${input.name}", and the views, actions and rules it needs (see \`yard mod show checklist\` for an example).`,
		`Check it with \`yard mod check ${input.id} ./${input.id}\`, then send it with \`yard mod draft ${input.id} ./${input.id} --summary "…"\`. I review the draft in the mod editor.`,
		`For every change I ask for after that, send a new draft the same way; it replaces the last one. \`yard mod draft list ${input.id}\` shows my notes on a draft I sent back.`,
	].join("\n");
}

/** Asking for a change to a mod that exists (or is being made): the same handover. */
export function changeModMessage(id: string, what: string): string {
	return [what.trim(), "", `This is about the mod \`${id}\`. Read it with \`yard mod show ${id}\`, change it in a folder \`${id}/\`, check it with \`yard mod check ${id} ./${id}\` and send it with \`yard mod draft ${id} ./${id} --summary "…"\`.`].join("\n");
}

/**
 * A mod's files copied under a new id and name: `mod.json` gets them (and loses `feature` and `by`, which only Yard's
 * own mod and its same-id copy may carry), and the names it owns (`<old>.thing`) are renamed `<new>.thing` in every
 * file. Anything the rename misses shows as a problem in the editor.
 */
export function copyModFiles(files: Record<string, string>, from: string, to: { id: string; name: string }): Record<string, string> {
	const owned = new RegExp(`(?<![\\w-])${from.replace(/[-.]/g, "\\$&")}\\.(?=[a-z])`, "g");
	const out: Record<string, string> = {};
	for (const [path, text] of Object.entries(files)) out[path] = text.replace(owned, `${to.id}.`);
	try {
		const manifest = JSON.parse(out["mod.json"] ?? "{}") as Record<string, unknown>;
		delete manifest.feature;
		delete manifest.by;
		out["mod.json"] = `${JSON.stringify({ ...manifest, id: to.id, name: to.name }, null, 2)}\n`;
	} catch {
		// A mod.json that does not parse is copied as it is; the editor names the problem.
	}
	return out;
}
