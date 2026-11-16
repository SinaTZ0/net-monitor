import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { env } from "#/env.server";

/*===== Channel Secrets =====*/
// A channel's settings hold a bot token or a webhook URL with a key in it, so they are stored encrypted (PLAN.md 3.6,
// 8): AES-256-GCM under a key derived from `NOTIFY_SECRET_KEY`. A database dump alone doesn't give them away.
// Stored as `v1.<iv>.<tag>.<ciphertext>`, base64url, so a later scheme can sit beside this one.

const key = () => createHash("sha256").update(env.NOTIFY_SECRET_KEY).digest();

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), data]
    .map((part) => (typeof part === "string" ? part : part.toString("base64url")))
    .join(".");
}

/**
 * @throws When the text was encrypted under another key (`NOTIFY_SECRET_KEY` changed) or was altered.
 */
export function decryptSecret(stored: string): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || data === undefined) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
