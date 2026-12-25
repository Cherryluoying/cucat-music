import test from "node:test";
import assert from "node:assert/strict";
import { isLocalDevelopmentRequest, resolveAdminEntryAccess } from "../core/server/admin-entry-access.ts";

test("direct admin access is available when no entry key is configured", () => {
  assert.equal(resolveAdminEntryAccess(false, false, false, false), "issue-entry");
});

test("configured entry key rejects visits without a valid key or cookie", () => {
  assert.equal(resolveAdminEntryAccess(true, false, false, false), "deny");
});

test("a matching configured entry key exchanges into a cookie", () => {
  assert.equal(resolveAdminEntryAccess(true, true, false, false), "exchange-key");
});

test("an existing entry cookie or admin session remains valid", () => {
  assert.equal(resolveAdminEntryAccess(true, false, true, false), "allow");
  assert.equal(resolveAdminEntryAccess(true, false, false, true), "allow");
});

test("development bypass requires the Vite marker and a loopback connection", () => {
  assert.equal(isLocalDevelopmentRequest("1", "127.0.0.1"), true);
  assert.equal(isLocalDevelopmentRequest("1", "::ffff:127.0.0.1"), true);
  assert.equal(isLocalDevelopmentRequest("1", "203.0.113.20"), false);
  assert.equal(isLocalDevelopmentRequest(undefined, "127.0.0.1"), false);
});
