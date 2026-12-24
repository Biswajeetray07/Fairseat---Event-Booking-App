import { createHash, randomUUID } from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";

const ALGORITHM = "HS256";

type TokenType = "access" | "refresh";

function expiresIn(value: string): SignOptions["expiresIn"] {
  // env.ts has already checked the format
  return value as SignOptions["expiresIn"];
}

/** Checks the signature, the expiry, and that the token is the expected type. */
function verifyToken(token: string, secret: string, type: TokenType) {
  const payload = jwt.verify(token, secret, { algorithms: [ALGORITHM] });
  if (typeof payload === "string" || payload.typ !== type || typeof payload.userId !== "string") {
    throw new Error(`Not a valid ${type} token`);
  }
  return payload as JwtPayload & { userId: string };
}

/** `tv` is the user's token version. Raising it in the database revokes older tokens. */
export function signAccessToken({ userId, tv = 0 }: { userId: string; tv?: number }): string {
  return jwt.sign({ userId, tv, typ: "access" }, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: expiresIn(env.JWT_ACCESS_EXPIRES_IN),
  });
}

/** Each refresh token has its own ID, so two created in the same second still differ. */
export function signRefreshToken({ userId }: { userId: string }): string {
  return jwt.sign({ userId, typ: "refresh" }, env.JWT_REFRESH_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: expiresIn(env.JWT_REFRESH_EXPIRES_IN),
    jwtid: randomUUID(),
  });
}

export function verifyAccessToken(token: string): { userId: string; tv: number; exp?: number } {
  const payload = verifyToken(token, env.JWT_ACCESS_SECRET, "access");
  return {
    userId: payload.userId,
    tv: typeof payload.tv === "number" ? payload.tv : 0,
    exp: payload.exp,
  };
}

export function verifyRefreshToken(token: string): { userId: string } {
  const { userId } = verifyToken(token, env.JWT_REFRESH_SECRET, "refresh");
  return { userId };
}

/** Tokens are long and random, so a plain SHA-256 hash is enough to store them safely. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function getTokenExpiresAt(token: string): Date {
  const payload = jwt.decode(token);
  if (!payload || typeof payload === "string" || !payload.exp) {
    throw new Error("Token has no expiry");
  }
  return new Date(payload.exp * 1000);
}
