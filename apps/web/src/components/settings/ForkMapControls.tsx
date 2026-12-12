import { AuthSettingsWriteScope, type EnvironmentId, type ServerConfig } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import type { CSSProperties, ReactElement, ReactNode, SyntheticEvent } from "react";

import { useUpdateEnvironmentSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { useEnvironmentScope } from "~/state/session";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { toastManager } from "../ui/toast";
import { EnvironmentIconChoices } from "./EnvironmentIconPicker";

interface MapControlProps {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly style: CSSProperties;
  readonly tabIndex: number;
  readonly className?: string;
}

/**
 * T4 fork: a machine's icon on the map is the way to change it. The card is one button, so this
 * lies over its icon as a button of its own.
 */
export function ForkMapIconMenu({
  serverConfig,
  ...control
}: MapControlProps & { readonly serverConfig: Pick<ServerConfig, "environment"> }) {
  const gt = useGT();
  // The popup is elsewhere in the page and still the map's child to React: without this the map
  // takes its presses for a pan and its arrow keys for a move between machines.
  const keepFromMap = (event: SyntheticEvent) => {
    if (!(event.target as Element).closest("[data-fleet-item]")) event.stopPropagation();
  };
  return (
    <div
      className="contents"
      onPointerDown={keepFromMap}
      onClick={keepFromMap}
      onKeyDown={keepFromMap}
    >
      <Menu>
        <MenuTrigger
          render={
            <button
              type="button"
              data-fleet-item=""
              tabIndex={control.tabIndex}
              aria-label={gt`Change the icon of ${{ label: control.label }}`}
              style={control.style}
              className={cn(
                "absolute size-6 cursor-pointer rounded-md outline-none hover:ring-2 hover:ring-foreground/30 hover:ring-inset focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                control.className,
              )}
            />
          }
        />
        <MenuPopup align="start">
          <EnvironmentIconChoices
            environmentId={control.environmentId}
            serverConfig={serverConfig}
          />
        </MenuPopup>
      </Menu>
    </div>
  );
}

/**
 * T4 fork: a machine that can link to others and has that switched off still shows where its
 * links start. Pressing it switches linking on, and the handle becomes the usual one.
 */
export function ForkLinkOffHandle(control: MapControlProps) {
  const gt = useGT();
  const updateSettings = useUpdateEnvironmentSettings(control.environmentId);
  const canWrite = useEnvironmentScope(control.environmentId, AuthSettingsWriteScope);
  if (!canWrite) return null;
  return (
    <button
      type="button"
      data-fleet-item=""
      tabIndex={control.tabIndex}
      aria-label={gt`Turn on linking for ${{ label: control.label }}`}
      style={control.style}
      onClick={() =>
        updateSettings(
          { linkedEnvironmentsEnabled: true },
          {
            onSaved: () =>
              toastManager.add({
                type: "success",
                title: gt`${{ label: control.label }} can now link to other machines`,
                description: gt`Drag its plus onto another machine to link them.`,
              }),
          },
        )
      }
      className={cn(
        "absolute flex size-4.5 cursor-pointer items-center justify-center rounded-full border border-dashed border-foreground/45 bg-card text-muted-foreground outline-none hover:scale-110 hover:border-solid hover:border-primary hover:text-primary focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-inset motion-safe:transition-transform motion-safe:duration-150",
        control.className,
      )}
    >
      <PlusIcon aria-hidden className="size-3" strokeWidth={2.5} />
    </button>
  );
}

/**
 * T4 fork: a link's meter says what the link is when pointed at, and pressed it opens the same
 * with the ways to change it. A link's access is fixed when it is made, so each choice opens the
 * link dialog to make that link again with another access.
 */
export function ForkLinkAccessMenu({
  trigger,
  info,
  choices,
}: {
  readonly trigger: ReactElement;
  /** Both ways of the link: who reaches whom, with what access, and how it is doing. */
  readonly info: ReactNode;
  readonly choices: ReadonlyArray<{
    readonly key: string;
    readonly label: string;
    readonly onPick: () => void;
  }>;
}) {
  // See ForkMapIconMenu: the popup's presses and keys are not the map's.
  const keepFromMap = (event: SyntheticEvent) => {
    if (!(event.target as Element).closest("[data-fleet-item]")) event.stopPropagation();
  };
  if (choices.length === 0) {
    return <SharedTooltipTrigger render={trigger} label={info} side="right" />;
  }
  return (
    <div
      className="contents"
      onPointerDown={keepFromMap}
      onClick={keepFromMap}
      onKeyDown={keepFromMap}
    >
      <Menu>
        <SharedTooltipTrigger render={<MenuTrigger render={trigger} />} label={info} side="right" />
        <MenuPopup align="start" side="right">
          <div className="px-2 py-1.5">{info}</div>
          <MenuSeparator />
          {choices.map((choice) => (
            <MenuItem key={choice.key} onClick={choice.onPick}>
              {choice.label}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
    </div>
  );
}
