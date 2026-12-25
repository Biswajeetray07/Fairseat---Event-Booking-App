import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createQrCode, readQrCode } from "./tickets.qr.js";

describe("a ticket's QR code", () => {
  const id = randomUUID();

  it("holds the ticket ID, the version and a signature", () => {
    const [ticketId, version, signature] = createQrCode({ id, qrVersion: 1 }).split(".");

    expect(ticketId).toBe(id);
    expect(version).toBe("1");
    expect(signature).toHaveLength(43);
  });

  it("is always the same for the same ticket", () => {
    expect(createQrCode({ id, qrVersion: 1 })).toBe(createQrCode({ id, qrVersion: 1 }));
  });

  it("has a different signature for another ticket or a new version", () => {
    const codes = [
      createQrCode({ id, qrVersion: 1 }),
      createQrCode({ id, qrVersion: 2 }),
      createQrCode({ id: randomUUID(), qrVersion: 1 }),
    ];

    expect(new Set(codes.map((code) => code.split(".")[2])).size).toBe(3);
  });

  it("can be read again", () => {
    expect(readQrCode(createQrCode({ id, qrVersion: 12 }))).toEqual({ id, qrVersion: 12 });
  });

  it("is refused if anything in it was changed", () => {
    const code = createQrCode({ id, qrVersion: 1 });
    const [, , signature] = code.split(".");

    expect(readQrCode(`${randomUUID()}.1.${signature}`)).toBeNull();
    expect(readQrCode(`${id}.2.${signature}`)).toBeNull();
    expect(readQrCode(`${id}.1.${"A".repeat(43)}`)).toBeNull();
    expect(readQrCode(`${id}.1.${"é".repeat(43)}`)).toBeNull();
    expect(readQrCode(`${code}A`)).toBeNull();
    expect(readQrCode("https://example.com")).toBeNull();
  });
});
