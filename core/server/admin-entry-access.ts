export type AdminEntryDecision = "exchange-key" | "issue-entry" | "allow" | "deny";

export function isLocalDevelopmentRequest(header: unknown, ip: string): boolean {
  return header === "1" && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(ip);
}

export function resolveAdminEntryAccess(
  entryKeyConfigured: boolean,
  queryKeyMatches: boolean,
  hasEntryCookie: boolean,
  hasAdminSession: boolean,
): AdminEntryDecision {
  if (entryKeyConfigured && queryKeyMatches) return "exchange-key";
  if (hasEntryCookie || hasAdminSession) return "allow";
  return entryKeyConfigured ? "deny" : "issue-entry";
}
