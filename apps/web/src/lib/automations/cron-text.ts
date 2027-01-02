/** A cron line in words, as the list and the inspector say it: "Every weekday at 08:00". The editor keeps the cron. */
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const list = (words: string[]) => (words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);
const whole = (s: string, max: number) => (/^\d{1,2}$/.test(s) && Number(s) <= max ? Number(s) : null);
const step = (s: string, max: number) => {
	const n = Number(/^\*\/(\d{1,2})$/.exec(s)?.[1] ?? 0);
	// A step that does not divide the hour or the day is not "every n" across its end.
	return n > 0 && (max + 1) % n === 0 ? n : null;
};
const every = (n: number, unit: string) => (n === 1 ? `Every ${unit}` : `Every ${n} ${unit}s`);

/** The week days a field names, Sunday 0; null when it is not a plain list or range. */
function weekdays(field: string): number[] | null {
	const out = new Set<number>();
	for (const part of field.toUpperCase().split(",")) {
		const ends = part.split("-").map((d) => (NAMES.includes(d) ? NAMES.indexOf(d) : whole(d, 7)));
		const [from, to = from] = ends;
		if (from == null || to == null || ends.length > 2 || to < from) return null;
		for (let d = from; d <= to; d++) out.add(d % 7);
	}
	return [...out].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

/** Null when it has no short words: the caller shows the line itself. */
function words(cron: string): { text: string; clock: boolean } | null {
	const [min, hour, dom, month, dow, more] = cron.trim().split(/\s+/);
	if (!min || !hour || !dom || !month || !dow || more || month !== "*") return null;
	const anyDay = dom === "*" && dow === "*";
	const m = whole(min, 59);
	if (hour === "*" && anyDay) {
		const n = min === "*" ? 1 : step(min, 59);
		if (n) return { text: every(n, "minute"), clock: false };
		return m === null ? null : { text: m ? `Every hour at :${String(m).padStart(2, "0")}` : "Every hour", clock: false };
	}
	if (m === null) return null;
	const hours = step(hour, 23);
	if (hours && anyDay && m === 0) return { text: every(hours, "hour"), clock: hours > 1 };
	const at = hour.split(",").map((h) => whole(h, 23));
	if (at.some((h) => h === null)) return null;
	const times = list(at.map((h) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`));
	if (anyDay) return { text: `Every day at ${times}`, clock: true };
	if (dow === "*") {
		const d = whole(dom, 31);
		return d ? { text: `Day ${d} of every month at ${times}`, clock: true } : null;
	}
	const days = dom === "*" ? weekdays(dow) : null;
	if (!days) return null;
	const key = days.join("");
	return { text: `Every ${key === "12345" ? "weekday" : key === "60" ? "weekend day" : days.length === 7 ? "day" : list(days.map((d) => DAYS[d]!))} at ${times}`, clock: true };
}

/** `viewer`: the time zone of whoever looks; another one is named. */
export function cronText(cron: string, timezone: string, viewer = Intl.DateTimeFormat().resolvedOptions().timeZone): string {
	const said = words(cron);
	const zone = timezone === viewer || said?.clock === false ? "" : timezone === "UTC" ? " UTC" : ` (${timezone.split("/").at(-1)!.replaceAll("_", " ")} time)`;
	return `${said?.text ?? cron}${zone}`;
}
