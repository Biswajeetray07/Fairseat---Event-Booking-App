import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  detectImageType,
  newPosterKey,
  newUploadKey,
  posterUrl,
  typeOfUploadKey,
} from "./events.poster.js";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => [...value].map((character) => character.charCodeAt(0));

describe("detecting what a file really is", () => {
  it("recognises JPEG, PNG and WebP by their first bytes", () => {
    expect(detectImageType(bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10))).toBe("image/jpeg");
    expect(detectImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00))).toBe(
      "image/png",
    );
    expect(detectImageType(bytes(...text("RIFF"), 1, 2, 3, 4, ...text("WEBP")))).toBe("image/webp");
  });

  it("refuses everything else, whatever it is called", () => {
    expect(detectImageType(bytes(...text("<svg onload=alert(1)>")))).toBeNull();
    expect(detectImageType(bytes(...text("GIF89a")))).toBeNull();
    // A sound file starts like WebP, but is not one
    expect(detectImageType(bytes(...text("RIFF"), 1, 2, 3, 4, ...text("WAVE")))).toBeNull();
    expect(detectImageType(bytes())).toBeNull();
  });
});

describe("poster keys", () => {
  const eventId = randomUUID();

  it("belong to one event and keep their type", () => {
    const key = newUploadKey(eventId, "image/png");

    expect(key.startsWith(`uploads/${eventId}/`)).toBe(true);
    expect(typeOfUploadKey(eventId, key)).toBe("image/png");
    expect(newUploadKey(eventId, "image/png")).not.toBe(key);
  });

  it("are refused for another event, and when they were made up", () => {
    const key = newUploadKey(eventId, "image/jpeg");

    expect(typeOfUploadKey(randomUUID(), key)).toBeNull();
    expect(typeOfUploadKey(eventId, `uploads/${eventId}/../secret.jpg`)).toBeNull();
    expect(typeOfUploadKey(eventId, `uploads/${eventId}/photo.jpg`)).toBeNull();
    expect(typeOfUploadKey(eventId, key.replace(".jpg", ".svg"))).toBeNull();
    expect(typeOfUploadKey(eventId, newPosterKey(eventId, "image/jpeg"))).toBeNull();
  });

  it("turn into a public address", () => {
    expect(posterUrl(null)).toBeNull();
    expect(posterUrl("events/a/b.jpg")).toMatch(/^https?:\/\/.+\/events\/a\/b\.jpg$/);
  });
});
