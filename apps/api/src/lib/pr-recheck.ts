/**
 * GitHub works out in the background whether an open pull request merges (`mergeable` is `unknown` until it has).
 * While a project's pull requests are undecided, the API asks again a few times by itself, and the project's
 * `container.status` tells open tabs once GitHub has answered: the browser no longer polls the project for it.
 */
export class PrRecheck {
	readonly #pending = new Map<string, ReturnType<typeof setTimeout>>();

	/** `check` asks GitHub again for the project and returns whether any pull request of it is still undecided. */
	constructor(
		private readonly check: (containerId: string, actorId: string) => Promise<boolean>,
		private readonly everyMs = 4_000,
		private readonly maxTries = 15,
	) {}

	/** A read found an undecided pull request: ask again soon, unless that is already on its way. */
	soon(containerId: string, actorId: string, tries = 0): void {
		if (tries === 0 && this.#pending.has(containerId)) return;
		if (tries >= this.maxTries) return void this.#pending.delete(containerId);
		const timer = setTimeout(async () => {
			const undecided = await this.check(containerId, actorId).catch(() => false);
			if (this.#pending.get(containerId) !== timer) return;
			if (undecided) this.soon(containerId, actorId, tries + 1);
			else this.#pending.delete(containerId);
		}, this.everyMs);
		timer.unref?.();
		this.#pending.set(containerId, timer);
	}

	stop(): void {
		for (const timer of this.#pending.values()) clearTimeout(timer);
		this.#pending.clear();
	}
}
