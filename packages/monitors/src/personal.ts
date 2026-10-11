/**
 * Which columns of a database look personal, judged from the column's name and type alone (no row is read). A
 * detected column starts as "Only people": its values are shown to people and never sent to a model. A person can
 * change that per column; this only picks the start.
 *
 * The name is split into words (`first_name`, `firstName`, `first-name`, `FIRST NAME`), and words are matched whole:
 * `filename` and `hostname` are single words and do not match `name`, `zipped` does not match `zip`.
 */

export type Detected = "personal" | null;

/** `firstName` → `first name`; `user_email` → `user email`; `IPAddress` → `ip address`. */
export function wordsOf(name: string): string[] {
	return name
		.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
		.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
		.toLowerCase()
		.split(/[^a-z0-9]+/)
		.filter(Boolean);
}

/** A word that makes a column personal wherever it stands in the name. */
const ALWAYS = new Set([
	"email", "emails", "mail", "phone", "telephone", "mobile", "msisdn", "fax",
	"address", "addr", "street", "zip", "zipcode", "postcode", "postal",
	"birthday", "birthdate", "birth", "dob",
	"password", "passwd", "pwd", "passphrase", "secret", "token", "tokens", "apikey", "credential", "credentials",
	"ssn", "sin", "nin", "passport", "iban", "bic", "swift", "cvv", "cvc", "pan",
	"firstname", "lastname", "fullname", "surname", "forename", "givenname", "familyname", "middlename", "maidenname", "nickname", "username", "realname", "displayname",
	"login", "salary", "gender", "nationality", "religion", "ethnicity",
	"latitude", "longitude", "lat", "lng", "geolocation", "useragent", "ipaddress", "ipv4", "ipv6",
]);

/** Word pairs that are personal together and say little apart (`card_number`, `tax_id`). */
const PAIRS: [string, string][] = [
	["first", "name"], ["last", "name"], ["full", "name"], ["given", "name"], ["family", "name"], ["middle", "name"], ["maiden", "name"], ["user", "name"], ["display", "name"], ["real", "name"], ["nick", "name"], ["legal", "name"], ["contact", "name"], ["customer", "name"], ["person", "name"], ["owner", "name"], ["author", "name"],
	["card", "number"], ["card", "no"], ["credit", "card"], ["debit", "card"], ["account", "number"], ["bank", "account"], ["routing", "number"],
	["tax", "id"], ["tax", "number"], ["vat", "id"], ["national", "id"], ["social", "security"], ["driver", "license"], ["drivers", "license"], ["driving", "licence"],
	["api", "key"], ["private", "key"], ["secret", "key"], ["access", "key"], ["date", "birth"], ["user", "agent"], ["ip", "address"], ["mac", "address"], ["house", "number"], ["post", "code"],
];

/** A word after which the column is a number or a time about the thing, not the thing: `ip_count`, `email_verified_at`, `token_expires_at`. */
const ABOUT = new Set([
	"count", "counts", "total", "num", "sum", "avg", "min", "max", "length", "len", "size", "bytes",
	"at", "on", "date", "time", "ts", "verified", "confirmed", "valid", "enabled", "disabled", "required", "allowed", "opt", "optin", "sent", "bounced", "changed", "updated", "created", "expires", "expiry", "expired",
	"type", "kind", "status", "state", "format", "version", "policy", "provider", "domain", "template", "limit", "ttl", "attempts", "failures", "hint",
]);

/** Types that hold a count, a flag or a moment: never the personal value itself, except a date of birth. */
const PLAIN_TYPE = /^(bool|boolean|smallint|integer|int|int2|int4|int8|bigint|serial|bigserial|real|double precision|float4|float8|numeric|decimal|money|timestamp|timestamptz|date|time|timetz|interval)\b/;
const TIME_TYPE = /^(timestamp|timestamptz|date|time|timetz)\b/;
const NUMBER_TYPE = /^(smallint|integer|int|int2|int4|int8|bigint|numeric|decimal)\b/;

/** Words that stay personal in a number or date column (`phone bigint`, `birth_date date`, `zip integer`, `card_number bigint`). */
const PERSONAL_AS_NUMBER = new Set(["phone", "telephone", "mobile", "msisdn", "fax", "zip", "zipcode", "postcode", "postal", "ssn", "sin", "nin", "salary", "latitude", "longitude", "lat", "lng", "pan", "cvv", "cvc", "passport"]);
const PERSONAL_AS_DATE = new Set(["birth", "birthday", "birthdate", "dob"]);

/**
 * Whether a column looks personal. `type` is the database's own name for it (`text`, `character varying`,
 * `timestamp with time zone`, `inet`); an empty type judges by the name alone.
 */
export function detectPersonal(name: string, type = ""): Detected {
	const words = wordsOf(name);
	if (!words.length) return null;
	const kind = type.trim().toLowerCase();
	// An address of a machine on the network names the person behind it.
	if (/^(inet|cidr|macaddr)/.test(kind)) return "personal";

	const has = (word: string) => words.includes(word);
	const last = words[words.length - 1]!;
	const hits = new Set<string>();
	for (const word of words) if (ALWAYS.has(word)) hits.add(word);
	for (const [a, b] of PAIRS) if (has(a) && has(b)) (hits.add(a), hits.add(b));
	// `name` alone is a person's name more often than not; `ip` alone is an address.
	if (words.length === 1 && (last === "name" || last === "ip" || last === "ips")) hits.add(last);
	// `client_ip`, `remote_ip`, `ip_v4`: an address, unless the name goes on to count it (handled below).
	if (has("ip") && words.length > 1) hits.add("ip");
	if (!hits.size) return null;

	// A date of birth is personal as a date; other date and time columns are moments about the thing.
	if (TIME_TYPE.test(kind)) return [...hits].some((w) => PERSONAL_AS_DATE.has(w)) ? "personal" : null;
	if (kind.startsWith("bool")) return null;
	if (PLAIN_TYPE.test(kind)) return NUMBER_TYPE.test(kind) && [...hits].some((w) => PERSONAL_AS_NUMBER.has(w)) && !ABOUT.has(last) ? "personal" : has("card") && has("number") && !ABOUT.has(last) ? "personal" : null;

	// `ip_count`, `email_verified`, `password_changed_at`, `token_type`: the name ends in a word about the value.
	if (ABOUT.has(last) && !hits.has(last)) {
		// `birth_date`, `date_of_birth` end in a word from the list and are still the value.
		if ([...hits].some((w) => PERSONAL_AS_DATE.has(w)) && (last === "date" || last === "on")) return "personal";
		return null;
	}
	// A key to another table is not the value: `address_id`, `email_id`. An id of the person's own papers is.
	if ((last === "id" || last === "ids" || last === "uuid") && !(has("tax") || has("vat") || has("national") || has("passport") || has("ssn"))) return null;
	return "personal";
}
