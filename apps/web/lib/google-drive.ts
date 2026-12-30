import { collections, decryptSecret, encryptSecret, type Asset } from "@dailyscribe/core";

/**
 * Google Drive delivery: editions are saved to a "1 Daily Scribe" folder in the
 * reader's own Drive, and they import them on the Kindle Scribe (or read them
 * anywhere). Uses the same Google OAuth client as sign-in but a separate
 * consent, asking only for `drive.file`: files this app creates, nothing else
 * in their Drive. The refresh token is an encrypted `userSecrets` row.
 */
export const DRIVE_PROVIDER = "google-drive" as const;
export const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
/** The digit sorts it above the "Kindle Scribe" folder the Scribe makes (which lists "_" last). */
const FOLDER_NAME = "1 Daily Scribe";
/** Tags our folder, so it's still found after the reader renames or moves it. */
const FOLDER_TAG = { key: "dailyscribe", value: "editions" };
const FOLDER_MIME = "application/vnd.google-apps.folder";
const TIMEOUT_MS = 20_000;
/** Editions older than this go to the Drive bin, so the folder stays short. The dashboard and privacy policy say 7. */
export const DRIVE_KEEP_DAYS = 7;

/** Matched by isPermanentFailure in core: no retry can fix a revoked grant. */
export const DRIVE_RECONNECT_ERROR = "Google Drive is no longer connected. Reconnect it on your dashboard.";

export function driveRedirectUri(origin: string): string {
  return `${origin}/api/drive/callback`;
}

export function driveAuthUrl(origin: string, state: string, loginHint?: string | null): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: googleClient().id,
    redirect_uri: driveRedirectUri(origin),
    response_type: "code",
    scope: DRIVE_SCOPE,
    // offline + consent: always get a refresh token, also on a reconnect.
    access_type: "offline",
    prompt: "consent",
    state,
    ...(loginHint ? { login_hint: loginHint } : {}),
  }).toString();
  return url.toString();
}

function googleClient(): { id: string; secret: string } {
  const id = process.env.AUTH_GOOGLE_ID;
  const secret = process.env.AUTH_GOOGLE_SECRET;
  if (!id || !secret) throw new Error("AUTH_GOOGLE_ID / AUTH_GOOGLE_SECRET are not set.");
  return { id, secret };
}

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  scope?: string;
  error?: string;
}

async function tokenRequest(params: Record<string, string>): Promise<{ ok: boolean; status: number; data: TokenResponse }> {
  const { id, secret } = googleClient();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...params }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as TokenResponse };
}

/** Swap the callback's code for tokens. Google lets people untick a permission, so check it was granted. */
export async function exchangeDriveCode(
  code: string,
  origin: string,
): Promise<{ accessToken: string; refreshToken: string } | "not-granted"> {
  const { ok, status, data } = await tokenRequest({
    code,
    grant_type: "authorization_code",
    redirect_uri: driveRedirectUri(origin),
  });
  if (!ok) throw new Error(`Google token exchange failed: HTTP ${status} ${data.error ?? ""}`.trim());
  if (!(data.scope ?? "").split(" ").includes(DRIVE_SCOPE)) return "not-granted";
  if (!data.access_token || !data.refresh_token) throw new Error("Google returned no refresh token.");
  return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

async function accessTokenFor(refreshToken: string): Promise<string> {
  const { ok, status, data } = await tokenRequest({ refresh_token: refreshToken, grant_type: "refresh_token" });
  if (data.error === "invalid_grant") throw new Error(DRIVE_RECONNECT_ERROR);
  if (!ok || !data.access_token) throw new Error(`Google sign-in for Drive failed: HTTP ${status}`);
  return data.access_token;
}

async function driveFetch(accessToken: string, url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
  const res = await fetch(url, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message = (data.error as { message?: string } | undefined)?.message;
    throw new Error(`Google Drive returned HTTP ${res.status}${message ? `: ${message}` : ""}`);
  }
  return data;
}

const FILES = "https://www.googleapis.com/drive/v3/files";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";

async function findFile(accessToken: string, q: string): Promise<string | undefined> {
  const params = new URLSearchParams({ q, fields: "files(id)", pageSize: "1", orderBy: "createdTime" });
  const { files } = (await driveFetch(accessToken, `${FILES}?${params}`)) as { files?: { id: string }[] };
  return files?.[0]?.id;
}

/** The editions folder's id, created on first use (or again if it was deleted). */
export async function ensureDriveFolder(accessToken: string): Promise<string> {
  const { key, value } = FOLDER_TAG;
  const found = await findFile(
    accessToken,
    `mimeType = '${FOLDER_MIME}' and appProperties has { key='${key}' and value='${value}' } and trashed = false`,
  );
  if (found) return found;
  const created = await driveFetch(accessToken, `${FILES}?fields=id`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME, appProperties: { [key]: value } }),
  });
  return created.id as string;
}

/** Upload one file, replacing one of the same name so a retry or a second test doesn't leave duplicates. */
async function uploadAsset(accessToken: string, folderId: string, asset: Asset): Promise<void> {
  const name = asset.filename.replace(/['\\]/g, "");
  const existing = await findFile(accessToken, `name = '${name}' and '${folderId}' in parents and trashed = false`);
  const boundary = `dailyscribe-${crypto.randomUUID()}`;
  const metadata = existing ? { name } : { name, parents: [folderId] };
  const body = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: ${asset.contentType}\r\n\r\n`,
    ),
    asset.bytes,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  await driveFetch(accessToken, `${UPLOAD}${existing ? `/${existing}` : ""}?uploadType=multipart&fields=id`, {
    method: existing ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body: new Uint8Array(body),
  });
}

/**
 * Move old editions from our folder to the Drive bin, where Google keeps them
 * another 30 days. `drive.file` means the list only ever holds files we made,
 * and one the reader has moved out of the folder is left alone.
 */
async function binOldEditions(accessToken: string, folderId: string, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - DRIVE_KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 19);
  const params = new URLSearchParams({
    q: `'${folderId}' in parents and mimeType = 'application/pdf' and createdTime < '${cutoff}' and trashed = false`,
    fields: "files(id)",
    orderBy: "createdTime",
    pageSize: "20", // any backlog clears over the next few editions
  });
  const { files } = (await driveFetch(accessToken, `${FILES}?${params}`)) as { files?: { id: string }[] };
  for (const { id } of files ?? []) {
    await driveFetch(accessToken, `${FILES}/${id}?fields=id`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trashed: true }),
    });
  }
}

/** Save an edition's files to the reader's Drive, then clear out old ones. */
export async function saveToDrive(refreshToken: string, assets: Asset[], now = new Date()): Promise<void> {
  const accessToken = await accessTokenFor(refreshToken);
  const folderId = await ensureDriveFolder(accessToken);
  for (const asset of assets) await uploadAsset(accessToken, folderId, asset);
  // The edition is saved by now: a failed tidy-up mustn't report it as failed (and so send it again).
  await binOldEditions(accessToken, folderId, now).catch((err) =>
    console.error("tidying old Drive editions failed:", err instanceof Error ? err.message : err),
  );
}

/** Web address of the reader's editions folder, or null if Drive isn't connected. */
export async function driveFolderUrl(userId: string): Promise<string | null> {
  const { userSecrets } = await collections();
  const doc = await userSecrets.findOne({ userId, provider: DRIVE_PROVIDER });
  if (!doc) return null;
  const folderId = await ensureDriveFolder(await accessTokenFor(decryptSecret(doc.data)));
  return `https://drive.google.com/drive/folders/${folderId}`;
}

export async function isDriveConnected(userId: string): Promise<boolean> {
  const { userSecrets } = await collections();
  return Boolean(await userSecrets.findOne({ userId, provider: DRIVE_PROVIDER }, { projection: { _id: 1 } }));
}

export async function storeDriveToken(userId: string, refreshToken: string): Promise<void> {
  const { userSecrets } = await collections();
  await userSecrets.updateOne(
    { userId, provider: DRIVE_PROVIDER },
    { $set: { userId, provider: DRIVE_PROVIDER, data: encryptSecret(refreshToken), updatedAt: new Date() } },
    { upsert: true },
  );
}

/** Forget the token here and, best effort, revoke it at Google. Saved editions stay in the reader's Drive. */
export async function disconnectDrive(userId: string): Promise<void> {
  const { userSecrets } = await collections();
  const doc = await userSecrets.findOneAndDelete({ userId, provider: DRIVE_PROVIDER });
  if (!doc) return;
  try {
    await fetch("https://oauth2.googleapis.com/revoke", {
      method: "POST",
      body: new URLSearchParams({ token: decryptSecret(doc.data) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`revoking Drive access for user ${userId} failed:`, err instanceof Error ? err.message : err);
  }
}
