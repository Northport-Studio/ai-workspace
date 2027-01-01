/**
 * Where the reader is in a log that grows at its end (`ItemConversation.svelte`). A reader at the end stays there as
 * content comes or grows (a reply being written, a picture that loads); one who scrolled up stays put until they come
 * back down or send something.
 *
 * What scrolls is the log itself (beside the list), which is then drawn at its end, or the page around it: on an
 * item's own page its head, the conversation and the composer scroll as one. That page opens at its top, with the
 * title and the next step.
 */

/** Scrolled back to this close to the end, the reader follows it again. */
const NEAR = 40;
/** An upward move that leaves less than this to the end is rounding, not the reader. */
const SLACK = 4;

const leftOf = (el: HTMLElement) => el.scrollHeight - el.clientHeight - el.scrollTop;

export class LogEnd {
	#log: HTMLElement | null = null;
	/** The log or the element around it that scrolls; null while everything fits. */
	#scroller: HTMLElement | null = null;
	#following = true;
	#drawn = false;
	#top = 0;

	/** The attachment of the element around the content, inside the log (`data-log`). */
	readonly attach = (content: HTMLElement): (() => void) => {
		const log = content.closest<HTMLElement>("[data-log]")!;
		this.#log = log;
		// Scroll events do not bubble: caught on their way down, from whichever element around the log moves.
		const scrolled = (event: Event) => this.#scrolled(event.target);
		document.addEventListener("scroll", scrolled, { capture: true, passive: true });
		const sizes = new ResizeObserver(() => this.#keep());
		sizes.observe(log);
		sizes.observe(content);
		return () => {
			document.removeEventListener("scroll", scrolled, { capture: true });
			sizes.disconnect();
			this.#log = this.#scroller = null;
		};
	};

	/** The content is drawn, or (false) it is being read: the next draw starts afresh. */
	draw(drawn: boolean): void {
		const first = drawn && !this.#drawn;
		this.#drawn = drawn;
		if (!drawn) this.#following = true;
		if (first) {
			const scroller = this.#find();
			if (scroller && scroller !== this.#log) this.#following = leftOf(scroller) <= NEAR;
		}
		if (drawn) this.#keep();
	}

	/** To the end, and on with it: the reader sent something. */
	follow(): void {
		this.#following = true;
		this.#keep();
	}

	/** The nearest element, from the log outwards, with more in it than it shows. */
	#find(): HTMLElement | null {
		for (let el = this.#log; el; el = el.parentElement) {
			if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
		}
		return null;
	}

	#keep(): void {
		const scroller = this.#find();
		this.#scroller = scroller;
		if (!scroller) return;
		if (this.#following && this.#drawn) scroller.scrollTop = scroller.scrollHeight;
		this.#top = scroller.scrollTop;
	}

	#scrolled(target: EventTarget | null): void {
		if (!this.#drawn || !this.#log || !(target instanceof HTMLElement) || !target.contains(this.#log)) return;
		const left = leftOf(target);
		// Only a move up leaves the end: content that grew under the reader does not.
		if (target === this.#scroller && target.scrollTop < this.#top) this.#following = left <= SLACK;
		else if (left <= NEAR) this.#following = true;
		this.#scroller = target;
		this.#top = target.scrollTop;
	}
}
