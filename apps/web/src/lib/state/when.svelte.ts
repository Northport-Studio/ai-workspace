/** Waiting for reactive state from outside a component. */

/** Resolves once `read` gives something (the doc page landed, its doc open), or with null after a while. */
export function when<T>(read: () => T | null | undefined, ms = 8000): Promise<T | null> {
	return new Promise((resolve) => {
		let stop: (() => void) | null = null;
		let done = false;
		const finish = (value: T | null) => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			queueMicrotask(() => stop?.());
			resolve(value);
		};
		const timer = setTimeout(() => finish(null), ms);
		stop = $effect.root(() => {
			$effect(() => {
				const value = read();
				if (value) finish(value);
			});
		});
		if (done) stop();
	});
}
