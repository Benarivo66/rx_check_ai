import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import {Request} from "express";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const UNIQUE_FILE = path.resolve(__dirname, "../data/unique-visitors.json");

interface UniqueStore {
  uniqueIds: string[];
}

export function getVisitorId(req: Request): string {
  const forwardedFor = req.headers["x-forwarded-for"];
  const ip =
    (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor)
      ?.split(",")[0]
      ?.trim() ||
    req.socket?.remoteAddress ||
    "unknown-ip";

  const userAgent = String(req.headers["user-agent"] || "unknown-ua");
  const salt = process.env.VISITOR_SALT || "replace-with-env-secret";

  return crypto
    .createHash("sha256")
    .update(`${ip}|${userAgent}|${salt}`)
    .digest("hex");
}

export async function trackUniqueVisitor(visitorId: string): Promise<number> {
  await fs.mkdir(path.dirname(UNIQUE_FILE), { recursive: true });

  let store: UniqueStore = { uniqueIds: [] };
  try {
    const raw = await fs.readFile(UNIQUE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.uniqueIds)) {
      store.uniqueIds = parsed.uniqueIds;
    }
  } catch {
    // First run: file doesn't exist yet
  }

  const seen = new Set(store.uniqueIds);
  if (!seen.has(visitorId)) {
    seen.add(visitorId);
    await fs.writeFile(
      UNIQUE_FILE,
      JSON.stringify({ uniqueIds: Array.from(seen) }, null, 2)
    );
  }

  return seen.size;
}

export async function getUniqueVisitorCount(): Promise<number> {
  try {
    const raw = await fs.readFile(UNIQUE_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed.uniqueIds) ? parsed.uniqueIds.length : 0;
  } catch {
    return 0;
  }
}