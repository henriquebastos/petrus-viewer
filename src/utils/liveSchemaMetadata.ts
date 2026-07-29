import type { NetSchema } from "../types";

export const LIVE_TEMPLATE_METADATA_KEY = "petrusLiveTemplate";

export function getLiveTemplateName(schema: NetSchema): string | undefined {
  const value = schema.metadata?.[LIVE_TEMPLATE_METADATA_KEY];
  return typeof value === "string" ? value : undefined;
}

export function isRefBoundary(schema: NetSchema): boolean {
  return Boolean(schema.ref || getLiveTemplateName(schema));
}

export function stripLiveTemplateMetadata(metadata: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!metadata || !(LIVE_TEMPLATE_METADATA_KEY in metadata)) {
    return metadata;
  }

  const clean = Object.create(null) as Record<string, unknown>;
  for (const [key, value] of Object.entries(metadata)) {
    if (key !== LIVE_TEMPLATE_METADATA_KEY) clean[key] = value;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}
