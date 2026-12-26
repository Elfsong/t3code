import { AuthProvidersManageScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { SessionSecret } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { randomUUID } from "../../lib/utils";
import { useProjects, useQuietThreadShells } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { CatalogCombobox } from "./CatalogCombobox";
import { SecretSourceInput, useSecretSources } from "./SecretSourceInput";
import { useSearchableSetting } from "./settingsSearch";
import { SettingsRow, SettingsSection } from "./settingsLayout";

type Session = Pick<SessionSecret, "threadId" | "providerThreadId" | "providerInstanceId">;

type Action = { mode: "add" } | { mode: "replace" | "remove"; id: string; entry: SessionSecret };

export function SessionSecrets({
  environmentId,
  readOnly,
}: {
  environmentId: EnvironmentId;
  readOnly: boolean;
}) {
  const gt = useGT();
  const setting = useSearchableSetting();
  const entries = useEnvironmentSettings(environmentId, (settings) => settings.sessionSecrets);
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const threads = useQuietThreadShells().filter((thread) => thread.environmentId === environmentId);
  const canManage = useEnvironmentScope(environmentId, AuthProvidersManageScope) && !readOnly;
  const [action, setAction] = useState<Action | null>(null);
  const describe = (entry: SessionSecret) => {
    const project = projects.find((p) => p.id === entry.projectId);
    const mode = entry.delivery === "file" ? gt`Shell file` : gt`One-time reference`;
    const thread = threads.find((t) => t.id === entry.threadId && t.projectId === entry.projectId);
    return [
      project?.title ?? entry.projectId,
      thread?.title ?? entry.threadId,
      entry.providerInstanceId,
      entry.providerThreadId.slice(-8),
      entry.page?.host,
      mode,
    ]
      .filter(Boolean)
      .join(" · ");
  };
  return (
    <SettingsSection
      {...setting("session-secrets")}
      headerAction={
        canManage ? (
          <Button size="xs" variant="outline" onClick={() => setAction({ mode: "add" })}>
            <PlusIcon className="size-3" aria-hidden />
            <T>Add secret</T>
          </Button>
        ) : null
      }
    >
      {Object.keys(entries).length === 0 ? (
        <SettingsRow
          title={gt`No session secrets`}
          description={gt`Choose a session to answer matching requests automatically.`}
        />
      ) : (
        Object.entries(entries).map(([id, entry]) => (
          <SettingsRow
            key={id}
            title={entry.label}
            description={describe(entry)}
            control={
              canManage ? (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setAction({ mode: "replace", id, entry })}
                  >
                    <T>Replace</T>
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => setAction({ mode: "remove", id, entry })}
                  >
                    <T>Remove</T>
                  </Button>
                </div>
              ) : null
            }
          />
        ))
      )}
      {action && (
        <SessionSecretDialog
          action={action}
          description={action.mode === "add" ? "" : describe(action.entry)}
          environmentId={environmentId}
          onClose={() => setAction(null)}
        />
      )}
    </SettingsSection>
  );
}

function SessionSecretDialog({
  action,
  description,
  environmentId,
  onClose,
}: {
  action: Action;
  description: string;
  environmentId: EnvironmentId;
  onClose: () => void;
}) {
  const gt = useGT();
  const entries = useEnvironmentSettings(environmentId, (settings) => settings.sessionSecrets);
  const update = useUpdateEnvironmentSettings(environmentId);
  const sources = useSecretSources(environmentId, true);
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const existing = action.mode === "add" ? undefined : action.entry;
  const [projectId, setProjectId] = useState(existing?.projectId);
  const project = projects.find((p) => p.id === projectId);
  const sessions = useQuietThreadShells().flatMap((thread) =>
    thread.environmentId === environmentId &&
    thread.projectId === projectId &&
    thread.archivedAt == null &&
    thread.activeProviderThreadId != null
      ? [
          {
            id: thread.activeProviderThreadId,
            name: [
              thread.title,
              thread.providerInstanceId,
              thread.activeProviderThreadId.slice(-8),
            ].join(" · "),
            scope: {
              threadId: thread.id,
              providerInstanceId: thread.providerInstanceId,
              providerThreadId: thread.activeProviderThreadId,
            },
          },
        ]
      : [],
  );
  const [selected, setSelected] = useState<Session>();
  const session =
    existing ??
    sessions.find(
      (s) =>
        s.id === selected?.providerThreadId &&
        s.scope.threadId === selected.threadId &&
        s.scope.providerInstanceId === selected.providerInstanceId,
    )?.scope;
  const [label, setLabel] = useState(existing?.label ?? "");
  const [delivery, setDelivery] = useState<SessionSecret["delivery"]>(
    existing?.delivery ?? "secretRef",
  );
  const [value, setValue] = useState<SessionSecret["value"]>("");
  const [valid, setValid] = useState(true);
  const [saving, setSaving] = useState(false);
  const removing = action.mode === "remove";
  const duplicate =
    action.mode === "add" &&
    Object.values(entries).some(
      (entry) =>
        entry.projectId === projectId &&
        entry.threadId === session?.threadId &&
        entry.providerThreadId === session.providerThreadId &&
        entry.providerInstanceId === session.providerInstanceId &&
        entry.page === undefined &&
        entry.label === label.trim() &&
        entry.delivery === delivery,
    );
  const ready =
    removing ||
    (project &&
      session &&
      label.trim() &&
      valid &&
      !duplicate &&
      (typeof value !== "string" || value.trim()));
  const submit = () => {
    if (!ready || saving || !projectId || !session) return;
    const id = action.mode === "add" ? randomUUID() : action.id;
    setSaving(true);
    update(
      {
        sessionSecrets: {
          [id]: removing
            ? null
            : {
                projectId,
                threadId: session.threadId,
                providerThreadId: session.providerThreadId,
                providerInstanceId: session.providerInstanceId,
                ...(existing?.page ? { page: existing.page } : {}),
                label: label.trim(),
                delivery,
                value,
              },
        },
      },
      { onSaved: onClose, onFailed: () => setSaving(false) },
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {removing ? gt`Remove ${{ label }}?` : existing ? gt`Replace secret` : gt`Add secret`}
          </DialogTitle>
          <DialogDescription>
            {removing ? (
              <T>
                Future requests will ask again. Files already delivered may remain available for up
                to 24 hours.
              </T>
            ) : (
              <T>
                Only the selected session can request this name without confirmation. Other sessions
                ask separately.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            className="grid gap-4"
            id="session-secret-form"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {existing ? (
              <p className="text-sm wrap-anywhere">
                {label} · {description}
              </p>
            ) : (
              <>
                <div className="grid gap-1.5">
                  <Label htmlFor="secret-project">
                    <T>Project</T>
                  </Label>
                  <Select
                    value={projectId ?? null}
                    onValueChange={(id) => {
                      setProjectId(id ?? undefined);
                      setSelected(undefined);
                    }}
                  >
                    <SelectTrigger id="secret-project">
                      <SelectValue placeholder={gt`Select a project`}>{project?.title}</SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      {projects
                        .filter((p) => p.archivedAt == null)
                        .map((p) => (
                          <SelectItem key={p.id} value={p.id} label={p.title}>
                            {p.title} · {p.workspaceRoot}
                          </SelectItem>
                        ))}
                    </SelectPopup>
                  </Select>
                  {project && (
                    <p className="text-xs text-muted-foreground wrap-anywhere">
                      {project.workspaceRoot}
                    </p>
                  )}
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="secret-session">
                    <T>Session</T>
                  </Label>
                  <CatalogCombobox
                    key={projectId}
                    id="secret-session"
                    label={gt`Session`}
                    placeholder={gt`Select a session`}
                    empty={gt`No matching sessions. Start a conversation first.`}
                    disabled={!project}
                    items={sessions}
                    value={session?.providerThreadId ?? ""}
                    onChange={(id) => setSelected(sessions.find((s) => s.id === id)?.scope)}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="secret-label">
                    <T>Exact request name</T>
                  </Label>
                  <Input
                    id="secret-label"
                    value={label}
                    onChange={(event) => setLabel(event.target.value)}
                    placeholder={gt`GitHub token`}
                  />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="secret-delivery">
                    <T>Delivery</T>
                  </Label>
                  <Select
                    value={delivery}
                    onValueChange={(mode) => {
                      if (mode) setDelivery(mode);
                    }}
                  >
                    <SelectTrigger id="secret-delivery">
                      <SelectValue>
                        {delivery === "file" ? gt`Shell file` : gt`One-time reference`}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectPopup>
                      <SelectItem value="secretRef" label={gt`One-time reference`}>
                        <T>One-time reference</T>
                      </SelectItem>
                      <SelectItem value="file" label={gt`Shell file`}>
                        <T>Shell file</T>
                      </SelectItem>
                    </SelectPopup>
                  </Select>
                  {duplicate && (
                    <p role="alert" className="text-xs text-destructive">
                      <T>This request already has a secret.</T>
                    </p>
                  )}
                </div>
              </>
            )}
            {!removing && (
              <div className="grid gap-1.5">
                <Label htmlFor="session-value">
                  <T>Secret</T>
                </Label>
                <SecretSourceInput
                  id="session-value"
                  aria-label={gt`Secret`}
                  value={value}
                  sources={sources}
                  environmentId={environmentId}
                  onChange={(event) => setValue(event.target.value)}
                  onSecretChange={(secret) => setValue(secret ?? "")}
                  onValidityChange={setValid}
                />
                <p className="text-xs text-muted-foreground">
                  {delivery === "file"
                    ? gt`The agent can read the token from a private file for about 24 hours.`
                    : gt`Tools receive a one-time reference. The agent does not see the token.`}
                </p>
              </div>
            )}
          </form>
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>
            <T>Cancel</T>
          </Button>
          <Button
            type="submit"
            form="session-secret-form"
            variant={removing ? "destructive" : "default"}
            disabled={saving || !ready}
          >
            {removing ? gt`Remove` : gt`Save`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
