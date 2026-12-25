import { createHash, createSecretKey, randomUUID, type KeyObject } from "node:crypto";
import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";
import { env } from "../config/env.js";

const ALGORITHM = "HS256";

// Given plain text, the library first tries to read it as a public key, on every single check.
// That takes about 40 times as long as the check itself.
const ACCESS_KEY = createSecretKey(Buffer.from(env.JWT_ACCESS_SECRET));
const REFRESH_KEY = createSecretKey(Buffer.from(env.JWT_REFRESH_SECRET));

type TokenType = "access" | "refresh";

function expiresIn(value: string): SignOptions["expiresIn"] {
  // env.ts has already checked the format
  return value as SignOptions["expiresIn"];
}

/** Checks the signature, the expiry, and that the token is the expected type. */
function verifyToken(token: string, key: KeyObject, type: TokenType) {
  const payload = jwt.verify(token, key, { algorithms: [ALGORITHM] });
  if (typeof payload === "string" || payload.typ !== type || typeof payload.userId !== "string") {
    throw new Error(`Not a valid ${type} token`);
  }
  return payload as JwtPayload & { userId: string };
}

/** `tv` is the user's token version. Raising it in the database revokes older tokens. */
export function signAccessToken({ userId, tv = 0 }: { userId: string; tv?: number }): string {
  return jwt.sign({ userId, tv, typ: "access" }, ACCESS_KEY, {
    algorithm: ALGORITHM,
    expiresIn: expiresIn(env.JWT_ACCESS_EXPIRES_IN),
  });
}

/** Each refresh token has its own ID, so two created in the same second still differ. */
export function signRefreshToken({ userId }: { userId: string }): string {
  return jwt.sign({ userId, typ: "refresh" }, REFRESH_KEY, {
    algorithm: ALGORITHM,
    expiresIn: expiresIn(env.JWT_REFRESH_EXPIRES_IN),
    jwtid: randomUUID(),
  });
}

const SECONDS_PER_UNIT = { s: 1, m: 60, h: 60 * 60, d: 24 * 60 * 60 };

const toSeconds = (date: Date) => Math.floor(date.getTime() / 1000);

/** When a refresh token that is signed at this moment expires. */
export function refreshTokenExpiry(signedAt: Date): Date {
  // env.ts has already checked the format
  const lifetime = env.JWT_REFRESH_EXPIRES_IN;
  const unit = lifetime.at(-1) as keyof typeof SECONDS_PER_UNIT;
  const seconds = Number.parseInt(lifetime, 10) * SECONDS_PER_UNIT[unit];
  return new Date((toSeconds(signedAt) + seconds) * 1000);
}

/**
 * The refresh token that takes the place of `previous`. The same input always gives the same
 * token. So if a device asks twice, we can give it the same answer again without storing the
 * token itself.
 */
export function signNextRefreshToken(
  previous: string,
  session: { userId: string; createdAt: Date; expiresAt: Date },
): string {
  const payload = {
    userId: session.userId,
    typ: "refresh",
    iat: toSeconds(session.createdAt),
    exp: toSeconds(session.expiresAt),
  };
  return jwt.sign(payload, REFRESH_KEY, { algorithm: ALGORITHM, jwtid: hashToken(previous) });
}

export function verifyAccessToken(token: string): { userId: string; tv: number; exp?: number } {
  const payload = verifyToken(token, ACCESS_KEY, "access");
  return {
    userId: payload.userId,
    tv: typeof payload.tv === "number" ? payload.tv : 0,
    exp: payload.exp,
  };
}

export function verifyRefreshToken(token: string): { userId: string } {
  const { userId } = verifyToken(token, REFRESH_KEY, "refresh");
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
