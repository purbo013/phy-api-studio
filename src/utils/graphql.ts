export const GRAPHQL_INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    mutationType { name }
    subscriptionType { name }
    types {
      kind
      name
      description
      fields(includeDeprecated: true) {
        name
        description
        args {
          name
          description
          type { ...TypeRef }
        }
        type { ...TypeRef }
      }
    }
  }
}
fragment TypeRef on __Type {
  kind
  name
  ofType {
    kind
    name
    ofType {
      kind
      name
      ofType {
        kind
        name
      }
    }
  }
}`;

export interface GraphqlFieldDoc {
  name: string;
  description: string;
  returnType: string;
  args: Array<{ name: string; type: string }>;
}

export interface GraphqlSchemaSummary {
  queries: GraphqlFieldDoc[];
  mutations: GraphqlFieldDoc[];
  typeNames: string[];
}

function formatTypeRef(ref: unknown): string {
  if (!ref || typeof ref !== "object") return "Unknown";
  const r = ref as Record<string, unknown>;
  if (r.kind === "NON_NULL") return `${formatTypeRef(r.ofType)}!`;
  if (r.kind === "LIST") return `[${formatTypeRef(r.ofType)}]`;
  return String(r.name ?? "Unknown");
}

export function parseGraphqlIntrospection(jsonBody: string): GraphqlSchemaSummary | null {
  try {
    const parsed = JSON.parse(jsonBody) as Record<string, unknown>;
    const data = parsed.data as Record<string, unknown> | undefined;
    const schema = data?.__schema as Record<string, unknown> | undefined;
    if (!schema || !Array.isArray(schema.types)) return null;

    const queryTypeName = (schema.queryType as Record<string, unknown> | undefined)?.name;
    const mutationTypeName = (schema.mutationType as Record<string, unknown> | undefined)?.name;

    const extractFields = (typeName: unknown): GraphqlFieldDoc[] => {
      if (typeof typeName !== "string") return [];
      const typeObj = (schema.types as Array<Record<string, unknown>>).find(
        (t) => t.name === typeName
      );
      if (!typeObj || !Array.isArray(typeObj.fields)) return [];
      return typeObj.fields.map((f: Record<string, unknown>) => ({
        name: String(f.name ?? ""),
        description: String(f.description ?? ""),
        returnType: formatTypeRef(f.type),
        args: Array.isArray(f.args)
          ? f.args.map((a: Record<string, unknown>) => ({
              name: String(a.name ?? ""),
              type: formatTypeRef(a.type),
            }))
          : [],
      }));
    };

    const typeNames = (schema.types as Array<Record<string, unknown>>)
      .map((t) => String(t.name ?? ""))
      .filter((n) => n && !n.startsWith("__"));

    return {
      queries: extractFields(queryTypeName),
      mutations: extractFields(mutationTypeName),
      typeNames,
    };
  } catch {
    return null;
  }
}
