import { useCallback, useEffect, useRef, useState } from "react";
import { getUserName, setUserName } from "../collaboration";

interface Peer {
  name: string;
  color: string;
}

export function CollabPopover({
  peerCount,
  peers,
  onClose,
}: {
  peerCount: number;
  peers: Peer[];
  onClose: () => void;
}) {
  const [name, setName] = useState(getUserName);
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.select();
  }, []);

  useEffect(() => {
    function onPointerDown(e: PointerEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [onClose]);

  const commitName = useCallback(() => {
    const trimmed = name.trim();
    if (trimmed) setUserName(trimmed);
    else setName(getUserName());
  }, [name]);

  return (
    <div className="collab-popover" ref={ref}>
      <label className="collab-popover-label">
        Your name
        <input
          ref={inputRef}
          className="collab-popover-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitName();
            if (e.key === "Escape") onClose();
          }}
        />
      </label>
      <div className="collab-popover-peers">
        <span className="collab-popover-heading">
          {peerCount} peer{peerCount !== 1 ? "s" : ""} connected
        </span>
        {peers.map((p, i) => (
          <div key={i} className="collab-popover-peer">
            <span className="collab-popover-dot" style={{ background: p.color }} />
            {p.name}
          </div>
        ))}
      </div>
    </div>
  );
}
