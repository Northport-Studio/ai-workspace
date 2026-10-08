import { type BoxDriver, type BoxSpec, runInBox } from "./box/driver.ts";
import { RpcError } from "./rpc.ts";

/**
 * The runner's side of connected services (`apps/api/src/lib/integrations/jobs.ts`). Results are downloaded, and
 * inputs uploaded, **inside the box** with the workspace user's rights and the box's network, as link previews are:
 * the runner host never fetches a URL a service handed out, and the provider's key never leaves the API. Files are
 * named by the runner; the box only fills them.
 */

/** A generated image or video: 512 MB at most. */
const MAX_DOWNLOAD = 512 * 1024 * 1024;

const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "video/mp4": "mp4", "video/webm": "webm", "video/quicktime": "mov" };
const MIME: Record<string, string> = Object.fromEntries([...Object.entries(EXT).map(([mime, ext]) => [ext, mime]), ["jpeg", "image/jpeg"]]);

export const extFor = (mime: string) => EXT[mime.split(";")[0]!.trim().toLowerCase()] ?? "bin";
export const mimeFor = (path: string) => MIME[path.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

/** Downloads one URL to a path relative to the working directory (`.part` first, then renamed), with a size cap. */
const DOWNLOAD = `
import os, sys, urllib.request
url, dest, cap = sys.argv[1], sys.argv[2], int(sys.argv[3])
if not url.startswith("https://") and not url.startswith("http://"):
    sys.exit(2)
os.makedirs(os.path.dirname(dest), exist_ok=True)
part = dest + ".part"
total = 0
with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Yard/1.0"}), timeout=60) as res, open(part, "wb") as out:
    while True:
        chunk = res.read(1 << 20)
        if not chunk:
            break
        total += len(chunk)
        if total > cap:
            out.close()
            os.remove(part)
            sys.exit(3)
        out.write(chunk)
os.replace(part, dest)
print(total)
`;

/** Sizes of regular files relative to the working directory; a missing one, a link or a directory is left out. */
const INSPECT = `
import json, os, stat, sys
out = []
for path in sys.argv[1:]:
    try:
        st = os.lstat(path)
    except OSError:
        continue
    if stat.S_ISREG(st.st_mode):
        out.append({"path": path, "bytes": st.st_size})
print(json.dumps(out))
`;

/** PUTs one regular file (no link) to a presigned URL with the headers given as JSON. */
const UPLOAD = `
import json, os, stat, sys, urllib.request
path, url, headers = sys.argv[1], sys.argv[2], json.loads(sys.argv[3])
if not url.startswith("https://") and not url.startswith("http://"):
    sys.exit(2)
if not stat.S_ISREG(os.lstat(path).st_mode):
    sys.exit(4)
with open(path, "rb") as f:
    data = f.read()
req = urllib.request.Request(url, data=data, method="PUT", headers=headers)
with urllib.request.urlopen(req, timeout=120) as res:
    if res.status >= 300:
        sys.exit(5)
print(len(data))
`;

/** A path under `uploads/` with no way out of the directory: what jobs read. */
export function inputPath(path: string): string {
	if (!path.startsWith("uploads/") || path.includes("\0") || path.includes("\\") || path.split("/").some((part) => part === "" || part === "." || part === "..")) throw new RpcError("invalid_path", `${path} is not a file under uploads/`);
	return path;
}

export async function downloadInBox(driver: BoxDriver, spec: BoxSpec, cwd: string, url: string, dest: string): Promise<number> {
	const res = await runInBox(driver, spec, ["python3", "-c", DOWNLOAD, url, dest, String(MAX_DOWNLOAD)], { cwd, timeoutMs: 10 * 60_000 });
	if (res.code === 3) throw new RpcError("too_large", "The result is larger than 512 MB.");
	if (res.code !== 0) throw new RpcError("download_failed", "The result could not be downloaded.");
	return Number(res.stdout.trim()) || 0;
}

export async function inspectInBox(driver: BoxDriver, spec: BoxSpec, cwd: string, paths: string[]): Promise<{ path: string; bytes: number; mime: string }[]> {
	const res = await runInBox(driver, spec, ["python3", "-c", INSPECT, ...paths.map(inputPath)], { cwd, timeoutMs: 20_000 });
	if (res.code !== 0) throw new RpcError("inspect_failed", "The files could not be read.");
	return (JSON.parse(res.stdout) as { path: string; bytes: number }[]).map((file) => ({ ...file, mime: mimeFor(file.path) }));
}

export async function uploadFromBox(driver: BoxDriver, spec: BoxSpec, cwd: string, path: string, url: string, headers: Record<string, string>): Promise<number> {
	const res = await runInBox(driver, spec, ["python3", "-c", UPLOAD, inputPath(path), url, JSON.stringify(headers)], { cwd, timeoutMs: 5 * 60_000 });
	if (res.code === 4) throw new RpcError("invalid_path", `${path} is not a regular file`);
	if (res.code !== 0) throw new RpcError("upload_failed", `${path} could not be uploaded.`);
	return Number(res.stdout.trim()) || 0;
}
