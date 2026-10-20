import xterm from "@xterm/headless";

/** One row of a terminal's screen: its text, and the colour of its first cell (a 256-colour index, -1 for the default). */
export interface ScreenRow {
	text: string;
	lead: number;
}

/**
 * The block of the reply a TUI is writing, as its screen shows it (`AgentAdapter.screenReply`): its rows, without the
 * TUI's marks and indent. `head`: the first row is the block's first; false when it scrolled off and the rows are what
 * is still visible of it.
 */
export interface ScreenBlock {
	rows: string[];
	head: boolean;
}

/** The screen is read at most this often while the CLI answers. */
const READ_MS = 150;
/** How many finished blocks are remembered, so that one drawn again is not taken for a new one. */
const KEPT = 20;

/** Text compared across the screen and the transcript: the screen shows Markdown rendered and wrapped, so only letters and digits count. */
const bare = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();

/**
 * Follows what a terminal session's CLI draws, to stream the reply it writes before its transcript has the block whole
 * (Claude Code writes only finished blocks there). The PTY's output goes through a headless terminal of the session's
 * size; while the CLI answers (`arm` to `disarm`), the adapter's `screenReply` finds the block being written, and its
 * rows come out as text as they settle: every row but the last, which may still grow. A row once sent is never sent
 * again: when the screen disagrees with what was sent (a resize wraps it anew), nothing more of that block is. Once
 * the transcript has the block (`close`), it is the authoritative copy and the screen's is done with.
 */
export class ScreenReply {
	private readonly term: xterm.Terminal;
	private armed = false;
	/** The block being written: the rows seen so far, how many of them were sent, and whether it can go on. */
	private open: { rows: string[]; sent: number; broken: boolean } | null = null;
	/** Finished blocks, as `bare` text: their first row as the screen showed it, and the transcript's text. */
	private readonly heads: string[] = [];
	private readonly texts: string[] = [];
	private timer: ReturnType<typeof setTimeout> | null = null;

	constructor(
		size: { cols: number; rows: number },
		private readonly find: (rows: ScreenRow[]) => ScreenBlock | null,
		private readonly emit: (text: string) => void,
	) {
		this.term = new xterm.Terminal({ cols: size.cols, rows: size.rows, scrollback: 0, allowProposedApi: true });
	}

	/** Resolves once the terminal has taken it in. */
	write(data: Uint8Array | string): Promise<void> {
		return new Promise((resolve) => this.term.write(data, () => (this.schedule(), resolve())));
	}

	resize(cols: number, rows: number): void {
		if (cols === this.term.cols && rows === this.term.rows) return;
		// Drawn again for another width: rows sent no longer line up with what the screen shows.
		if (cols !== this.term.cols && this.open?.sent) this.open.broken = true;
		this.term.resize(cols, rows);
	}

	/** The CLI took a prompt: the blocks it draws from now on are its answer. */
	arm(): void {
		this.armed = true;
	}

	/** The CLI is done answering: nothing more is sent until the next prompt. */
	disarm(): void {
		this.armed = false;
		this.finish();
	}

	/** The transcript has the block being written, whole: none of it is sent again. */
	close(text: string): void {
		this.finish();
		this.texts.push(bare(text));
		if (this.texts.length > KEPT) this.texts.shift();
	}

	/** Reads the screen now, and sends what settled of the block being written. */
	read(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		if (!this.armed) return;
		const block = this.find(this.screen());
		if (!block || !block.rows.length) return;
		const open = this.open;
		if (!block.head) {
			// The block's start scrolled off: what is visible goes on from the rows sent, where they overlap.
			if (!open || open.broken || !open.sent) return;
			const at = overlap(open.rows.slice(0, open.sent), block.rows);
			if (at < 0) return void (open.broken = true);
			open.rows = [...open.rows.slice(0, open.sent), ...block.rows.slice(at)];
			return this.send(open);
		}
		const head = block.rows[0]!;
		if (open && (open.sent === 0 || head === open.rows[0])) {
			if (open.broken) return;
			if (block.rows.slice(0, open.sent).some((row, i) => row !== open.rows[i])) return void (open.broken = true);
			open.rows = block.rows;
			return this.send(open);
		}
		if (!bare(head) || this.finished(head)) return;
		// The same block, drawn anew (another width): it stays as it was sent.
		if (open && (bare(block.rows.join("")).startsWith(bare(open.rows[0]!)) || bare(open.rows.join("")).startsWith(bare(head)))) return void (open.broken = true);
		this.open = { rows: block.rows, sent: 0, broken: false };
		this.send(this.open);
	}

	dispose(): void {
		if (this.timer) clearTimeout(this.timer);
		this.timer = null;
		this.armed = false;
		this.term.dispose();
	}

	private schedule(): void {
		if (!this.armed || this.timer) return;
		this.timer = setTimeout(() => this.read(), READ_MS);
		this.timer.unref?.();
	}

	private send(open: { rows: string[]; sent: number }): void {
		const settled = open.rows.length - 1;
		if (settled <= open.sent) return;
		const text = open.rows.slice(open.sent, settled).map((row) => `${row}\n`).join("");
		open.sent = settled;
		this.emit(text);
	}

	/** A block whose first row is that of one the transcript already had: drawn again, not new. */
	private finished(head: string): boolean {
		const b = bare(head);
		return this.heads.includes(b) || this.texts.some((text) => text.startsWith(b));
	}

	private finish(): void {
		const open = this.open;
		this.open = null;
		if (!open) return;
		this.heads.push(bare(open.rows[0]!));
		if (this.heads.length > KEPT) this.heads.shift();
	}

	private screen(): ScreenRow[] {
		const buffer = this.term.buffer.active;
		const rows: ScreenRow[] = [];
		for (let y = 0; y < this.term.rows; y++) {
			const line = buffer.getLine(buffer.viewportY + y);
			const cell = line?.getCell(0);
			const lead = !cell || cell.isFgDefault() ? -1 : cell.isFgPalette() ? cell.getFgColor() : -2;
			rows.push({ text: (line?.translateToString(true) ?? "").replace(/ /g, " "), lead });
		}
		return rows;
	}
}

/**
 * Where `seen` goes on in `rows`: the length of the longest end of `seen` that `rows` starts with, or -1. The overlap
 * must hold a row with text: blank rows alone line up anywhere.
 */
export function overlap(seen: string[], rows: string[]): number {
	for (let k = Math.min(seen.length, rows.length); k > 0; k--) {
		const tail = seen.slice(seen.length - k);
		if (tail.every((row, i) => row === rows[i]) && tail.some((row) => row.trim())) return k;
	}
	return -1;
}
