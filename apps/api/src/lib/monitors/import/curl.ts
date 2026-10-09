import { checkUrlShape } from "@yard/monitors";
import { basicAuth, hasHeader, importFailed, MAX_CURL_CHARS, okAssertion, type ImportedStep, type ParseResult } from "./types.ts";

/** Flags without a value that change nothing a monitor cares about. */
const NOOP_FLAGS = new Set(["-L", "--location", "--compressed", "-s", "--silent", "-S", "--show-error", "-i", "--include", "-v", "--verbose", "--http1.1", "--http2", "-k", "--insecure", "-#", "--progress-bar", "-f", "--fail"]);

/** Flags that take exactly one following value. */
const VALUE_FLAGS = new Set(["-X", "--request", "-H", "--header", "-d", "--data", "--data-raw", "--data-binary", "--data-ascii", "--data-urlencode", "-F", "--form", "-u", "--user", "-b", "--cookie", "-A", "--user-agent", "-e", "--referer", "--url"]);

/** Splits a command line the way a POSIX shell would: single quotes literal, double quotes with `\` escapes. */
function tokenize(raw: string): string[] {
	const tokens: string[] = [];
	let current = "";
	let inSingle = false;
	let inDouble = false;
	let hasToken = false;
	for (let i = 0; i < raw.length; i++) {
		const ch = raw[i]!;
		if (inSingle) {
			if (ch === "'") inSingle = false;
			else current += ch;
			continue;
		}
		if (inDouble) {
			if (ch === '"') inDouble = false;
			else if (ch === "\\" && i + 1 < raw.length && '"\\$`'.includes(raw[i + 1]!)) current += raw[++i];
			else current += ch;
			continue;
		}
		if (ch === "'" || ch === '"') {
			if (ch === "'") inSingle = true;
			else inDouble = true;
			hasToken = true;
		} else if (ch === "\\" && i + 1 < raw.length) {
			current += raw[++i];
			hasToken = true;
		} else if (/\s/.test(ch)) {
			if (hasToken) tokens.push(current);
			current = "";
			hasToken = false;
		} else {
			current += ch;
			hasToken = true;
		}
	}
	if (hasToken) tokens.push(current);
	return tokens;
}

/** Joins bash (`\`) and Windows cmd (`^`) line continuations and drops a pasted `$ ` prompt. */
function normalize(raw: string): string {
	return raw
		.trim()
		.replace(/\\\r?\n/g, " ")
		.replace(/\^\r?\n/g, " ")
		.replace(/^[$#]\s+/, "");
}

/** Parses one `curl …` command into one step. */
export function parseCurl(raw: string): ParseResult {
	if (!raw.trim()) importFailed("Paste a curl command");
	if (raw.length > MAX_CURL_CHARS) importFailed(`The command is too long (${MAX_CURL_CHARS} characters at most)`);
	const normalized = normalize(raw);
	if (!/^curl\b/.test(normalized)) importFailed("The command must start with curl");

	const tokens = tokenize(normalized).slice(1);
	const warnings: string[] = [];
	const headers: Record<string, string> = {};
	const dataParts: string[] = [];
	const formParts: string[] = [];
	let explicitMethod: string | null = null;
	let url: string | null = null;
	let hasData = false;
	let useGet = false;
	let auth: string | null = null;
	let cookie: string | null = null;
	let userAgent: string | null = null;
	let referer: string | null = null;

	for (let i = 0; i < tokens.length; i++) {
		const tok = tokens[i]!;
		if (NOOP_FLAGS.has(tok)) continue;
		if (tok === "-G" || tok === "--get") {
			useGet = true;
			continue;
		}
		if (VALUE_FLAGS.has(tok)) {
			const value = tokens[++i];
			if (value === undefined) {
				warnings.push(`Ignored ${tok}: it has no value`);
				continue;
			}
			switch (tok) {
				case "-X":
				case "--request":
					explicitMethod = value.toUpperCase();
					break;
				case "-H":
				case "--header": {
					const idx = value.indexOf(":");
					if (idx > 0) headers[value.slice(0, idx).trim()] = value.slice(idx + 1).trim();
					else warnings.push(`Ignored malformed header: ${value}`);
					break;
				}
				case "--data-urlencode":
					dataParts.push(value.includes("=") ? value : `=${value}`);
					hasData = true;
					break;
				case "-F":
				case "--form":
					if (value.includes("=@") || value.startsWith("@")) warnings.push(`Ignored form field with a file upload: ${value}`);
					else formParts.push(value);
					hasData = true;
					break;
				case "-u":
				case "--user":
					auth = value;
					break;
				case "-b":
				case "--cookie":
					cookie = value;
					break;
				case "-A":
				case "--user-agent":
					userAgent = value;
					break;
				case "-e":
				case "--referer":
					referer = value;
					break;
				case "--url":
					url = value;
					break;
				default:
					dataParts.push(value);
					hasData = true;
			}
			continue;
		}
		if (tok.startsWith("-")) {
			warnings.push(`Ignored unsupported curl flag: ${tok}`);
			continue;
		}
		url ??= tok;
	}

	if (!url) return importFailed("No URL found in the curl command");

	if (auth) headers.Authorization = basicAuth(auth);
	if (cookie) headers.Cookie = cookie;
	if (userAgent) headers["User-Agent"] = userAgent;
	if (referer) headers.Referer = referer;

	let body: string | null = null;
	if (formParts.length > 0) {
		body = formParts.map((p) => p.split("=").map(encodeURIComponent).join("=")).join("&");
		if (!hasHeader(headers, "Content-Type")) headers["Content-Type"] = "application/x-www-form-urlencoded";
	} else if (dataParts.length > 0) {
		body = dataParts.join("&");
	}

	if (useGet && body) {
		url = `${url}${url.includes("?") ? "&" : "?"}${body}`;
		body = null;
		hasData = false;
	}

	const contentType = Object.entries(headers).find(([key]) => key.toLowerCase() === "content-type")?.[1] ?? "";
	let bodyType: ImportedStep["bodyType"] = "json";
	if (contentType.includes("json")) bodyType = "json";
	else if (contentType.includes("x-www-form-urlencoded")) bodyType = "form";
	else if (contentType) bodyType = "text";
	else if (body) {
		try {
			JSON.parse(body);
		} catch {
			// curl sends -d data as a form unless told otherwise; the engine would default to JSON.
			bodyType = "form";
			headers["Content-Type"] = "application/x-www-form-urlencoded";
		}
	}

	const method = explicitMethod || (hasData ? "POST" : "GET");
	let name = url;
	try {
		name = `${method} ${new URL(url).pathname}`;
	} catch {
		// A relative or templated URL: the raw string is the name.
	}
	if (!url.includes("{{")) {
		const shape = checkUrlShape(url);
		if (!shape.ok) warnings.push(`The URL ${shape.reason}`);
	}

	return { title: name, steps: [{ name, method, url, headers, bodyType, body, assertions: [okAssertion()] }], variables: [], warnings };
}
