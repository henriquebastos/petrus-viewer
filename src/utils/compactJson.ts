/** Object whose values are all primitives (e.g. {} or {"kind":"inhibitor"}). */
function isShallowObject(val: unknown): boolean {
  if (val === null || typeof val !== "object" || Array.isArray(val)) return false;
  return Object.values(val as Record<string, unknown>).every(
    (v) => v === null || typeof v !== "object",
  );
}

/** Returns true if the value can be safely rendered on a single line. */
function isFlat(val: unknown): boolean {
  if (Array.isArray(val))
    return val.every((v) => typeof v !== "object" || v === null);
  if (val !== null && typeof val === "object")
    return Object.values(val as Record<string, unknown>).every(
      (v) => typeof v !== "object" || v === null,
    );
  return true;
}

/** Serialize a flat value inline with spaces after `:` and `,`, stripping null object keys. */
function inlineJson(val: unknown): string {
  if (val === null || typeof val !== "object") return JSON.stringify(val);
  if (Array.isArray(val)) {
    return "[" + val.map((v) => JSON.stringify(v)).join(", ") + "]";
  }
  const entries = Object.entries(val as Record<string, unknown>).filter(
    ([, v]) => v !== null && v !== undefined,
  );
  if (entries.length === 0) return "{}";
  return (
    "{" +
    entries.map(([k, v]) => JSON.stringify(k) + ": " + JSON.stringify(v)).join(", ") +
    "}"
  );
}

/** Compact-but-readable JSON: one key per line, flat values stay inline if within maxInline chars. */
export function compactJson(value: unknown, indent = 0, keyOrder?: string[], maxInline = 120): string {
  const pad = "  ".repeat(indent);
  const inner = "  ".repeat(indent + 1);

  if (value === null || typeof value !== "object") return JSON.stringify(value);

  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const inlined = inlineJson(value);
    if (isFlat(value) && inlined.length <= maxInline) return inlined;
    const items = value.map((v) => {
      if (typeof v !== "object" || v === null) return inner + JSON.stringify(v);
      if (isShallowObject(v)) {
        const inlinedItem = inlineJson(v);
        if (inlinedItem.length <= maxInline) return inner + inlinedItem;
        return inner + compactJson(v, indent + 1, undefined, maxInline);
      }
      return inner + compactJson(v, indent + 1, undefined, maxInline);
    });
    return "[\n" + items.join(",\n") + "\n" + pad + "]";
  }

  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => {
      if (keyOrder) {
        const ai = keyOrder.indexOf(a);
        const bi = keyOrder.indexOf(b);
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
      }
      return a < b ? -1 : a > b ? 1 : 0;
    });
  if (entries.length === 0) return "{}";

  const lines = entries.map(([k, v]) => {
    if (isFlat(v)) {
      const inlinedVal = inlineJson(v);
      if (inlinedVal.length <= maxInline) return inner + JSON.stringify(k) + ": " + inlinedVal;
    }
    return inner + JSON.stringify(k) + ": " + compactJson(v, indent + 1, undefined, maxInline);
  });
  return "{\n" + lines.join(",\n") + "\n" + pad + "}";
}
