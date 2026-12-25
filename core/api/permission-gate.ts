import type { Permission } from "../../model/index.ts";
import { requirePermission } from "../../base/sdk/index.ts";

export class PermissionGate {
  constructor(private readonly granted: readonly Permission[]) {}

  assert(permission: Permission) {
    requirePermission(this.granted, permission);
  }

  run<T>(permission: Permission, action: () => T) {
    this.assert(permission);
    return action();
  }
}
