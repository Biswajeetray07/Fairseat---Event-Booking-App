import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createManualCode, findManualCodeVersion, readManualCode } from "./tickets.manual-code.js";

describe("the code to type at the door", () => {
  const id = "1b0fc3d2-6d5c-4c5e-9d5b-0a1b2c3d4e5f";
  const code = createManualCode({ id, qrVersion: 1 });

  it("has 16 characters and starts with the ticket's ID", () => {
    expect(code).toHaveLength(16);
    expect(code.startsWith("1B0FC3D2")).toBe(true);
  });

  it("can be typed with spaces and small letters, and with characters that look alike", () => {
    const typed = code.toLowerCase().replace(/0/g, "o").replace(/1/g, "l");
    const inGroups = typed.replace(/(.{4})/g, "$1 ");

    expect(readManualCode(inGroups)).toEqual({ code, idPrefix: "1b0fc3d2" });
  });

  it.each(["", "hello", code.slice(1), `${code}A`, `Z${code.slice(1)}`])(
    "does not accept %j",
    (text) => {
      expect(readManualCode(text)).toBeNull();
    },
  );

  it("tells which version of the ticket it is for", () => {
    const newCode = createManualCode({ id, qrVersion: 3 });

    expect(newCode).not.toBe(code);
    expect(findManualCodeVersion({ id, qrVersion: 3 }, newCode)).toBe(3);
    expect(findManualCodeVersion({ id, qrVersion: 3 }, code)).toBe(1);
    expect(findManualCodeVersion({ id: randomUUID(), qrVersion: 3 }, code)).toBeNull();
  });
});
