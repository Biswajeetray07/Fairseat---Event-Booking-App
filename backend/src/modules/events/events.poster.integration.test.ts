import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import app from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { objectStorage } from "../../service/storage/storage.service.js";
import { assertTestDatabaseSafety } from "../../test/assert-test-database.js";
import { createAccount, createEventOnSale, deleteAccounts } from "../../test/booking-fixtures.js";

// The real app and database. File storage is replaced by the object below, which keeps the
// "files" in memory, so these tests need no storage server.

vi.mock("../../service/storage/storage.service.js", () => {
  const files = new Map<string, Uint8Array>();
  return {
    objectStorage: {
      files,
      createUploadUrl: (key: string) => Promise.resolve(`http://storage.test/upload/${key}`),
      inspect: (key: string, byteCount: number) => {
        const file = files.get(key);
        return Promise.resolve(
          file ? { size: file.length, firstBytes: file.slice(0, byteCount) } : null,
        );
      },
      copy: (fromKey: string, toKey: string) => {
        const file = files.get(fromKey);
        if (file) files.set(toKey, file);
        return Promise.resolve();
      },
      delete: (key: string) => Promise.resolve(void files.delete(key)),
    },
  };
});

const { files } = objectStorage as unknown as { files: Map<string, Uint8Array> };

const TEST_PREFIX = "integ-posters-";
const PNG_START = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_START = [0xff, 0xd8, 0xff, 0xe0];
const MB = 1024 * 1024;

let organizer: Awaited<ReturnType<typeof createAccount>>;
let eventId: string;

/** A file of the given size that begins like a real image. */
function fileStarting(start: number[], size = 1000): Uint8Array {
  const file = new Uint8Array(size);
  file.set(start);
  return file;
}

function path(suffix = "", id = eventId): string {
  return `/api/organizer/events/${id}/poster${suffix}`;
}

/** Asks for an upload link and returns the key that belongs to it. */
async function startUpload(contentType = "image/png", size = 1000): Promise<string> {
  const res = await request(app)
    .post(path("/upload"))
    .set("Authorization", organizer.authorization)
    .send({ contentType, size });
  expect(res.status).toBe(201);
  return res.body.data.key;
}

function setPoster(key: string, authorization = organizer.authorization, id = eventId) {
  return request(app).put(path("", id)).set("Authorization", authorization).send({ key });
}

async function publicEvent() {
  const res = await request(app).get(`/api/events/${eventId}`);
  return res.body.data;
}

beforeAll(async () => {
  assertTestDatabaseSafety();
  await deleteAccounts(TEST_PREFIX);
  organizer = await createAccount(TEST_PREFIX, "ORGANIZER");
}, 30_000);

beforeEach(async () => {
  files.clear();
  eventId = (await createEventOnSale(organizer.id)).id;
}, 30_000);

afterAll(() => deleteAccounts(TEST_PREFIX), 30_000);

describe("an event's poster", { timeout: 30_000 }, () => {
  it("is uploaded with a link, checked, and then shown to everyone", async () => {
    const upload = await request(app)
      .post(path("/upload"))
      .set("Authorization", organizer.authorization)
      .send({ contentType: "image/png", size: 1000 });
    expect(upload.body.data).toMatchObject({
      uploadUrl: expect.stringContaining("http"),
      key: expect.stringMatching(new RegExp(`^uploads/${eventId}/.+\\.png$`)),
      maxBytes: 5 * MB,
    });
    expect((await publicEvent()).posterUrl).toBeNull();

    const { key } = upload.body.data;
    files.set(key, fileStarting(PNG_START));
    const res = await setPoster(key);

    expect(res.status).toBe(200);
    expect(res.body.data.posterUrl).toMatch(new RegExp(`/events/${eventId}/.+\\.png$`));
    expect((await publicEvent()).posterUrl).toBe(res.body.data.posterUrl);
  });

  it("cannot be uploaded where there is no file storage, and the organizer is told so", async () => {
    const ownEvent = async () => {
      const res = await request(app)
        .get(`/api/organizer/events/${eventId}`)
        .set("Authorization", organizer.authorization);
      return res.body.data;
    };
    expect((await ownEvent()).canUploadPoster).toBe(true);

    env.POSTERS_ENABLED = false;
    try {
      expect((await ownEvent()).canUploadPoster).toBe(false);
      const res = await request(app)
        .post(path("/upload"))
        .set("Authorization", organizer.authorization)
        .send({ contentType: "image/png", size: 1000 });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("POSTERS_OFF");
    } finally {
      env.POSTERS_ENABLED = true;
    }
  });

  it("cannot be swapped afterwards with the upload link, which still works", async () => {
    const key = await startUpload();
    const goodFile = fileStarting(PNG_START);
    files.set(key, goodFile);
    const { posterUrl } = (await setPoster(key)).body.data;

    files.set(key, fileStarting([], 50 * MB));

    const poster = [...files.keys()].find((name) => posterUrl.endsWith(`/${name}`));
    expect(poster).toBeDefined();
    expect(poster).not.toBe(key);
    expect(files.get(poster!)).toBe(goodFile);
  });

  it("cannot be swapped in the moment between the check and the copy", async () => {
    const key = await startUpload();
    files.set(key, fileStarting(PNG_START));
    const realCopy = objectStorage.copy;
    const copy = vi.spyOn(objectStorage, "copy").mockImplementationOnce((from, to) => {
      files.set(from, fileStarting([], 50 * MB));
      return realCopy(from, to);
    });

    const res = await setPoster(key);

    expect(copy).toHaveBeenCalledOnce();
    copy.mockRestore();
    expect(res.status).toBe(422);
    expect((await publicEvent()).posterUrl).toBeNull();
    expect([...files.keys()]).toEqual([key]);
  });

  it("replaces the old poster and deletes its file", async () => {
    const first = await startUpload();
    files.set(first, fileStarting(PNG_START));
    await setPoster(first);

    const second = await startUpload("image/jpeg");
    files.set(second, fileStarting(JPEG_START));
    const res = await setPoster(second);

    const left = [...files.keys()];
    expect(left).toHaveLength(1);
    expect(left[0]).toMatch(/\.jpg$/);
    expect(res.body.data.posterUrl.endsWith(`/${left[0]}`)).toBe(true);
  });

  it("can be removed", async () => {
    const key = await startUpload();
    files.set(key, fileStarting(PNG_START));
    await setPoster(key);

    const res = await request(app).delete(path()).set("Authorization", organizer.authorization);

    expect(res.body.data.posterUrl).toBeNull();
    expect(files.size).toBe(0);
  });

  it("is refused and deleted if the file is not the image it claims to be", async () => {
    const key = await startUpload("image/png");
    files.set(key, fileStarting(JPEG_START));

    const res = await setPoster(key);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("POSTER_INVALID");
    expect(files.has(key)).toBe(false);
    expect((await publicEvent()).posterUrl).toBeNull();
  });

  it("is refused and deleted if the file is over 5 MB", async () => {
    const key = await startUpload();
    files.set(key, fileStarting(PNG_START, 5 * MB + 1));

    const res = await setPoster(key);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("POSTER_TOO_LARGE");
    expect(files.has(key)).toBe(false);
  });

  it("gets no upload link if it is announced as over 5 MB, empty, or without a size", async () => {
    const statusFor = async (size?: number) => {
      const res = await request(app)
        .post(path("/upload"))
        .set("Authorization", organizer.authorization)
        .send({ contentType: "image/png", size });
      return res.status;
    };

    expect(await statusFor(5 * MB)).toBe(201);
    expect(await statusFor(5 * MB + 1)).toBe(400);
    expect(await statusFor(0)).toBe(400);
    expect(await statusFor()).toBe(400);
  });

  it("is refused if nothing was uploaded, or the type is not an image we accept", async () => {
    const missing = await setPoster(await startUpload());
    expect(missing.status).toBe(422);
    expect(missing.body.error.code).toBe("POSTER_MISSING");

    const svg = await request(app)
      .post(path("/upload"))
      .set("Authorization", organizer.authorization)
      .send({ contentType: "image/svg+xml", size: 1000 });
    expect(svg.status).toBe(400);
  });

  it("cannot point at a file of another event, or at any other file in storage", async () => {
    const otherEvent = (await createEventOnSale(organizer.id)).id;
    const otherKey = `uploads/${otherEvent}/${crypto.randomUUID()}.png`;
    files.set(otherKey, fileStarting(PNG_START));
    files.set("backups/database.png", fileStarting(PNG_START));

    expect((await setPoster(otherKey)).status).toBe(400);
    expect((await setPoster("backups/database.png")).status).toBe(400);
    expect((await setPoster(`uploads/${eventId}/../../backups/database.png`)).status).toBe(400);

    const event = await prisma.event.findUniqueOrThrow({ where: { id: eventId } });
    expect(event.posterPath).toBeNull();
  });

  it("can only be changed by the event's own organizer", async () => {
    const otherOrganizer = await createAccount(TEST_PREFIX, "ORGANIZER");
    const buyer = await createAccount(TEST_PREFIX, "BUYER");
    const key = await startUpload();
    files.set(key, fileStarting(PNG_START));

    expect((await setPoster(key, otherOrganizer.authorization)).status).toBe(404);
    expect((await setPoster(key, buyer.authorization)).status).toBe(403);
    expect((await request(app).put(path()).send({ key })).status).toBe(401);
  });
});
