import { createRequire } from "node:module";
import { spawn } from "child_process";
import * as crypto from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import initSqlJs from "sql.js";

const nodeRequire = createRequire(__filename);

export const ACCESS_TOKEN_KEY = "cursorAuth/accessToken";
export const SEAL_PREFIX = "cursor-safe-storage:v1:";

const SEAL_VERSION = Buffer.from("v10");
const NONCE_LENGTH = 12;
const TAG_LENGTH = 16;

const LOCK_CODES = new Set(["EBUSY", "EPERM", "EACCES", "UNKNOWN"]);

export class StateDbNotFoundError extends Error {
  constructor(dbPath: string) {
    super(`Grok Build state database was not found at ${dbPath}.`);
    this.name = "StateDbNotFoundError";
  }
}

export class AccessTokenNotFoundError extends Error {
  constructor() {
    super("Grok Build access token was not found. Sign in to Grok Build on this machine.");
    this.name = "AccessTokenNotFoundError";
  }
}

export class AuthReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuthReadError";
  }
}

export class SessionLockedError extends Error {
  constructor() {
    super("Could not unlock the saved Grok Build session.");
    this.name = "SessionLockedError";
  }
}

export function defaultStateDbPath(
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
  appData: string | undefined = process.env.APPDATA,
): string {
  const storage = path.join("Cursor", "User", "globalStorage", "state.vscdb");
  if (platform === "win32") {
    const roaming = appData ?? path.join(home, "AppData", "Roaming");
    return path.join(roaming, storage);
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", storage);
  }
  return path.join(home, ".config", storage);
}

export function resolveStateDbPath(configuredPath: string | undefined): string {
  const trimmed = configuredPath?.trim();
  if (trimmed) {
    return trimmed;
  }
  return defaultStateDbPath();
}

let sqlPromise: ReturnType<typeof initSqlJs> | undefined;

function loadSql(): ReturnType<typeof initSqlJs> {
  if (!sqlPromise) {
    sqlPromise = initSqlJs({
      locateFile: (file) => nodeRequire.resolve(`sql.js/dist/${file}`),
    });
  }
  return sqlPromise;
}

export async function readAccessToken(dbPath: string): Promise<string> {
  const bytes = await readDatabaseBytes(dbPath);
  const SQL = await loadSql();
  let db: InstanceType<(typeof SQL)["Database"]> | undefined;
  try {
    db = new SQL.Database(bytes);
    const statement = db.prepare("SELECT value FROM ItemTable WHERE key = ?");
    try {
      statement.bind([ACCESS_TOKEN_KEY]);
      if (!statement.step()) {
        throw new AccessTokenNotFoundError();
      }
      const token = tokenFromCell(statement.getAsObject().value);
      if (!token) {
        throw new AccessTokenNotFoundError();
      }
      return await openStoredToken(token, dbPath);
    } finally {
      statement.free();
    }
  } catch (error) {
    if (
      error instanceof AccessTokenNotFoundError ||
      error instanceof AuthReadError ||
      error instanceof SessionLockedError
    ) {
      throw error;
    }
    const message = error instanceof Error ? error.message : "";
    if (message.includes("no such table")) {
      throw new AccessTokenNotFoundError();
    }
    throw new AuthReadError("Grok Build state database could not be opened.");
  } finally {
    db?.close();
  }
}

export function localStatePathFor(dbPath: string): string {
  return path.resolve(path.dirname(dbPath), "..", "..", "Local State");
}

export function unsealStoredToken(stored: string, key: Uint8Array): string {
  if (!stored.startsWith(SEAL_PREFIX)) {
    return stored;
  }
  const blob = Buffer.from(stored.slice(SEAL_PREFIX.length), "base64");
  if (
    key.length !== 32 ||
    blob.length < SEAL_VERSION.length + NONCE_LENGTH + TAG_LENGTH ||
    !blob.subarray(0, SEAL_VERSION.length).equals(SEAL_VERSION)
  ) {
    throw new SessionLockedError();
  }
  const nonce = blob.subarray(SEAL_VERSION.length, SEAL_VERSION.length + NONCE_LENGTH);
  const tag = blob.subarray(blob.length - TAG_LENGTH);
  const data = blob.subarray(SEAL_VERSION.length + NONCE_LENGTH, blob.length - TAG_LENGTH);
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    throw new SessionLockedError();
  }
}

async function openStoredToken(stored: string, dbPath: string): Promise<string> {
  if (!stored.startsWith(SEAL_PREFIX)) {
    return stored;
  }
  if (process.platform !== "win32") {
    throw new SessionLockedError();
  }
  const key = await loadOsCryptKey(localStatePathFor(dbPath));
  return unsealStoredToken(stored, key);
}

async function loadOsCryptKey(localStatePath: string): Promise<Buffer> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await fs.promises.readFile(localStatePath, "utf8"));
  } catch {
    throw new SessionLockedError();
  }
  const encrypted = encryptedKey(parsed);
  if (!encrypted) {
    throw new SessionLockedError();
  }
  const decoded = Buffer.from(encrypted, "base64");
  if (!decoded.subarray(0, 5).equals(Buffer.from("DPAPI"))) {
    throw new SessionLockedError();
  }
  const key = await dpapiUnprotect(decoded.subarray(5));
  if (key.length !== 32) {
    throw new SessionLockedError();
  }
  return key;
}

function encryptedKey(value: unknown): string | undefined {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const osCrypt = (value as { os_crypt?: { encrypted_key?: unknown } }).os_crypt;
  return typeof osCrypt?.encrypted_key === "string" ? osCrypt.encrypted_key : undefined;
}

function dpapiUnprotect(data: Buffer): Promise<Buffer> {
  const command = [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Security",
    "$encoded = [Console]::In.ReadToEnd().Trim()",
    "$bytes = [Convert]::FromBase64String($encoded)",
    "$clear = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Out.Write([Convert]::ToBase64String($clear))",
  ].join("; ");
  const powershell = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  return new Promise((resolve, reject) => {
    const child = spawn(powershell, ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true });
    const stdout: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.resume();
    child.on("error", () => reject(new SessionLockedError()));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new SessionLockedError());
        return;
      }
      resolve(Buffer.from(Buffer.concat(stdout).toString("utf8").trim(), "base64"));
    });
    child.stdin.end(data.toString("base64"));
  });
}

async function readDatabaseBytes(dbPath: string): Promise<Uint8Array> {
  try {
    return await readFileBytes(dbPath);
  } catch (error) {
    if (isEnoent(error)) {
      throw new StateDbNotFoundError(dbPath);
    }
    if (isLockError(error)) {
      return readLockedCopy(dbPath);
    }
    throw new AuthReadError("Could not read the Grok Build state database.");
  }
}

async function readLockedCopy(dbPath: string): Promise<Uint8Array> {
  const directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "cursor-usage-"));
  const copyPath = path.join(directory, "state.vscdb");
  try {
    await fs.promises.copyFile(dbPath, copyPath);
    return await readFileBytes(copyPath);
  } catch (error) {
    if (isEnoent(error)) {
      throw new StateDbNotFoundError(dbPath);
    }
    throw new AuthReadError("Could not read the Grok Build state database because the file is locked.");
  } finally {
    await fs.promises.rm(directory, { recursive: true, force: true });
  }
}

async function readFileBytes(filePath: string): Promise<Uint8Array> {
  return new Uint8Array(await fs.promises.readFile(filePath));
}

function tokenFromCell(value: unknown): string | undefined {
  if (typeof value === "string") {
    return normalizeToken(value);
  }
  if (value instanceof Uint8Array) {
    return normalizeToken(Buffer.from(value).toString("utf8"));
  }
  return undefined;
}

function normalizeToken(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) {
    return undefined;
  }
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === "string" && parsed.trim()) {
        return parsed.trim();
      }
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

function isEnoent(error: unknown): boolean {
  return isErrno(error, "ENOENT");
}

function isLockError(error: unknown): boolean {
  return error instanceof Error && "code" in error && LOCK_CODES.has(String(error.code));
}

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && "code" in error && error.code === code;
}
