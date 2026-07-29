import { useNetStore } from "../store";

export function Breadcrumb() {
  const focusedSubnet = useNetStore((s) => s.focusedSubnet);
  const setFocusedSubnet = useNetStore((s) => s.setFocusedSubnet);
  const netName = useNetStore((s) => s.netSchema?.name ?? "root");

  if (!focusedSubnet) return null;

  const parts = focusedSubnet.split(".");
  const segments: { label: string; path: string }[] = [
    { label: netName, path: "" },
  ];
  for (let i = 0; i < parts.length; i++) {
    segments.push({
      label: parts[i],
      path: parts.slice(0, i + 1).join("."),
    });
  }

  return (
    <nav className="breadcrumb">
      {segments.map((seg, i) => {
        const isLast = i === segments.length - 1;
        return (
          <span key={seg.path} className="breadcrumb-segment">
            {i > 0 && <span className="breadcrumb-sep">/</span>}
            {isLast ? (
              <span className="breadcrumb-current">{seg.label}</span>
            ) : (
              <button
                className="breadcrumb-link"
                onClick={() => setFocusedSubnet(seg.path)}
              >
                {seg.label}
              </button>
            )}
          </span>
        );
      })}
    </nav>
  );
}
