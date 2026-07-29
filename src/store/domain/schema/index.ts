import type { ArcDef, ArcKind, NetSchema, NodeId } from "../../../types";
import { autoLayout as computeAutoLayout } from "../../../utils/autoLayout";
import {
  findArcNet,
  findLCA,
  getSubnetAt,
  parseNodeId,
  pruneEmptySubnets,
  removeArcsReferencing,
  removeArcsWithPrefix,
  renamePrefixInAllArcs,
  renameInAllArcs,
  updateArcOptions,
  updateSubnetAt,
  walkSchema,
} from "../../../utils/netpath";
import { defaultViewState, initialState, omitKey, withHistory } from "../../shared";
import type { NetStore, StoreGet, StoreSet } from "../../shared";
import { clearLiveTimers } from "../runtime";

type SchemaDomain = Pick<
  NetStore,
  | "loadNet"
  | "loadFile"
  | "restoreSession"
  | "newNet"
  | "addPlace"
  | "addTransition"
  | "renameNode"
  | "addArc"
  | "deleteArc"
  | "updateArc"
  | "updateArcWaypoints"
  | "deleteNode"
  | "updateLayout"
  | "updateLayouts"
  | "commitLayout"
  | "reconnectArc"
  | "setTransitionGuard"
  | "setTransitionHandler"
  | "setTransitionTimer"
  | "setPlaceInterface"
  | "autoLayout"
  | "schemaUndo"
  | "schemaRedo"
  | "compressFile"
  | "addRefSubnet"
  | "deleteRefSubnet"
  | "renameRefSubnet"
  | "addAnnotation"
  | "updateAnnotation"
  | "resizeAnnotation"
  | "deleteAnnotation"
>;


export function createSchemaDomain(set: StoreSet, _get: StoreGet): SchemaDomain {
  void _get;
  return {
    loadNet: (schema) => {
      set((prev) => ({
        netSchema: schema,
        viewState: prev.viewState,
        state: initialState(schema),
        schemaHistory: [structuredClone(schema)],
        viewStateHistory: [structuredClone(prev.viewState)],
        schemaHistoryCursor: 0,
        focusedSubnet: "",
        refViewStates: {},
        fileLoadGen: prev.fileLoadGen + 1,
      }));
    },

    loadFile: (file, handle, refViewStates) => {
      clearLiveTimers();
      const viewState = file.viewState ?? defaultViewState();

      set((prev) => ({
        netSchema: file.netSchema,
        viewState,
        state: initialState(file.netSchema),
        mode: "edit",
        isTerminal: false,
        terminalPlace: null,
        schemaHistory: [structuredClone(file.netSchema)],
        viewStateHistory: [structuredClone(viewState)],
        schemaHistoryCursor: 0,
        fileHandle: handle,
        focusedSubnet: "",
        refViewStates: refViewStates ?? {},
        fileLoadGen: prev.fileLoadGen + 1,
      }));
    },

    restoreSession: (session) => {
      if (!session) return;
      set(() => ({
        schemaHistory: session.schemaHistory,
        schemaHistoryCursor: session.schemaHistoryCursor,
        viewStateHistory: session.viewStateHistory,
        state: session.state,
      }));
    },

    newNet: (name) => {
      clearLiveTimers();
      const schema: NetSchema = {
        name,
        version: "1.0",
        places: {},
        transitions: {},
        arcs: [],
        subnets: {},
      };
      const viewState = defaultViewState();
      set((prev) => ({
        netSchema: schema,
        viewState,
        state: initialState(schema),
        schemaHistory: [structuredClone(schema)],
        viewStateHistory: [structuredClone(viewState)],
        schemaHistoryCursor: 0,
        fileHandle: null,
        focusedSubnet: "",
        refViewStates: {},
        fileLoadGen: prev.fileLoadGen + 1,
      }));
    },

    addPlace: (id, position) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const walked = walkSchema(prev.netSchema);
        if (id in walked.places || id in walked.transitions) return prev;

        const { subnetPath, localName } = parseNodeId(id, prev.netSchema, { autoCreate: true });
        const netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => ({
          ...sub,
          places: { ...sub.places, [localName]: {} },
        }));
        const viewState = {
          ...prev.viewState,
          layout: { ...prev.viewState.layout, [id]: position },
        };
        return withHistory(prev, { netSchema, viewState });
      }),

    addTransition: (id, position) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const walked = walkSchema(prev.netSchema);
        if (id in walked.places || id in walked.transitions) return prev;

        const { subnetPath, localName } = parseNodeId(id, prev.netSchema, { autoCreate: true });
        const netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => ({
          ...sub,
          transitions: { ...sub.transitions, [localName]: {} },
        }));
        const viewState = {
          ...prev.viewState,
          layout: { ...prev.viewState.layout, [id]: position },
        };
        return withHistory(prev, { netSchema, viewState });
      }),

    renameNode: (oldId, newId) =>
      set((prev) => {
        if (!prev.netSchema || oldId === newId) return prev;
        const walked = walkSchema(prev.netSchema);
        if (newId in walked.places || newId in walked.transitions) return prev;

        const oldParsed = parseNodeId(oldId, prev.netSchema);
        const newParsed = parseNodeId(newId, prev.netSchema, { autoCreate: true });
        const oldSubnet = getSubnetAt(prev.netSchema, oldParsed.subnetPath);
        const isPlace = oldParsed.localName in oldSubnet.places;
        const isTransition = oldParsed.localName in oldSubnet.transitions;
        if (!isPlace && !isTransition) return prev;

        let nodeDef = isPlace
          ? oldSubnet.places[oldParsed.localName]
          : oldSubnet.transitions[oldParsed.localName];

        if (isTransition) {
          const tDef = nodeDef as typeof oldSubnet.transitions[NodeId];
          // If the transition has a handler and the transition name matches the handler name,
          // update the handler name as well.
          if (tDef.handler === oldId) {
            nodeDef = { ...tDef, handler: newId };
          }
        }

        let netSchema = prev.netSchema;

        if (oldParsed.subnetPath === newParsed.subnetPath) {
          netSchema = updateSubnetAt(netSchema, oldParsed.subnetPath, (sub) => {
            const result = { ...sub };
            if (isPlace) {
              result.places = { ...omitKey(result.places, oldParsed.localName), [newParsed.localName]: nodeDef };
            } else {
              result.transitions = { ...omitKey(result.transitions, oldParsed.localName), [newParsed.localName]: nodeDef };
            }
            return result;
          });
          netSchema = renameInAllArcs(netSchema, oldId, newId, "");
        } else {
          const affectedArcs = walked.arcs
            .filter((a) => a.source === oldId || a.target === oldId)
            .map((a): ArcDef => ({
              ...a,
              source: a.source === oldId ? newId : a.source,
              target: a.target === oldId ? newId : a.target,
            }));

          netSchema = removeArcsReferencing(netSchema, oldId, "");
          netSchema = updateSubnetAt(netSchema, oldParsed.subnetPath, (sub) => {
            const result = { ...sub };
            if (isPlace) {
              result.places = omitKey(result.places, oldParsed.localName);
            } else {
              result.transitions = omitKey(result.transitions, oldParsed.localName);
            }
            return result;
          });
          netSchema = updateSubnetAt(netSchema, newParsed.subnetPath, (sub) => {
            if (isPlace) {
              return { ...sub, places: { ...sub.places, [newParsed.localName]: nodeDef } };
            }
            return { ...sub, transitions: { ...sub.transitions, [newParsed.localName]: nodeDef } };
          });

          for (const arc of affectedArcs) {
            const srcParsed = parseNodeId(arc.source, netSchema);
            const tgtParsed = parseNodeId(arc.target, netSchema);
            const lca = findLCA(srcParsed.subnetPath, tgtParsed.subnetPath);
            const dot = lca ? lca + "." : "";
            const relSource = (arc.source.startsWith(dot) ? arc.source.slice(dot.length) : arc.source) as NodeId;
            const relTarget = (arc.target.startsWith(dot) ? arc.target.slice(dot.length) : arc.target) as NodeId;
            netSchema = updateSubnetAt(netSchema, lca, (sub) => ({
              ...sub,
              arcs: [...sub.arcs, { ...arc, source: relSource, target: relTarget }],
            }));
          }

          netSchema = pruneEmptySubnets(netSchema);
        }

        const pos = prev.viewState.layout[oldId];
        // Rename arc waypoint keys that reference this node
        const oldWps = prev.viewState.arcWaypoints ?? {};
        const newWps: Record<string, [number, number][]> = {};
        for (const [key, wps] of Object.entries(oldWps)) {
          const [s, t] = key.split("->");
          const newS = s === (oldId as string) ? (newId as string) : s;
          const newT = t === (oldId as string) ? (newId as string) : t;
          newWps[`${newS}->${newT}`] = wps;
        }
        const viewState = {
          ...prev.viewState,
          layout: { ...omitKey(prev.viewState.layout, oldId), ...(pos !== undefined ? { [newId]: pos } : {}) },
          arcWaypoints: newWps,
        };

        let state = prev.state;
        if (state) {
          const entry = state.states[state.current];
          if (entry && oldId in entry.marking) {
            const tokens = entry.marking[oldId];
            const newMarking = { ...omitKey(entry.marking, oldId), [newId]: tokens };
            const states = [...state.states];
            states[state.current] = { ...entry, marking: newMarking };
            state = { ...state, states };
          }
        }

        return withHistory(prev, { netSchema, viewState, state });
      }),

    addArc: (source, target) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const walked = walkSchema(prev.netSchema);
        const exists = walked.arcs.some((a) => a.source === source && a.target === target);
        if (exists) return prev;

        const srcParsed = parseNodeId(source, prev.netSchema);
        const tgtParsed = parseNodeId(target, prev.netSchema);
        const lca = findLCA(srcParsed.subnetPath, tgtParsed.subnetPath);
        const dot = lca ? lca + "." : "";
        const relSource = (source.startsWith(dot) ? source.slice(dot.length) : source) as NodeId;
        const relTarget = (target.startsWith(dot) ? target.slice(dot.length) : target) as NodeId;

        const netSchema = updateSubnetAt(prev.netSchema, lca, (sub) => ({
          ...sub,
          arcs: [...sub.arcs, { source: relSource, target: relTarget }],
        }));

        return withHistory(prev, { netSchema });
      }),

    deleteArc: (source, target) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const netPath = findArcNet(prev.netSchema, source, target, "");
        if (netPath === null) return prev;

        const dot = netPath ? netPath + "." : "";
        const relSource = (source.startsWith(dot) ? source.slice(dot.length) : source) as NodeId;
        const relTarget = (target.startsWith(dot) ? target.slice(dot.length) : target) as NodeId;

        const netSchema = updateSubnetAt(prev.netSchema, netPath, (sub) => ({
          ...sub,
          arcs: sub.arcs.filter((a) => !(a.source === relSource && a.target === relTarget)),
        }));

        // Clean up waypoints for this arc
        const wpKey = `${source}->${target}`;
        const oldWps = prev.viewState.arcWaypoints ?? {};
        let viewState = prev.viewState;
        if (wpKey in oldWps) {
          const rest = { ...oldWps };
          delete rest[wpKey];
          viewState = { ...prev.viewState, arcWaypoints: rest };
        }

        return withHistory(prev, { netSchema, viewState, selectedEdge: null });
      }),

    updateArc: (source, target, opts) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        if (opts.kind && opts.kind !== "normal") {
          const walked = walkSchema(prev.netSchema);
          if (!(source in walked.places)) return prev;
        }

        const netSchema = updateArcOptions(
          prev.netSchema,
          source,
          target,
          (existing) => {
            const merged = { ...existing, ...opts };
            if (merged.kind === "normal") delete merged.kind;
            if (merged.weight === 1) delete merged.weight;
            return merged as ArcDef;
          },
          "",
        );

        const kind = opts.kind ?? prev.selectedEdge?.kind ?? "normal";
        const weight = opts.weight ?? prev.selectedEdge?.weight ?? 1;

        return withHistory(prev, {
          netSchema,
          selectedEdge: prev.selectedEdge
            ? { ...prev.selectedEdge, source, target, kind, weight }
            : null,
        });
      }),

    updateArcWaypoints: (source, target, waypoints) =>
      set((prev) => {
        const key = `${source}->${target}`;
        const oldWps = prev.viewState.arcWaypoints ?? {};
        let arcWaypoints: Record<string, [number, number][]>;
        if (waypoints.length > 0) {
          arcWaypoints = { ...oldWps, [key]: waypoints };
        } else {
          const rest = { ...oldWps };
          delete rest[key];
          arcWaypoints = rest;
        }
        const viewState = { ...prev.viewState, arcWaypoints };
        return withHistory(prev, { viewState });
      }),

    deleteNode: (id) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const { subnetPath, localName } = parseNodeId(id, prev.netSchema);

        let netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => {
          const result = { ...sub };
          if (localName in result.places) {
            result.places = omitKey(result.places, localName);
          } else if (localName in result.transitions) {
            result.transitions = omitKey(result.transitions, localName);
          }
          return result;
        });

        netSchema = removeArcsReferencing(netSchema, id, "");
        netSchema = pruneEmptySubnets(netSchema);

        // Clean up waypoints for arcs involving this node
        const oldWps = prev.viewState.arcWaypoints ?? {};
        const newWps: Record<string, [number, number][]> = {};
        for (const [key, wps] of Object.entries(oldWps)) {
          const [s, t] = key.split("->");
          if (s !== id && t !== id) newWps[key] = wps;
        }

        const viewState = { ...prev.viewState, layout: omitKey(prev.viewState.layout, id), arcWaypoints: newWps };

        return withHistory(prev, { netSchema, viewState });
      }),

    updateLayout: (id, position) =>
      set((prev) => {
        const scope = prev.focusedSubnet;
        if (scope && scope in prev.refViewStates) {
          const prefix = scope + ".";
          const relId = id.startsWith(prefix) ? id.slice(prefix.length) : id;
          const rvs = prev.refViewStates[scope];
          return {
            refViewStates: {
              ...prev.refViewStates,
              [scope]: { ...rvs, layout: { ...rvs.layout, [relId]: position } },
            },
          };
        }
        return {
          viewState: {
            ...prev.viewState,
            layout: { ...prev.viewState.layout, [id]: position },
          },
        };
      }),

    updateLayouts: (positions) =>
      set((prev) => {
        const entries = Object.entries(positions) as [NodeId, [number, number]][];
        if (entries.length === 0) return prev;

        const scope = prev.focusedSubnet;
        if (scope && scope in prev.refViewStates) {
          const prefix = scope + ".";
          const rvs = prev.refViewStates[scope];
          const layout = { ...rvs.layout };
          for (const [id, position] of entries) {
            const relId = id.startsWith(prefix) ? id.slice(prefix.length) : id;
            layout[relId as NodeId] = position;
          }
          return {
            refViewStates: {
              ...prev.refViewStates,
              [scope]: { ...rvs, layout },
            },
          };
        }

        return {
          viewState: {
            ...prev.viewState,
            layout: { ...prev.viewState.layout, ...positions },
          },
        };
      }),

    commitLayout: () =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        if (prev.collabConnected) return prev;
        const schemaSnapshots = prev.schemaHistory.slice(0, prev.schemaHistoryCursor + 1);
        schemaSnapshots.push(structuredClone(prev.netSchema));
        const viewSnapshots = prev.viewStateHistory.slice(0, prev.schemaHistoryCursor + 1);
        viewSnapshots.push(structuredClone(prev.viewState));
        return {
          schemaHistory: schemaSnapshots,
          viewStateHistory: viewSnapshots,
          schemaHistoryCursor: schemaSnapshots.length - 1,
        };
      }),

    reconnectArc: (oldSource, oldTarget, newSource, newTarget) =>
      set((prev) => {
        if (!prev.netSchema) return prev;

        const oldNetPath = findArcNet(prev.netSchema, oldSource, oldTarget, "");
        if (oldNetPath === null) return prev;

        const oldDot = oldNetPath ? oldNetPath + "." : "";
        const oldRelSource = (oldSource.startsWith(oldDot) ? oldSource.slice(oldDot.length) : oldSource) as NodeId;
        const oldRelTarget = (oldTarget.startsWith(oldDot) ? oldTarget.slice(oldDot.length) : oldTarget) as NodeId;

        const oldSubnet = getSubnetAt(prev.netSchema, oldNetPath);
        const oldArc = oldSubnet.arcs.find((a) => a.source === oldRelSource && a.target === oldRelTarget);
        if (!oldArc) return prev;

        let netSchema = updateSubnetAt(prev.netSchema, oldNetPath, (sub) => ({
          ...sub,
          arcs: sub.arcs.filter((a) => !(a.source === oldRelSource && a.target === oldRelTarget)),
        }));

        const srcParsed = parseNodeId(newSource, netSchema);
        const tgtParsed = parseNodeId(newTarget, netSchema);
        const lca = findLCA(srcParsed.subnetPath, tgtParsed.subnetPath);
        const newDot = lca ? lca + "." : "";
        const newRelSource = (newSource.startsWith(newDot) ? newSource.slice(newDot.length) : newSource) as NodeId;
        const newRelTarget = (newTarget.startsWith(newDot) ? newTarget.slice(newDot.length) : newTarget) as NodeId;

        netSchema = updateSubnetAt(netSchema, lca, (sub) => ({
          ...sub,
          arcs: [...sub.arcs, { ...oldArc, source: newRelSource, target: newRelTarget }],
        }));

        const kind = (oldArc.kind ?? "normal") as ArcKind;
        const weight = oldArc.weight ?? 1;

        // Move waypoints from old key to new key
        const oldWpKey = `${oldSource}->${oldTarget}`;
        const newWpKey = `${newSource}->${newTarget}`;
        const oldWps = prev.viewState.arcWaypoints ?? {};
        let viewState = prev.viewState;
        if (oldWpKey in oldWps) {
          const { [oldWpKey]: movedWps, ...rest } = oldWps;
          viewState = { ...prev.viewState, arcWaypoints: { ...rest, [newWpKey]: movedWps } };
        }

        return withHistory(prev, {
          netSchema,
          viewState,
          selectedEdge: prev.selectedEdge
            ? { ...prev.selectedEdge, source: newSource, target: newTarget, kind, weight }
            : null,
        });
      }),

    setTransitionGuard: (id, guard) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const { subnetPath, localName } = parseNodeId(id, prev.netSchema);
        const subnet = getSubnetAt(prev.netSchema, subnetPath);
        if (!(localName in subnet.transitions)) return prev;

        const def = { ...subnet.transitions[localName] };
        if (guard) {
          def.guard = guard;
        } else {
          delete def.guard;
        }

        const netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => ({
          ...sub,
          transitions: { ...sub.transitions, [localName]: def },
        }));

        return withHistory(prev, { netSchema });
      }),

    setTransitionHandler: (id, handler) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const { subnetPath, localName } = parseNodeId(id, prev.netSchema);
        const subnet = getSubnetAt(prev.netSchema, subnetPath);
        if (!(localName in subnet.transitions)) return prev;

        const def = { ...subnet.transitions[localName] };
        if (handler) {
          def.handler = handler;
        } else {
          delete def.handler;
        }

        const netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => ({
          ...sub,
          transitions: { ...sub.transitions, [localName]: def },
        }));

        return withHistory(prev, { netSchema });
      }),

    setTransitionTimer: (id, timer) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const { subnetPath, localName } = parseNodeId(id, prev.netSchema);
        const subnet = getSubnetAt(prev.netSchema, subnetPath);
        if (!(localName in subnet.transitions)) return prev;

        const def = { ...subnet.transitions[localName] };
        if (timer) {
          def.metadata = { ...def.metadata, timer: true };
        } else {
          const rest = Object.fromEntries(
            Object.entries(def.metadata ?? {}).filter(([k]) => k !== "timer")
          ) as Record<string, unknown>;
          if (Object.keys(rest).length > 0) {
            def.metadata = rest;
          } else {
            delete def.metadata;
          }
        }

        const netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => ({
          ...sub,
          transitions: { ...sub.transitions, [localName]: def },
        }));

        return withHistory(prev, { netSchema });
      }),

    setPlaceInterface: (placeId, iface) =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const { subnetPath, localName } = parseNodeId(placeId, prev.netSchema);
        const subnet = getSubnetAt(prev.netSchema, subnetPath);
        if (!(localName in subnet.places)) return prev;

        const def = { ...subnet.places[localName] };
        if (iface) {
          def.interface = iface;
        } else {
          delete def.interface;
        }

        const netSchema = updateSubnetAt(prev.netSchema, subnetPath, (sub) => ({
          ...sub,
          places: { ...sub.places, [localName]: def },
        }));

        return withHistory(prev, { netSchema });
      }),

    autoLayout: () =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const scope = prev.focusedSubnet;
        if (scope && scope in prev.refViewStates) {
          const subnet = getSubnetAt(prev.netSchema, scope);
          const layout = computeAutoLayout(subnet);
          const rvs = prev.refViewStates[scope];
          return {
            refViewStates: {
              ...prev.refViewStates,
              [scope]: { ...rvs, layout },
            },
          };
        }
        const layout = computeAutoLayout(prev.netSchema);
        const viewState = { ...prev.viewState, layout };
        return withHistory(prev, { viewState });
      }),

    schemaUndo: () =>
      set((prev) => {
        if (prev.collabConnected) return prev;
        if (prev.schemaHistoryCursor <= 0) return prev;
        const newCursor = prev.schemaHistoryCursor - 1;
        const netSchema = structuredClone(prev.schemaHistory[newCursor]);
        const viewState = structuredClone(prev.viewStateHistory[newCursor]);
        return {
          netSchema,
          viewState,
          schemaHistoryCursor: newCursor,
          state: initialState(netSchema),
        };
      }),

    schemaRedo: () =>
      set((prev) => {
        if (prev.collabConnected) return prev;
        if (prev.schemaHistoryCursor >= prev.schemaHistory.length - 1) return prev;
        const newCursor = prev.schemaHistoryCursor + 1;
        const netSchema = structuredClone(prev.schemaHistory[newCursor]);
        const viewState = structuredClone(prev.viewStateHistory[newCursor]);
        return {
          netSchema,
          viewState,
          schemaHistoryCursor: newCursor,
          state: initialState(netSchema),
        };
      }),

    compressFile: () =>
      set((prev) => {
        if (!prev.netSchema) return prev;
        const netSchema = structuredClone(prev.netSchema);
        const viewState = structuredClone(prev.viewState);
        return {
          netSchema,
          viewState,
          state: initialState(netSchema),
          schemaHistory: [structuredClone(netSchema)],
          viewStateHistory: [structuredClone(viewState)],
          schemaHistoryCursor: 0,
        };
      }),

    addRefSubnet: (subnetKey, resolvedSchema, position, refViewState, nestedRefViewStates) =>
      set((prev) => {
        if (!prev.netSchema) return prev;

        const netSchema = {
          ...prev.netSchema,
          subnets: { ...prev.netSchema.subnets, [subnetKey]: resolvedSchema },
        };
        const viewState = {
          ...prev.viewState,
          layout: { ...prev.viewState.layout, [subnetKey]: position },
        };

        const mergedRefViewStates = { ...prev.refViewStates };
        if (refViewState) mergedRefViewStates[subnetKey] = refViewState;
        for (const [k, v] of Object.entries(nestedRefViewStates ?? {})) {
          mergedRefViewStates[`${subnetKey}.${k}`] = v;
        }

        return {
          ...withHistory(prev, { netSchema, viewState }),
          refViewStates: mergedRefViewStates,
        };
      }),

    deleteRefSubnet: (subnetKey) =>
      set((prev) => {
        if (!prev.netSchema || !(subnetKey in prev.netSchema.subnets)) return prev;

        // Remove subnet key and all arcs touching its interface places
        const restSubnets = { ...prev.netSchema.subnets };
        delete restSubnets[subnetKey];
        let netSchema = { ...prev.netSchema, subnets: restSubnets };
        netSchema = removeArcsWithPrefix(netSchema, subnetKey, "");

        // Remove layout entries for the ref box and its internals
        const newLayout: Record<string, [number, number]> = {};
        const prefix = subnetKey + ".";
        for (const [k, v] of Object.entries(prev.viewState.layout)) {
          if (k !== subnetKey && !k.startsWith(prefix)) newLayout[k] = v;
        }

        // Remove arc waypoints for arcs involving this ref subnet
        const newWps: Record<string, [number, number][]> = {};
        for (const [key, wps] of Object.entries(prev.viewState.arcWaypoints ?? {})) {
          const [s, t] = key.split("->");
          if (s !== subnetKey && !s.startsWith(prefix) && t !== subnetKey && !t.startsWith(prefix)) {
            newWps[key] = wps;
          }
        }

        const viewState = { ...prev.viewState, layout: newLayout, arcWaypoints: newWps };

        // Remove refViewStates for this ref and any nested refs
        const newRefViewStates = { ...prev.refViewStates };
        for (const k of Object.keys(newRefViewStates)) {
          if (k === subnetKey || k.startsWith(prefix)) delete newRefViewStates[k];
        }

        return {
          ...withHistory(prev, { netSchema, viewState }),
          refViewStates: newRefViewStates,
        };
      }),

    renameRefSubnet: (oldKey, newKey) =>
      set((prev) => {
        if (!prev.netSchema || oldKey === newKey) return prev;

        // Find where the ref subnet is stored in the hierarchy.
        // Try from deepest split (most of path = parent) to shallowest (whole path = local key at root).
        const oldParts = oldKey.split(".");
        let oldParentPath = "";
        let oldLocalKey = oldKey;
        let subnetDef: NetSchema | null = null;

        for (let split = oldParts.length - 1; split >= 0; split--) {
          const candidateParent = oldParts.slice(0, split).join(".");
          const candidateLocal = oldParts.slice(split).join(".");
          try {
            const parentSchema = candidateParent
              ? getSubnetAt(prev.netSchema, candidateParent)
              : prev.netSchema;
            if (parentSchema.subnets?.[candidateLocal]) {
              oldParentPath = candidateParent;
              oldLocalKey = candidateLocal;
              subnetDef = parentSchema.subnets[candidateLocal];
              break;
            }
          } catch {
            continue; // parent path doesn't exist in the hierarchy
          }
        }

        if (!subnetDef) return prev;

        // Parse new key: last segment is local name, rest is parent path.
        // updateSubnetAt will auto-create intermediate subnets.
        const newParts = newKey.split(".");
        const newLocalKey = newParts[newParts.length - 1];
        const newParentPath = newParts.slice(0, -1).join(".");

        // Check the target doesn't already exist
        try {
          const targetParent = newParentPath
            ? getSubnetAt(prev.netSchema, newParentPath)
            : prev.netSchema;
          if (targetParent.subnets?.[newLocalKey]) return prev;
        } catch {
          // Parent doesn't exist yet — will be auto-created
        }

        // Remove from old location
        let netSchema = updateSubnetAt(prev.netSchema, oldParentPath, (sub) => {
          const rest = { ...sub.subnets };
          delete rest[oldLocalKey];
          return { ...sub, subnets: rest };
        });

        // Place at new location (auto-creates intermediate subnets)
        netSchema = updateSubnetAt(netSchema, newParentPath, (sub) => ({
          ...sub,
          subnets: {
            ...(sub.subnets ?? {}),
            [newLocalKey]: { ...subnetDef!, name: newLocalKey },
          },
        }));

        // Prune empty subnets left behind after removal
        netSchema = pruneEmptySubnets(netSchema);

        // Rewrite all arc source/target IDs that start with "oldKey."
        netSchema = renamePrefixInAllArcs(netSchema, oldKey, newKey, "");

        // Rename layout entries
        const newLayout: Record<string, [number, number]> = {};
        const oldPrefix = oldKey + ".";
        const newPrefix = newKey + ".";
        for (const [k, v] of Object.entries(prev.viewState.layout)) {
          if (k === oldKey) newLayout[newKey] = v;
          else if (k.startsWith(oldPrefix)) newLayout[newPrefix + k.slice(oldPrefix.length)] = v;
          else newLayout[k] = v;
        }

        // Rename arc waypoint keys
        const newWps: Record<string, [number, number][]> = {};
        for (const [key, wps] of Object.entries(prev.viewState.arcWaypoints ?? {})) {
          const [s, t] = key.split("->");
          const newS = s === oldKey ? newKey : s.startsWith(oldPrefix) ? newPrefix + s.slice(oldPrefix.length) : s;
          const newT = t === oldKey ? newKey : t.startsWith(oldPrefix) ? newPrefix + t.slice(oldPrefix.length) : t;
          newWps[`${newS}->${newT}`] = wps;
        }

        const viewState = { ...prev.viewState, layout: newLayout, arcWaypoints: newWps };

        // Rename marking entries in current state
        let state = prev.state;
        if (state) {
          const entry = state.states[state.current];
          if (entry) {
            let markingChanged = false;
            const newMarking: Record<string, number> = {};
            for (const [k, v] of Object.entries(entry.marking)) {
              if (k === oldKey) { newMarking[newKey] = v; markingChanged = true; }
              else if (k.startsWith(oldPrefix)) { newMarking[newPrefix + k.slice(oldPrefix.length)] = v; markingChanged = true; }
              else newMarking[k] = v;
            }
            if (markingChanged) {
              const states = [...state.states];
              states[state.current] = { ...entry, marking: newMarking };
              state = { ...state, states };
            }
          }
        }

        // Rename refViewStates entries
        const newRefViewStates: typeof prev.refViewStates = {};
        for (const [k, v] of Object.entries(prev.refViewStates)) {
          if (k === oldKey) newRefViewStates[newKey] = v;
          else if (k.startsWith(oldPrefix)) newRefViewStates[newPrefix + k.slice(oldPrefix.length)] = v;
          else newRefViewStates[k] = v;
        }

        return {
          ...withHistory(prev, { netSchema, viewState, state }),
          refViewStates: newRefViewStates,
        };
      }),

    addAnnotation: (id, position) =>
      set((prev) => {
        const viewState = {
          ...prev.viewState,
          layout: { ...prev.viewState.layout, [id]: position },
          annotations: { ...prev.viewState.annotations, [id]: { text: "" } },
        };
        return withHistory(prev, { viewState });
      }),

    updateAnnotation: (id, text) =>
      set((prev) => {
        const existing = prev.viewState.annotations?.[id];
        if (!existing) return prev;
        return {
          viewState: {
            ...prev.viewState,
            annotations: { ...prev.viewState.annotations, [id]: { ...existing, text } },
          },
        };
      }),

    resizeAnnotation: (id, width) =>
      set((prev) => {
        const existing = prev.viewState.annotations?.[id];
        if (!existing) return prev;
        return {
          viewState: {
            ...prev.viewState,
            annotations: { ...prev.viewState.annotations, [id]: { ...existing, width } },
          },
        };
      }),

    deleteAnnotation: (id) =>
      set((prev) => {
        const viewState = {
          ...prev.viewState,
          layout: omitKey(prev.viewState.layout, id as NodeId),
          annotations: omitKey(prev.viewState.annotations ?? {}, id),
        };
        return withHistory(prev, { viewState });
      }),
  };
}
