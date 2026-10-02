/** Pure helpers for the chat feed. */

export type StepKind = "read" | "edit" | "run" | "search" | "other";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** `Read 3 files, edited 2, ran 1 command`: what a turn's tool steps amount to, in one line. */
export function activitySummary(steps: { kind: StepKind }[]): string {
	const count = (kind: StepKind) => steps.filter((step) => step.kind === kind).length;
	const [read, edit, run, search, other] = [count("read"), count("edit"), count("run"), count("search"), count("other")];
	const parts: string[] = [];
	if (read) parts.push(`read ${plural(read, "file", "files")}`);
	// "edited 2" after "read 3 files": the noun is said once.
	if (edit) parts.push(read ? `edited ${edit}` : `edited ${plural(edit, "file", "files")}`);
	if (run) parts.push(`ran ${plural(run, "command", "commands")}`);
	if (search) parts.push(`searched ${plural(search, "time", "times")}`);
	if (other) parts.push(parts.length ? `${plural(other, "other step", "other steps")}` : plural(other, "step", "steps"));
	const line = parts.join(", ");
	return line ? line[0]!.toUpperCase() + line.slice(1) : "No steps";
}

/**
 * The streaming reply after a refetch. `snapshot` is the text the server had
 * when it answered; `deltas` are the pieces that arrived over the socket
 * while the request was out. Some of them are already in the snapshot: the
 * longest run of leading deltas that the snapshot ends with is skipped, the
 * rest is appended.
 */
export function mergeLiveText(snapshot: string, deltas: string[]): string {
	for (let known = deltas.length; known > 0; known--) {
		if (snapshot.endsWith(deltas.slice(0, known).join(""))) return snapshot + deltas.slice(known).join("");
	}
	return snapshot + deltas.join("");
}

/** `09:12`, the clock time a log line starts with. */
export function clockTime(iso: string): string {
	const at = new Date(iso);
	if (Number.isNaN(at.getTime())) return "";
	return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/**
 * The name a file was uploaded with. Uploads are stored as `<8 characters>-<name>`
 * (`.horus/attachments/jknh2wdf-notes.txt`) so two files with one name do not collide.
 */
export function fileName(path: string): string {
	const name = path.split("/").pop() || path;
	return /(^|\/)(\.horus\/attachments|uploads)\//.test(path) ? name.replace(/^[a-z0-9]{8}-(?=.)/, "") : name;
}
