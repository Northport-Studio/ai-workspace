import { FILE_VERSIONS_FEATURE, OBJECTS_FEATURE, OBJECTS_IMPORT_FEATURE, PHOTO_EDIT_FEATURE, PHOTOS_FEATURE, TRASH_FEATURE } from "@yard/shared/protocol";
import { parseBundlePath } from "@yard/shared/objects";
import { importIntoBundle } from "../objects/import.ts";
import { runInBox } from "../box/driver.ts";
import { createBundle, writeBundleFile } from "../objects/write.ts";
import { bundleTree, listBundles, readBundleFile } from "../objects/read.ts";
import { renameBundle, restoreBundle, trashBundle } from "../objects/rename.ts";
import { editPhoto } from "../photos/edit.ts";
import { exiftoolArgv, exiftoolStdin, parseExiftool } from "../photos/exif.ts";
import { photoSource, scanPhotos } from "../photos/index.ts";
import { paths } from "../config.ts";
import { loadPeerState } from "../sync/peer/scan.ts";
import { thumbnail } from "../photos/thumbs.ts";
import type { Runner } from "../runner.ts";
import { listTrash, purgeTrash, putInTrash, restoreFromTrash } from "../trash.ts";

/** What `capabilities.features` says this runner has (the API checks before it calls). */
export const OBJECT_FEATURES = [OBJECTS_FEATURE, OBJECTS_IMPORT_FEATURE, PHOTOS_FEATURE, PHOTO_EDIT_FEATURE, TRASH_FEATURE, FILE_VERSIONS_FEATURE] as const;

/** A tool the box does not have: the shell's "not found" (127), or its words. */
const missingTool = (code: number, stderr: string) => code === 127 || /not found|no such file/i.test(stderr.slice(0, 500));

/** `objects.*` (plan A3, `objects@1`): a project home's bundles, read and written through the jail. */
export function registerObjectHandlers(this: Runner): void {
	const r = this.registry;
	const home = (workspaceId: string) => this.account(workspaceId).home;
	r.method("objects.list", (p) => {
		if (!p.kind || p.kind === "proto") this.landBundles(p.workspaceId, ["proto"]);
		return listBundles(home(p.workspaceId), p.kind);
	});
	r.method("objects.tree", (p) => bundleTree(home(p.workspaceId), p.bundle));
	r.method("objects.read", (p) => readBundleFile(home(p.workspaceId), p.bundle, p.path, p.maxBytes));
	r.method("objects.write", (p) => {
		const account = this.account(p.workspaceId);
		return writeBundleFile(account.home, this.owner(account), p);
	});
	r.method("objects.create", (p) => {
		const account = this.account(p.workspaceId);
		return createBundle(account.home, this.owner(account), p);
	});
	r.method("objects.rename", (p) => {
		const account = this.account(p.workspaceId);
		return renameBundle(account.home, this.owner(account), p.bundle, p.stem);
	});
	r.method("objects.import", (p) => {
		const account = this.account(p.workspaceId);
		return importIntoBundle(account.home, this.account(p.fromWorkspaceId).home, this.owner(account), p);
	});
	r.method("objects.trash", (p) => {
		const account = this.account(p.workspaceId);
		const move = () => trashBundle(account.home, this.owner(account), p.bundle);
		return parseBundlePath(p.bundle)?.kind === "doc" ? this.docs.trashDoc({ workspaceId: p.workspaceId, container: null }, p.bundle, move) : move();
	});
	r.method("objects.restore", async (p) => {
		const account = this.account(p.workspaceId);
		const restored = restoreBundle(account.home, this.owner(account), p.trashed);
		if (restored.kind === "doc") await this.docs.rescan({ workspaceId: p.workspaceId, container: null });
		return restored;
	});

	/** `trash.*` (plan A12, `trash@1`): the project's trash, what the Files page puts away and brings back. */
	r.method("trash.list", (p) => listTrash(home(p.workspaceId)));
	r.method("trash.put", (p) => {
		const account = this.account(p.workspaceId);
		return putInTrash(account.home, this.owner(account), p.paths, p.by);
	});
	r.method("trash.restore", (p) => {
		const account = this.account(p.workspaceId);
		return restoreFromTrash(account.home, this.owner(account), p.ids);
	});
	r.method("trash.purge", (p) => {
		const account = this.account(p.workspaceId);
		return purgeTrash(account.home, this.owner(account), p.ids);
	});

	/** `photos.*` (plan A38, `photos@1`): the tools run in the project's box, held for the length of the call. */
	const inBox = async <T>(workspaceId: string, fn: (run: (argv: string[], stdin?: string) => Promise<{ code: number; stdout: string; stderr: string }>, boxPath: (rel: string) => string) => Promise<T>) => {
		const account = this.account(workspaceId);
		const spec = await this.boxes.ensure(this.boxes.spec(account, null));
		const release = this.boxes.hold(spec.id, { kind: "background", workspaceId, container: null });
		const home = this.driver.boxPath(spec, account.home);
		try {
			return await fn((argv, stdin) => runInBox(this.driver, spec, argv, { cwd: home, timeoutMs: 5 * 60_000, maxBytes: 32 * 1024 * 1024, ...(stdin !== undefined ? { stdin } : {}) }), (rel) => `${home}/${rel}`);
		} finally {
			release();
		}
	};
	r.method("photos.scan", async (p) => {
		const account = this.account(p.workspaceId);
		const found = await inBox(p.workspaceId, (run) =>
			scanPhotos(account.home, this.owner(account), {
				exif: async (paths) => {
					const res = await run(exiftoolArgv(), exiftoolStdin(paths));
					if (missingTool(res.code, res.stderr)) return null;
					return parseExiftool(res.stdout);
				},
			}),
		);
		// Which machine each photo came from (since 0.74.0): the first writer in its sync history, else this one.
		const peer = loadPeerState(paths(this.config).state, p.workspaceId).entries;
		const self = this.link?.runnerId ?? null;
		return { ...found, photos: found.photos.map((photo) => ({ ...photo, source: photoSource(peer[photo.path]?.vv, self) })) };
	});
	r.method("photos.thumb", (p) => {
		const account = this.account(p.workspaceId);
		return inBox(p.workspaceId, (run, boxPath) =>
			thumbnail(account.home, this.owner(account), p.path, p.size, {
				run: async (argv) => {
					const res = await run(argv);
					return missingTool(res.code, res.stderr) ? null : res.code;
				},
				boxPath,
			}),
		);
	});
	r.method("photos.edit", (p) => {
		const account = this.account(p.workspaceId);
		return inBox(p.workspaceId, (run, boxPath) =>
			editPhoto(account.home, this.owner(account), p, {
				run: async (argv) => {
					const res = await run(argv);
					return missingTool(res.code, res.stderr) ? null : { code: res.code, stdout: res.stdout };
				},
				boxPath,
			}),
		);
	});
}
