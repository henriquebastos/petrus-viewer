import { Handle, Position } from "@xyflow/react";

const HANDLE_DEFS: { id: string; position: Position; style?: React.CSSProperties }[] = [
  { id: "top",          position: Position.Top },
  { id: "top-left",     position: Position.Top,    style: { left: "15%" } },
  { id: "top-right",    position: Position.Top,    style: { left: "85%" } },
  { id: "right",        position: Position.Right },
  { id: "right-top",    position: Position.Right,  style: { top: "15%" } },
  { id: "right-bottom", position: Position.Right,  style: { top: "85%" } },
  { id: "bottom",       position: Position.Bottom },
  { id: "bottom-left",  position: Position.Bottom, style: { left: "15%" } },
  { id: "bottom-right", position: Position.Bottom, style: { left: "85%" } },
  { id: "left",         position: Position.Left },
  { id: "left-top",     position: Position.Left,   style: { top: "15%" } },
  { id: "left-bottom",  position: Position.Left,   style: { top: "85%" } },
];

export function NodeHandles() {
  return (
    <>
      {HANDLE_DEFS.map((h) => (
        <Handle key={`s-${h.id}`} type="source" id={h.id} position={h.position} style={h.style} isConnectableEnd />
      ))}
      {HANDLE_DEFS.map((h) => (
        <Handle key={`t-${h.id}`} type="target" id={h.id} position={h.position} style={h.style} isConnectableStart />
      ))}
    </>
  );
}
