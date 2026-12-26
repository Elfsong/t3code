import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadSearchMatchKey } from "@t3tools/client-runtime/state/thread-search";
import { groupIconFallbacks } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { EnvironmentMachineKind } from "@t3tools/contracts/environment";
import { useGT } from "gt-react";
import { ArrowUpLeftIcon } from "lucide-react";
import { Fragment, type ComponentProps, type ReactNode, type RefObject } from "react";
import { createStore, useStore } from "zustand";

import { cn } from "~/lib/utils";
import type { SidebarProjectSnapshot } from "~/sidebarProjectGrouping";
import { textDirection } from "../../textDirection";
import { ProjectEnvironmentBadge } from "../ProjectEnvironmentBadge";
import { ProjectFavicon } from "../ProjectFavicon";
import { SidebarMenuButton } from "../ui/sidebar";
import { SidebarSearchResultRow } from "./SidebarThreadRow";

type RowProps = ComponentProps<typeof SidebarSearchResultRow>;

/** Kept outside React state so moving the highlight renders the results, not the whole sidebar. */
export const createSearchHighlight = () =>
  createStore(() => ({
    /** The highlighted result, by key so rows that arrive late do not move it under Enter. */
    key: null as string | null,
    isKeyboard: false,
    scrollIntoView: true,
  }));

export type SearchHighlight = ReturnType<typeof createSearchHighlight>;

/** The first thread result stands in for a missing highlight; recent searches have none. */
export const activeSearchResultIndex = (
  keys: ReadonlyArray<string>,
  key: string | null,
  isRecent: boolean,
) => {
  const index = key === null ? -1 : keys.indexOf(key);
  return isRecent ? index : Math.max(0, index);
};

export const searchResultElementId = (index: number) => `sidebar-thread-search-result-${index}`;

const scrollRecentSearchIntoView = (node: HTMLElement | null) => {
  node?.scrollIntoView({ block: "nearest" });
};

export function SidebarRecentSearches(props: {
  queries: ReadonlyArray<string>;
  highlight: SearchHighlight;
  onHighlight: (index: number) => void;
  onSelect: (query: string) => void;
}) {
  const gt = useGT();
  const activeIndex = useStore(props.highlight, ({ key }) =>
    activeSearchResultIndex(props.queries, key, true),
  );
  const isKeyboard = useStore(props.highlight, (state) => state.isKeyboard);
  return (
    <ul
      id="sidebar-thread-search-results"
      role="listbox"
      aria-label={gt`Recent searches`}
      className="flex flex-col gap-px"
    >
      {props.queries.map((query, index) => (
        <li
          key={query}
          role="presentation"
          className="group/recent-search"
          ref={index === 0 ? scrollRecentSearchIntoView : undefined}
        >
          <SidebarMenuButton
            type="button"
            role="option"
            tabIndex={-1}
            id={searchResultElementId(index)}
            aria-selected={activeIndex === index}
            isActive={activeIndex === index}
            ref={activeIndex === index && isKeyboard ? scrollRecentSearchIntoView : undefined}
            onMouseMove={() => props.onHighlight(index)}
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => props.onSelect(query)}
          >
            <span className="min-w-0 flex-1 truncate" dir={textDirection(query) ?? "auto"}>
              {query}
            </span>
            <ArrowUpLeftIcon
              aria-hidden
              className={cn(
                "size-3.5 rtl:-scale-x-100",
                activeIndex !== index && "opacity-60 group-hover/recent-search:opacity-100",
              )}
            />
          </SidebarMenuButton>
        </li>
      ))}
    </ul>
  );
}

function SidebarSearchSectionLabel(props: { divided: boolean; children: ReactNode }) {
  return (
    <li
      role="presentation"
      className={cn(
        "list-none px-2.5 pt-1 pb-1 text-2xs font-medium text-sidebar-muted-foreground/70",
        props.divided && "mt-1.5 border-t border-sidebar-border pt-2.5",
      )}
    >
      {props.children}
    </li>
  );
}

const scrollSearchResultIntoView = (node: HTMLLIElement | null) => {
  node?.scrollIntoView({ block: "nearest" });
};

const EMPTY_PROVIDER_ENTRIES: RowProps["providerEntryByInstanceId"] = new Map();

export function SidebarThreadSearchResults({
  listRef,
  ...props
}: {
  listRef: RefObject<HTMLUListElement | null>;
  results: ReadonlyArray<EnvironmentThreadShell>;
  projectResults: ReadonlyArray<SidebarProjectSnapshot>;
  showProjectEnvironments: boolean;
  primaryEnvironmentId: EnvironmentId | null;
  onSelectProject: (project: SidebarProjectSnapshot) => void;
  resultKeys: ReadonlyArray<string>;
  highlight: SearchHighlight;
  /** A highlight that left the results, which scrolls into view if it comes back. */
  lostHighlightKey: string | null;
  routeThreadKey: string | null;
  settledThreadKeys: ReadonlySet<string>;
  projectByKey: ReadonlyMap<string, NonNullable<RowProps["project"]>>;
  projectIconFallbacksByKey: ReadonlyMap<string, NonNullable<RowProps["projectIconFallbacks"]>>;
  projectDisplayNameByKey: ReadonlyMap<string, string>;
  environmentLabelById: ReadonlyMap<string, string>;
  environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  providerEntriesByEnvironment: ReadonlyMap<string, RowProps["providerEntryByInstanceId"]>;
  matchByKey: ReadonlyMap<string, NonNullable<RowProps["searchMatch"]>>;
  searchQuery: string;
  searchMatchQuery: string;
  onHighlight: RowProps["onHighlight"];
  onSelect: RowProps["onSelect"];
  onContextMenu: RowProps["onContextMenu"];
  onFileDropThreads: RowProps["onFileDropThreads"];
}) {
  const gt = useGT();
  const highlight = useStore(props.highlight);
  const activeIndex = activeSearchResultIndex(props.resultKeys, highlight.key, false);
  const scrollIntoView = highlight.scrollIntoView || highlight.key === props.lostHighlightKey;
  return (
    <ul
      ref={listRef}
      id="sidebar-thread-search-results"
      role="listbox"
      aria-label={gt`Thread search results`}
      className="flex flex-col gap-px"
    >
      {props.projectResults.length > 0 ? (
        <SidebarSearchSectionLabel divided={false}>
          {gt({ context: "sidebar search results that are projects" })`Project`}
        </SidebarSearchSectionLabel>
      ) : null}
      {props.projectResults.map((project, index) => {
        const isHighlighted = activeIndex === index;
        return (
          <li
            key={`project:${project.projectKey}`}
            ref={isHighlighted && scrollIntoView ? scrollSearchResultIntoView : undefined}
            role="presentation"
            className="list-none"
          >
            <button
              id={searchResultElementId(index)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={isHighlighted}
              onMouseMove={() => props.onHighlight(index)}
              // Focus stays in the search box, as for thread results.
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => props.onSelectProject(project)}
              className={cn(
                "flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-sm outline-none",
                isHighlighted
                  ? "bg-sidebar-row-active text-sidebar-foreground"
                  : "text-sidebar-muted-foreground/75 hover:bg-sidebar-row-hover hover:text-sidebar-foreground",
              )}
            >
              <ProjectFavicon
                project={project}
                fallbackProjects={groupIconFallbacks(project.memberProjects, project)}
                className="size-4 shrink-0"
              />
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                {project.displayName}
              </span>
              {props.showProjectEnvironments ? (
                <ProjectEnvironmentBadge
                  group={project}
                  primaryEnvironmentId={props.primaryEnvironmentId}
                  machineByEnvironmentId={props.environmentMachineById}
                />
              ) : null}
            </button>
          </li>
        );
      })}
      {props.results.map((thread, threadIndex) => {
        const index = props.projectResults.length + threadIndex;
        const threadKey = scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));
        const projectKey = `${thread.environmentId}:${thread.projectId}`;
        const isHighlighted = activeIndex === index;
        const searchMatch =
          props.matchByKey.get(
            threadSearchMatchKey({ environmentId: thread.environmentId, threadId: thread.id }),
          ) ?? null;
        const hasPullRequest =
          thread.linkedPullRequest != null ||
          thread.branchPullRequest != null ||
          (thread.pullRequests?.length ?? 0) > 0;
        const previous = props.results[threadIndex - 1];
        const sectionStarts =
          previous === undefined ||
          (searchMatch !== null) !==
            props.matchByKey.has(
              threadSearchMatchKey({
                environmentId: previous.environmentId,
                threadId: previous.id,
              }),
            );
        const section = sectionStarts
          ? searchMatch === null
            ? gt({ context: "sidebar search results whose title matches" })`Thread`
            : gt({ context: "sidebar search results matched by their messages" })`Context`
          : null;
        return (
          <Fragment key={threadKey}>
            {section !== null ? (
              <SidebarSearchSectionLabel divided={index > 0}>{section}</SidebarSearchSectionLabel>
            ) : null}
            <SidebarSearchResultRow
              isSettled={props.settledThreadKeys.has(threadKey)}
              thread={thread}
              project={props.projectByKey.get(projectKey) ?? null}
              projectIconFallbacks={props.projectIconFallbacksByKey.get(projectKey)}
              projectDisplayName={props.projectDisplayNameByKey.get(projectKey) ?? null}
              environmentLabel={props.environmentLabelById.get(thread.environmentId) ?? null}
              environmentMachine={
                props.environmentMachineById.get(thread.environmentId) ?? "server"
              }
              providerEntryByInstanceId={
                props.providerEntriesByEnvironment.get(thread.environmentId) ??
                EMPTY_PROVIDER_ENTRIES
              }
              isHighlighted={isHighlighted}
              isKeyboardHighlighted={isHighlighted && highlight.isKeyboard}
              scrollIntoView={isHighlighted && scrollIntoView}
              isRouteActive={props.routeThreadKey === threadKey}
              resultId={searchResultElementId(index)}
              resultIndex={index}
              searchMatch={searchMatch}
              // Rows get only the queries they show, so typing does not render the others.
              searchQuery={hasPullRequest ? props.searchQuery : ""}
              searchMatchQuery={searchMatch ? props.searchMatchQuery : ""}
              onHighlight={props.onHighlight}
              onSelect={props.onSelect}
              onContextMenu={props.onContextMenu}
              onFileDropThreads={props.onFileDropThreads}
            />
          </Fragment>
        );
      })}
    </ul>
  );
}
