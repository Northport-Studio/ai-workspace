/**
 * Source tarballs: written here by this runner (`local:<sha>`) or fetched through the signed GET the API sends, read
 * in-process (no `tar` on the host), and checked for the paths an app needs
 * ("Not on this branch"). Extraction writes only regular files, directories
 * and symlinks, never through a symlink the archive itself made, never
 * outside the target, and never with set-id bits; nothing on the host
 * follows those symlinks afterwards (Docker copies them as links).
 *
 * The archive is expected to hold the repository at its root (`git archive`
 * without `--prefix`), pax headers included.
 */
import { RpcError } from "../rpc.ts";
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** A tarball larger than this (unpacked) is refused. */
export const MAX_SOURCE_BYTES = 1024 * 1024 * 1024;
const MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024;
const KEEP_TARBALLS = 8;

export interface TarEntry {
	path: string;
	type: "file" | "dir" | "symlink" | "other";
	mode: number;
	linkTarget: string;
	data: Uint8Array;
}

const decoder = new TextDecoder();
const field = (b: Uint8Array, start: number, len: number) => {
	const slice = b.subarray(start, start + len);
	const end = slice.indexOf(0);
	return decoder.decode(end === -1 ? slice : slice.subarray(0, end));
};
const octal = (b: Uint8Array, start: number, len: number) => {
	// Base-256 sizes (high bit set) are for files over 8 GiB, which are refused anyway.
	if ((b[start]! & 0x80) !== 0) return Number.POSITIVE_INFINITY;
	const text = field(b, start, len).trim();
	return text ? Number.parseInt(text, 8) : 0;
};

/** `a/./b/` → `a/b`; null for anything that leaves the root. */
export function cleanPath(raw: string): string | null {
	const parts: string[] = [];
	for (const p of raw.replace(/\\/g, "/").split("/")) {
		if (p === "" || p === ".") continue;
		if (p === "..") return null;
		parts.push(p);
	}
	return parts.length ? parts.join("/") : null;
}

function paxRecords(data: Uint8Array): Record<string, string> {
	const out: Record<string, string> = {};
	const text = decoder.decode(data);
	let i = 0;
	while (i < text.length) {
		const space = text.indexOf(" ", i);
		if (space === -1) break;
		const len = Number.parseInt(text.slice(i, space), 10);
		if (!len || len <= 0) break;
		const record = text.slice(space + 1, i + len - 1);
		const eq = record.indexOf("=");
		if (eq > 0) out[record.slice(0, eq)] = record.slice(eq + 1);
		i += len;
	}
	return out;
}

/** Reads a (gzipped) tar: ustar, pax (`x`) and GNU long names. */
export function readTar(input: Uint8Array): TarEntry[] {
	const tar = input[0] === 0x1f && input[1] === 0x8b ? Bun.gunzipSync(input as Uint8Array<ArrayBuffer>) : input;
	if (tar.length > MAX_SOURCE_BYTES) throw new RpcError("source_too_large", "the source is larger than 1 GiB");
	const entries: TarEntry[] = [];
	let offset = 0;
	let longName: string | null = null;
	let longLink: string | null = null;
	let pax: Record<string, string> = {};
	while (offset + 512 <= tar.length) {
		const header = tar.subarray(offset, offset + 512);
		if (header.every((b) => b === 0)) break;
		const size = octal(header, 124, 12);
		if (!Number.isFinite(size) || offset + 512 + size > tar.length) throw new RpcError("bad_source", "the source tarball is damaged");
		const type = String.fromCharCode(header[156] || 48);
		const data = tar.subarray(offset + 512, offset + 512 + size);
		offset += 512 + Math.ceil(size / 512) * 512;
		if (type === "x") {
			pax = paxRecords(data);
			continue;
		}
		if (type === "g") continue;
		if (type === "L") {
			longName = field(data, 0, data.length);
			continue;
		}
		if (type === "K") {
			longLink = field(data, 0, data.length);
			continue;
		}
		const prefix = decoder.decode(header.subarray(257, 263)).startsWith("ustar") ? field(header, 345, 155) : "";
		const name = pax.path ?? longName ?? (prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100));
		const linkTarget = pax.linkpath ?? longLink ?? field(header, 157, 100);
		pax = {};
		longName = null;
		longLink = null;
		const path = cleanPath(name);
		if (!path) continue;
		const kind: TarEntry["type"] = type === "0" || type === "\0" || type === "7" ? "file" : type === "5" ? "dir" : type === "2" ? "symlink" : "other";
		entries.push({ path, type: kind, mode: octal(header, 100, 8) & 0o777, linkTarget, data });
	}
	return entries;
}

/** Which of `paths` the archive lacks. A path through a symlink counts as missing: hosting never follows one. */
export function missingPaths(entries: TarEntry[], paths: string[]): string[] {
	const dirs = new Set<string>();
	const files = new Set<string>();
	const links = new Set<string>();
	for (const e of entries) {
		if (e.type === "symlink") links.add(e.path);
		else if (e.type === "dir") dirs.add(e.path);
		else files.add(e.path);
		// Parents exist even when the archive has no entry of their own.
		const parts = e.path.split("/");
		for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join("/"));
	}
	return paths.filter((raw) => {
		const p = cleanPath(raw);
		if (p === null) return raw.trim() !== "" && raw.trim() !== "." && raw.trim() !== "/";
		const parts = p.split("/");
		for (let i = 1; i <= parts.length; i++) if (links.has(parts.slice(0, i).join("/"))) return true;
		return !dirs.has(p) && !files.has(p);
	});
}

/**
 * Unpacks into `target` (which must not exist yet), refusing anything that would write through a symlink. Plain
 * `writeFileSync` is safe here: the directory is the runner's own fresh one, which no box can reach.
 */
export function extractTar(entries: TarEntry[], target: string): void {
	const tmp = `${target}.part-${process.pid}`;
	rmSync(tmp, { recursive: true, force: true });
	mkdirSync(tmp, { recursive: true, mode: 0o755 });
	const links = new Set<string>();
	const made = new Set<string>([""]);
	const throughLink = (path: string) => {
		const parts = path.split("/");
		for (let i = 1; i < parts.length; i++) if (links.has(parts.slice(0, i).join("/"))) return true;
		return false;
	};
	const ensureDir = (rel: string) => {
		const parts = rel ? rel.split("/") : [];
		for (let i = 1; i <= parts.length; i++) {
			const d = parts.slice(0, i).join("/");
			if (made.has(d)) continue;
			const abs = join(tmp, d);
			if (existsSync(abs) && !lstatSync(abs).isDirectory()) throw new RpcError("bad_source", `the source has a file where a directory is expected: ${d}`);
			if (!existsSync(abs)) mkdirSync(abs, { mode: 0o755 });
			made.add(d);
		}
	};
	const dirModes: [string, number][] = [];
	for (const e of entries) {
		if (throughLink(e.path) || links.has(e.path)) continue;
		const parent = e.path.includes("/") ? e.path.slice(0, e.path.lastIndexOf("/")) : "";
		const abs = join(tmp, e.path);
		if (e.type === "dir") {
			ensureDir(e.path);
			dirModes.push([abs, (e.mode & 0o755) | 0o700]);
		} else if (e.type === "file") {
			ensureDir(parent);
			if (existsSync(abs)) rmSync(abs, { recursive: true, force: true });
			writeFileSync(abs, e.data, { mode: (e.mode & 0o755) | 0o600, flag: "wx" });
		} else if (e.type === "symlink") {
			ensureDir(parent);
			if (existsSync(abs)) rmSync(abs, { recursive: true, force: true });
			symlinkSync(e.linkTarget, abs);
			links.add(e.path);
		}
	}
	for (const [abs, mode] of dirModes) chmodSync(abs, mode);
	rmSync(target, { recursive: true, force: true });
	renameSync(tmp, target);
}

const SAFE_SHA = /^[A-Za-z0-9._-]{1,80}$/;

/**
 * Keeps a source tarball as `<dir>/tarballs/<sha>.tar.gz`, and only the newest few. The workspace's runner writes it
 * here itself when the app runs on the same runner (`local:<sha>`); else it arrives through a signed URL.
 */
export function storeSource(dir: string, sha: string, body: Uint8Array): void {
	if (!SAFE_SHA.test(sha)) throw new RpcError("invalid_params", "a source sha of letters and digits");
	const store = join(dir, "tarballs");
	mkdirSync(store, { recursive: true, mode: 0o700 });
	const file = join(store, `${sha}.tar.gz`);
	writeFileSync(`${file}.part`, body, { mode: 0o600 });
	renameSync(`${file}.part`, file);
	const old = readdirSync(store)
		.filter((f) => f.endsWith(".tar.gz"))
		.map((f) => ({ f, t: statSync(join(store, f)).mtimeMs }))
		.sort((a, b) => b.t - a.t)
		.slice(KEEP_TARBALLS);
	for (const { f } of old) rmSync(join(store, f), { force: true });
}

/** A source once per sha from `<dir>/tarballs/`: already there (`local:<sha>`, or fetched before), else downloaded. */
export async function fetchSource(dir: string, source: { url: string; sha: string }, fetcher: typeof fetch = fetch): Promise<Uint8Array> {
	if (!SAFE_SHA.test(source.sha)) throw new RpcError("invalid_params", "a source sha of letters and digits");
	const store = join(dir, "tarballs");
	mkdirSync(store, { recursive: true, mode: 0o700 });
	const file = join(store, `${source.sha}.tar.gz`);
	if (existsSync(file)) {
		const now = new Date();
		utimesSync(file, now, now);
		return new Uint8Array(await Bun.file(file).arrayBuffer());
	}
	if (source.url.startsWith("local:")) throw new RpcError("source_unavailable", "the packed source is not on this computer (any more): start the app again");
	const url = new URL(source.url);
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new RpcError("invalid_params", "the source URL is not http(s)");
	const res = await fetcher(url, { redirect: "follow", signal: AbortSignal.timeout(300_000) });
	if (!res.ok) throw new RpcError("source_unavailable", `fetching the source answered ${res.status}`);
	const length = Number(res.headers.get("content-length") ?? 0);
	if (length > MAX_DOWNLOAD_BYTES) throw new RpcError("source_too_large", "the source tarball is larger than 512 MiB");
	const body = new Uint8Array(await res.arrayBuffer());
	if (body.length > MAX_DOWNLOAD_BYTES) throw new RpcError("source_too_large", "the source tarball is larger than 512 MiB");
	storeSource(dir, source.sha, body);
	return body;
}

/** `app.preflight`: for each app, the paths its source lacks. */
export async function preflight(dir: string, source: { url: string; sha: string }, apps: { name: string; paths: string[] }[], fetcher: typeof fetch = fetch): Promise<{ apps: { name: string; missing: string[] }[] }> {
	const entries = readTar(await fetchSource(dir, source, fetcher));
	return { apps: apps.map((a) => ({ name: a.name, missing: missingPaths(entries, a.paths) })) };
}

/** The paths an app needs from its source: its workdir, and the Dockerfile for that kind. */
export function requiredPaths(app: { kind: string; workdir: string | null; file: string | null }): string[] {
	const base = app.workdir ? cleanPath(app.workdir) : null;
	const paths: string[] = [];
	if (base) paths.push(base);
	if (app.kind === "dockerfile") paths.push(base ? `${base}/${app.file ?? "Dockerfile"}` : (app.file ?? "Dockerfile"));
	return paths;
}
