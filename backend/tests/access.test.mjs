import test from "node:test";
import assert from "node:assert/strict";
import { workspaceAccess } from "../src/access.ts";

test("only an exact authenticated administrator role grants team access", () => {
  for (const input of [undefined, null, false, "asesor", "admin", {role: "administrador"}]) {
    const access = workspaceAccess(input);
    assert.equal(access.canManageSettings || access.canEditCatalog || access.canReadTeam, false);
  }
  const admin = workspaceAccess("administrador");
  assert.ok(admin.canManageSettings && admin.canEditCatalog && admin.canReadTeam);
});
