import type { Collection, Environment, SavedRequest, VariableItem, Workspace } from "@/types/api";

export interface WorkspaceBundle {
  format: "api-studio-workspace-bundle";
  version: "1.0";
  exportedAt: string;
  workspace: { name: string; description: string };
  collections: Collection[];
  requests: SavedRequest[];
  environments: Environment[];
  globalVariables: VariableItem[];
  envVariablesMap: Record<string, VariableItem[]>;
}

export function exportWorkspaceBundle(params: {
  workspace: Workspace;
  collections: Collection[];
  requests: SavedRequest[];
  environments: Environment[];
  globalVariables: VariableItem[];
  envVariablesMap: Record<string, VariableItem[]>;
}): string {
  const redactVars = (list: VariableItem[]) =>
    list.map((v) => (v.isSecret ? { ...v, currentValue: "", initialValue: "" } : v));

  const safeEnvMap: Record<string, VariableItem[]> = {};
  for (const [envId, vars] of Object.entries(params.envVariablesMap)) {
    safeEnvMap[envId] = redactVars(vars);
  }

  const bundle: WorkspaceBundle = {
    format: "api-studio-workspace-bundle",
    version: "1.0",
    exportedAt: new Date().toISOString(),
    workspace: {
      name: params.workspace.name,
      description: params.workspace.description,
    },
    collections: params.collections,
    requests: params.requests,
    environments: params.environments,
    globalVariables: redactVars(params.globalVariables),
    envVariablesMap: safeEnvMap,
  };

  return JSON.stringify(bundle, null, 2);
}

export function parseWorkspaceBundle(
  jsonText: string
): { ok: true; bundle: WorkspaceBundle } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(jsonText) as Partial<WorkspaceBundle>;
    if (
      parsed.format !== "api-studio-workspace-bundle" ||
      !parsed.workspace?.name ||
      !Array.isArray(parsed.collections) ||
      !Array.isArray(parsed.requests)
    ) {
      return { ok: false, error: "Invalid API Studio Workspace Bundle format." };
    }
    return { ok: true, bundle: parsed as WorkspaceBundle };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid JSON" };
  }
}
