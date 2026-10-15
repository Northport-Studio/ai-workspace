/** How long a dragged item is held over a target before the target opens, so the item can be placed exactly. */
export const HOLD_MS = 600;

export interface HoldTracker {
	/** The target the pointer is over, and whether it has been held long enough to open. */
	readonly current: { id: string; armed: boolean } | null;
	/** An item is over `id`. Re-entering the same target does not restart the hold. */
	over(id: string): void;
	/** The pointer left `id` (a no-op when another target is current). */
	leave(id: string): void;
	/** The drag ended or dropped: forget the target and stop the timer. */
	end(): void;
}

/**
 * The one hold state machine every surface uses: over a target → armed after `ms` → `onarm(id)` once. A target
 * that re-enters is not armed twice; leaving or ending clears the timer. `onchange` reports every state change so a
 * surface can mirror it (a highlight, a preview).
 */
export function createHoldTracker(options: { onarm?: (id: string) => void; onchange?: (state: { id: string; armed: boolean } | null) => void; ms?: number } = {}): HoldTracker {
	const { onarm, onchange, ms = HOLD_MS } = options;
	let state: { id: string; armed: boolean } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const clear = () => {
		if (timer) clearTimeout(timer);
		timer = null;
	};
	const set = (next: { id: string; armed: boolean } | null) => {
		state = next;
		onchange?.(next);
	};
	return {
		get current() {
			return state;
		},
		over(id) {
			if (state?.id === id) return;
			clear();
			set({ id, armed: false });
			timer = setTimeout(() => {
				timer = null;
				if (state?.id !== id) return;
				set({ id, armed: true });
				onarm?.(id);
			}, ms);
		},
		leave(id) {
			if (state?.id !== id) return;
			clear();
			set(null);
		},
		end() {
			clear();
			if (state) set(null);
		},
	};
}
