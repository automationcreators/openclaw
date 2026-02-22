/**
 * API key rotation utility.
 *
 * Generates new keys and tracks rotation schedules.
 * Supports OpenRouter, PostgreSQL, and gateway tokens.
 */

import { randomBytes } from "node:crypto";

export type KeyRotationRecord = {
  keyName: string;
  lastRotatedAt: string;
  rotationIntervalDays: number;
  nextRotationAt: string;
};

export function generateSecureToken(bytes: number = 32): string {
  return randomBytes(bytes).toString("hex");
}

export function isKeyExpired(record: KeyRotationRecord): boolean {
  const nextRotation = new Date(record.nextRotationAt);
  return new Date() >= nextRotation;
}

export function createRotationRecord(
  keyName: string,
  intervalDays: number = 30,
): KeyRotationRecord {
  const now = new Date();
  const next = new Date(now);
  next.setDate(next.getDate() + intervalDays);

  return {
    keyName,
    lastRotatedAt: now.toISOString(),
    rotationIntervalDays: intervalDays,
    nextRotationAt: next.toISOString(),
  };
}

export function checkRotationSchedule(
  records: KeyRotationRecord[],
): { expiredKeys: string[]; upcomingKeys: string[] } {
  const now = new Date();
  const warningWindow = 7 * 24 * 60 * 60 * 1000; // 7 days

  const expiredKeys: string[] = [];
  const upcomingKeys: string[] = [];

  for (const record of records) {
    const nextRotation = new Date(record.nextRotationAt);
    if (now >= nextRotation) {
      expiredKeys.push(record.keyName);
    } else if (nextRotation.getTime() - now.getTime() < warningWindow) {
      upcomingKeys.push(record.keyName);
    }
  }

  return { expiredKeys, upcomingKeys };
}

// Default rotation schedule for bot army keys
export const DEFAULT_KEY_ROTATION_SCHEDULE: Array<{
  keyName: string;
  intervalDays: number;
}> = [
  { keyName: "OPENROUTER_API_KEY", intervalDays: 90 },
  { keyName: "DATABASE_URL", intervalDays: 90 },
  { keyName: "OPENCLAW_GATEWAY_TOKEN", intervalDays: 30 },
  { keyName: "TELEGRAM_BOT_TOKEN", intervalDays: 180 },
];
