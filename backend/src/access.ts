// Pure policy shared by the workspace and server. Only trust the authenticated RPC result.
export type WorkspaceRole = "administrador" | "asesor";

export function workspaceAccess(value: unknown) {
  const role: WorkspaceRole | null =
    value === "administrador" || value === "asesor" ? value : null;
  const admin = role === "administrador";
  return { role, canManageSettings: admin, canEditCatalog: admin, canReadTeam: admin };
}
