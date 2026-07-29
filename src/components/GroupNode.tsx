import { type NodeProps } from "@xyflow/react";

export function GroupNode({ data }: NodeProps) {
  return (
    <div className="group-node">
      <div className="group-node-label">
        {(data as { label: string }).label}
      </div>
    </div>
  );
}
