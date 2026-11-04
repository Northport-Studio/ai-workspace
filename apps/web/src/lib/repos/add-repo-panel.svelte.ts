/** "Add a repository": connecting one from the list and creating a new one, with what each says. What `AddRepoPanel` draws. */
import type { ReposState } from "#lib/state/repos.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export function addRepoPanel(repos: () => ReposState) {
	let newName = $state("");
	let newPrivate = $state(true);
	let createError = $state<string | null>(null);

	async function connect(fullName: string) {
		const list = repos();
		if (await list.connect(fullName)) toasts.show(`Connected ${fullName}`);
		else toasts.show(list.error ?? "Could not connect the repository", "error");
	}

	async function create(event: SubmitEvent) {
		event.preventDefault();
		const name = newName.trim();
		if (!/^[A-Za-z0-9_.-]{1,100}$/.test(name)) {
			createError = "Use letters, numbers, dashes, dots and underscores.";
			return;
		}
		createError = null;
		const list = repos();
		if (await list.create(name, newPrivate)) {
			newName = "";
			toasts.show(`Created and connected ${name}`);
		} else createError = list.error;
	}

	return {
		get newName() { return newName; },
		set newName(value) { newName = value; },
		get newPrivate() { return newPrivate; },
		set newPrivate(value) { newPrivate = value; },
		get createError() { return createError; },
		set createError(value) { createError = value; },
		connect,
		create,
	};
}
