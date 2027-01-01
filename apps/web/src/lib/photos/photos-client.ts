/**
 * The Photos app's calls (A39, A42): a project's photos and albums, one photo's thumbnail, and the changes people make
 * (star, caption, Recently deleted, albums and their sharing). One interface so the state can be tested with a fake.
 */
import type { Album, AlbumList, Photo, PhotoEdit, PhotoList, PhotoScanResult } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

export interface PhotoListQuery {
	kind?: "photo" | "video" | "mockup";
	favourite?: boolean;
	q?: string;
	trashed?: boolean;
	before?: string;
}

export interface PhotosClient {
	list(project: string, query: PhotoListQuery): Promise<PhotoList>;
	scan(project: string): Promise<PhotoScanResult>;
	thumb(id: string, size: "256" | "1024"): Promise<string>;
	favourite(id: string, favourite: boolean): Promise<Photo>;
	/** Caption and the like, or the crop tool's crop / turn / straighten (A41): the copy made, or the photo replaced. */
	edit(id: string, body: PhotoEdit): Promise<Photo>;
	remove(id: string): Promise<Photo>;
	restore(id: string): Promise<Photo>;
	albums(project: string): Promise<AlbumList>;
	albumPhotos(album: string): Promise<PhotoList>;
	createAlbum(project: string, title: string): Promise<Album>;
	editAlbum(album: string, add: string[], remove: string[]): Promise<Album>;
	share(album: string, groupId: string | null): Promise<Album>;
}

export const photosApi: PhotosClient = {
	list: (project, query) =>
		unwrap(
			api.GET("/v1/projects/{project}/photos", {
				params: {
					path: { project },
					query: {
						...(query.kind ? { kind: query.kind } : {}),
						...(query.favourite ? { favourite: "true" as const } : {}),
						...(query.q ? { q: query.q } : {}),
						...(query.trashed ? { trashed: "true" as const } : {}),
						...(query.before ? { before: query.before } : {}),
						limit: 500,
					},
				},
			}),
		),
	scan: (project) => unwrap(api.POST("/v1/projects/{project}/photos/scan", { params: { path: { project } } })),
	thumb: async (id, size) => {
		const t = await unwrap(api.GET("/v1/photos/{id}/thumb", { params: { path: { id }, query: { size } } }));
		return `data:${t.mime};base64,${t.content}`;
	},
	favourite: (id, favourite) => unwrap(api.POST("/v1/photos/{id}/favourite", { params: { path: { id } }, body: { favourite } })),
	edit: (id, body) => unwrap(api.POST("/v1/photos/{id}/edit", { params: { path: { id } }, body })),
	remove: (id) => unwrap(api.DELETE("/v1/photos/{id}", { params: { path: { id } } })),
	restore: (id) => unwrap(api.POST("/v1/photos/{id}/restore", { params: { path: { id } } })),
	albums: (project) => unwrap(api.GET("/v1/projects/{project}/albums", { params: { path: { project } } })),
	albumPhotos: (album) => unwrap(api.GET("/v1/albums/{id}/photos", { params: { path: { id: album } } })),
	createAlbum: (project, title) => unwrap(api.POST("/v1/projects/{project}/albums", { params: { path: { project } }, body: { title } })),
	editAlbum: (album, add, remove) => unwrap(api.POST("/v1/albums/{id}/photos", { params: { path: { id: album } }, body: { add, remove } })),
	share: (album, groupId) => unwrap(api.POST("/v1/albums/{id}/share", { params: { path: { id: album } }, body: { groupId } })),
};
