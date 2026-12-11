/**
 * Minimal tar.gz and zip writers, so the runner build needs no `tar` or
 * `zip` on the machine that runs it (a Windows CI box, a Debian image).
 */

export interface ArchiveEntry {
	name: string;
	data: Uint8Array;
	/** POSIX mode; executables need 0o755 in a tar. Ignored by zip readers on Windows. */
	mode?: number;
	/** tar only: this entry is a hard link to the named earlier entry (no data of its own). */
	linkTo?: string;
}

// --- tar (ustar) + gzip ----------------------------------------------------

function tarHeader(entry: ArchiveEntry, mtime: number): Uint8Array {
	const header = new Uint8Array(512);
	const write = (offset: number, value: string, length: number) => {
		const bytes = new TextEncoder().encode(value);
		header.set(bytes.subarray(0, length), offset);
	};
	const octal = (value: number, length: number) => value.toString(8).padStart(length - 1, "0") + "\0";
	if (new TextEncoder().encode(entry.name).length > 100) throw new Error(`tar entry name too long: ${entry.name}`);
	write(0, entry.name, 100);
	write(100, octal(entry.mode ?? 0o644, 8), 8);
	write(108, octal(0, 8), 8);
	write(116, octal(0, 8), 8);
	write(124, octal(entry.linkTo ? 0 : entry.data.length, 12), 12);
	write(136, octal(mtime, 12), 12);
	write(148, "        ", 8);
	write(156, entry.linkTo ? "1" : "0", 1);
	if (entry.linkTo) write(157, entry.linkTo, 100);
	write(257, "ustar\0", 6);
	write(263, "00", 2);
	write(265, "root", 32);
	write(297, "root", 32);
	let sum = 0;
	for (const b of header) sum += b;
	write(148, sum.toString(8).padStart(6, "0") + "\0 ", 8);
	return header;
}

export function tarGz(entries: ArchiveEntry[], mtime = Math.floor(Date.now() / 1000)): Uint8Array {
	const parts: Uint8Array[] = [];
	for (const entry of entries) {
		parts.push(tarHeader(entry, mtime));
		if (entry.linkTo) continue;
		parts.push(entry.data);
		const pad = (512 - (entry.data.length % 512)) % 512;
		if (pad) parts.push(new Uint8Array(pad));
	}
	parts.push(new Uint8Array(1024));
	return Bun.gzipSync(concat(parts), { level: 6 });
}

// --- zip (deflate) ---------------------------------------------------------

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[n] = c >>> 0;
	}
	return table;
})();

export function crc32(data: Uint8Array): number {
	let crc = 0xffffffff;
	for (const b of data) crc = CRC_TABLE[(crc ^ b) & 0xff]! ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
}

/** DOS date/time pair for a zip header. */
function dosTime(date: Date): { time: number; date: number } {
	return {
		time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
		date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
	};
}

export function zip(entries: ArchiveEntry[], now = new Date()): Uint8Array {
	const { time, date } = dosTime(now);
	const locals: Uint8Array[] = [];
	const centrals: Uint8Array[] = [];
	let offset = 0;
	for (const entry of entries) {
		const name = new TextEncoder().encode(entry.name);
		const crc = crc32(entry.data);
		const packed = Bun.deflateSync(entry.data, { level: 6 });
		const local = new DataView(new ArrayBuffer(30));
		local.setUint32(0, 0x04034b50, true);
		local.setUint16(4, 20, true);
		local.setUint16(6, 0x0800, true); // utf-8 names
		local.setUint16(8, 8, true); // deflate
		local.setUint16(10, time, true);
		local.setUint16(12, date, true);
		local.setUint32(14, crc, true);
		local.setUint32(18, packed.length, true);
		local.setUint32(22, entry.data.length, true);
		local.setUint16(26, name.length, true);
		local.setUint16(28, 0, true);
		locals.push(new Uint8Array(local.buffer), name, packed);

		const central = new DataView(new ArrayBuffer(46));
		central.setUint32(0, 0x02014b50, true);
		central.setUint16(4, (3 << 8) | 20, true); // made by unix, so the mode below is honoured
		central.setUint16(6, 20, true);
		central.setUint16(8, 0x0800, true);
		central.setUint16(10, 8, true);
		central.setUint16(12, time, true);
		central.setUint16(14, date, true);
		central.setUint32(16, crc, true);
		central.setUint32(20, packed.length, true);
		central.setUint32(24, entry.data.length, true);
		central.setUint16(28, name.length, true);
		central.setUint16(30, 0, true);
		central.setUint16(32, 0, true);
		central.setUint16(34, 0, true);
		central.setUint16(36, 0, true);
		central.setUint32(38, ((entry.mode ?? 0o644) << 16) >>> 0, true);
		central.setUint32(42, offset, true);
		centrals.push(new Uint8Array(central.buffer), name);
		offset += 30 + name.length + packed.length;
	}
	const centralSize = centrals.reduce((n, p) => n + p.length, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054b50, true);
	end.setUint16(4, 0, true);
	end.setUint16(6, 0, true);
	end.setUint16(8, entries.length, true);
	end.setUint16(10, entries.length, true);
	end.setUint32(12, centralSize, true);
	end.setUint32(16, offset, true);
	end.setUint16(20, 0, true);
	return concat([...locals, ...centrals, new Uint8Array(end.buffer)]);
}

/**
 * One file out of a zip, found through its central directory; null when the archive has no such entry. Reads stored
 * and deflated entries (all `zip` above writes), so the release needs no unzip tool: Windows PowerShell's
 * Expand-Archive breaks when PowerShell 7's module path leaks into it, as on GitHub's Windows runners.
 */
export function unzipEntry(archive: Uint8Array, name: string): Uint8Array | null {
	const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
	let end = -1;
	for (let i = archive.length - 22; i >= Math.max(0, archive.length - 22 - 0xffff); i--) {
		if (view.getUint32(i, true) === 0x06054b50) {
			end = i;
			break;
		}
	}
	if (end < 0) throw new Error("not a zip archive");
	const count = view.getUint16(end + 10, true);
	const decoder = new TextDecoder();
	let at = view.getUint32(end + 16, true);
	for (let n = 0; n < count; n++) {
		if (view.getUint32(at, true) !== 0x02014b50) throw new Error("corrupt zip central directory");
		const method = view.getUint16(at + 10, true);
		const size = view.getUint32(at + 20, true);
		const nameLength = view.getUint16(at + 28, true);
		const extra = view.getUint16(at + 30, true);
		const comment = view.getUint16(at + 32, true);
		const local = view.getUint32(at + 42, true);
		const entryName = decoder.decode(archive.subarray(at + 46, at + 46 + nameLength));
		at += 46 + nameLength + extra + comment;
		if (entryName !== name) continue;
		if (view.getUint32(local, true) !== 0x04034b50) throw new Error(`corrupt zip entry ${name}`);
		const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
		const packed = archive.subarray(start, start + size);
		if (method === 0) return packed.slice();
		if (method === 8) return Bun.inflateSync(packed);
		throw new Error(`zip entry ${name} uses unsupported method ${method}`);
	}
	return null;
}

function concat(parts: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
	let at = 0;
	for (const p of parts) {
		out.set(p, at);
		at += p.length;
	}
	return out;
}
