import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import { n, part, plural, useGT, useMessages } from "gt-react";

import { requestConfirmDialog } from "~/confirmDialog";
import { environmentCatalog } from "~/connection/catalog";
import { readLocalApi } from "~/localApi";
import type { EnvironmentPresentation } from "~/state/environments";
import { useAtomCommand } from "~/state/use-atom-command";

import { accessConfig } from "../auth/ConnectAgentSurface";
import {
  fleetLinkOffer,
  isLinkEdge,
  type FleetFocus,
  type FleetGraph,
  type FleetLinkEdge,
  type FleetRouteEdge,
} from "@t3tools/client-runtime/environments-map";
import { useForgetAnyPeerLink } from "./LinkedEnvironmentsSettings";

/** T4 fork: what removing a saved environment from the map needs from the page around it. */
export interface ForkMapRemoval {
  /** Whether this app saved the environment, so it is this app's to remove. */
  readonly can: (environment: EnvironmentPresentation) => boolean;
  /** Asks first. */
  readonly remove: (environment: EnvironmentPresentation) => void;
  /** Asks once for all of them. */
  readonly removeMany: (environments: ReadonlyArray<EnvironmentPresentation>) => void;
}

/**
 * T4 fork: the menu a secondary click on the map opens. A machine offers its removal from this
 * app, a route its own removal, a link its access and its forgetting.
 */
export function useForkMapMenu(input: {
  readonly graph: FleetGraph;
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
  readonly removal: ForkMapRemoval | undefined;
  /** Machines ticked on the map; a menu on one of them removes them together. */
  readonly selected: ReadonlySet<string>;
  readonly onRelink: (sourceId: string, targetId: string) => void;
  /** A route as its pill names it. */
  readonly routeName: (edge: FleetRouteEdge) => string;
}) {
  const gt = useGT();
  const m = useMessages();
  const forgetLink = useForgetAnyPeerLink();
  const removeRoute = useAtomCommand(environmentCatalog.removeRoute, "Remove route");
  const { graph, environments, removal, selected, onRelink, routeName } = input;

  return async (target: FleetFocus, position: { readonly x: number; readonly y: number }) => {
    const labelOf = (id: string) => graph.nodes.find((node) => node.id === id)?.label ?? "";
    const savedAt = (nodeId: string) => {
      const node = graph.nodes.find((entry) => entry.id === nodeId);
      if (node?.kind !== "environment") return undefined;
      const environment = environments.find((entry) => entry.environmentId === node.environmentId);
      return environment !== undefined && removal?.can(environment) === true
        ? { node, environment }
        : undefined;
    };
    const actions = new Map<string, () => void>();
    const items: Array<ContextMenuItem> = [];
    const add = (label: string, run: () => void, options?: Partial<ContextMenuItem>) => {
      const id = `action-${actions.size}`;
      actions.set(id, run);
      items.push({ id, label, ...options });
    };
    const addRemoval = (nodeId: string, separatorBefore: boolean, label: string) => {
      const options = { destructive: true, separatorBefore: separatorBefore && items.length > 0 };
      const ticked = selected.has(nodeId)
        ? [...selected].flatMap((id) => savedAt(id)?.environment ?? [])
        : [];
      if (ticked.length > 1) {
        add(
          gt({ context: "removes the machines ticked on a map" })`${plural(
            { count: ticked.length },
            { one: part`Remove ${n} selected`, other: part`Remove ${n} selected` },
          )}`,
          () => removal?.removeMany(ticked),
          options,
        );
        return;
      }
      const saved = savedAt(nodeId);
      if (saved === undefined) return;
      add(label, () => removal?.remove(saved.environment), options);
    };
    const addLink = (edge: FleetLinkEdge) => {
      const names = { source: labelOf(edge.from), target: labelOf(edge.to) };
      if (fleetLinkOffer(graph, edge.from, edge.to).kind === "link") {
        add(
          gt`Change access of ${{ source: names.source }} → ${{ target: names.target }} (${{ access: m(accessConfig[edge.link.access].label) }})…`,
          () => onRelink(edge.from, edge.to),
        );
      }
      const source = graph.nodes.find((node) => node.id === edge.from);
      if (source?.kind === "environment" && source.canWriteAccess) {
        add(
          gt`Forget the link ${{ source: names.source }} → ${{ target: names.target }}…`,
          () => void forgetLink(edge.sourceEnvironmentId, edge.link),
          { destructive: true },
        );
      }
    };

    if (target.kind === "node") {
      for (const edge of graph.edges.filter(isLinkEdge)) {
        if (edge.from === target.id || edge.to === target.id) addLink(edge);
      }
      addRemoval(target.id, true, gt({ context: "removes a machine from this app" })`Remove`);
    } else if (target.kind === "edge") {
      const edge = graph.edges.find((entry) => entry.id === target.id);
      if (edge?.kind === "link") {
        addLink(edge);
        const back = graph.edges.find(
          (entry): entry is FleetLinkEdge =>
            entry.kind === "link" && entry.from === edge.to && entry.to === edge.from,
        );
        if (back !== undefined) addLink(back);
      } else if (edge?.kind === "route") {
        const saved = savedAt(edge.to);
        if (saved !== undefined && saved.node.routeCount > 1) {
          const route = routeName(edge);
          add(
            gt`Remove the ${{ route }} route to ${{ label: saved.environment.label }}…`,
            () =>
              void (async () => {
                const confirmed = await requestConfirmDialog(
                  gt`Remove the ${{ route }} route to ${{ label: saved.environment.label }}? This app keeps its other routes there.`,
                  { variant: "destructive" },
                );
                if (confirmed === true) {
                  await removeRoute({
                    environmentId: saved.environment.environmentId,
                    routeId: edge.routeId,
                  });
                }
              })(),
            { destructive: true },
          );
        }
        addRemoval(edge.to, false, gt`Remove machine`);
      }
    }
    if (items.length === 0) return;
    const picked = await readLocalApi()?.contextMenu.show(items, position);
    if (picked) actions.get(picked)?.();
  };
}
