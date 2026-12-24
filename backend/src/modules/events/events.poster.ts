import { randomUUID } from "node:crypto";
import { env } from "../../config/env.js";
import { PUBLIC_FOLDER, UPLOAD_FOLDER } from "../../service/storage/storage.folders.js";

// The rules for event posters. A poster is uploaded into a private folder. It is only copied
// to the public one, under a new name, after it has been checked.

export const MAX_POSTER_BYTES = 5 * 1024 * 1024;

/** How long an upload link works. */
export const UPLOAD_LINK_SECONDS = 5 * 60;

/** How much of a file is read to tell what it really is. */
export const SIGNATURE_BYTES = 12;

const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;

export type PosterType = keyof typeof EXTENSIONS;

export const POSTER_TYPES = Object.keys(EXTENSIONS) as [PosterType, ...PosterType[]];

/** Where the browser uploads a file to. The random part makes every upload unique. */
export function newUploadKey(eventId: string, type: PosterType): string {
  return `${UPLOAD_FOLDER}/${eventId}/${randomUUID()}.${EXTENSIONS[type]}`;
}

/** Where a checked poster is kept. No upload link ever points here. */
export function newPosterKey(eventId: string, type: PosterType): string {
  return `${PUBLIC_FOLDER}/${eventId}/${randomUUID()}.${EXTENSIONS[type]}`;
}

/**
 * The type an upload was started for, or null if newUploadKey did not make this key for this
 * event. Without this check, an organizer could point their event at any file in storage.
 */
export function typeOfUploadKey(eventId: string, key: string): PosterType | null {
  const prefix = `${UPLOAD_FOLDER}/${eventId}/`;
  if (!key.startsWith(prefix)) return null;

  const match = /^[0-9a-f-]{36}\.(jpg|png|webp)$/.exec(key.slice(prefix.length));
  return POSTER_TYPES.find((type) => EXTENSIONS[type] === match?.[1]) ?? null;
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

/**
 * What the first bytes of a file say it is. The browser can claim any type and file name, so
 * this is the only answer we trust.
 */
export function detectImageType(bytes: Uint8Array): PosterType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  // "RIFF", four bytes for the size, then "WEBP"
  const isWebp =
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8);
  return isWebp ? "image/webp" : null;
}

/** The address a browser loads the poster from. In production this is a CDN. */
export function posterUrl(posterPath: string | null): string | null {
  return posterPath === null ? null : `${env.STORAGE_PUBLIC_URL}/${posterPath}`;
}
