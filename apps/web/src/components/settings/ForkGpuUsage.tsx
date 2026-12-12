import { useAtomValue } from "@effect/atom-react";
import type { DesktopSshGpuUsage } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { useId, useState } from "react";

import { cn } from "~/lib/utils";
import type { EnvironmentPresentation } from "~/state/environments";
import { desktopSshHostInventoriesAtom } from "~/state/desktopSshHostInventory";
import { useGpuUsage } from "~/state/forkGpuUsage";

import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  deviceUsageLines,
  fleetUsageLines,
  GPU_USAGE_RANGES_MINUTES,
  gigabytes,
  gpuUsageTarget,
  latestUsageAt,
  usageSince,
  machineUsageLines,
  usageAreaPath,
  usageBridgePath,
  usagePath,
  type GpuUsageRangeMinutes,
  type UsageLines,
} from "./ForkGpuUsage.logic";
import { gpuWorkerHostTarget, gpuWorkerName, unsavedGpuWorkers } from "./ForkGpuWorkers.logic";
import { FoldedSettingsSection } from "./FoldedSettingsSection";

const CHART_WIDTH = 600;
const BUSY_CLASS = "text-gpu-utilization";
const MEMORY_CLASS = "text-gpu-memory";

interface ChartWindow {
  readonly from: number;
  readonly to: number;
}

/** Busy and memory over time, both as a share of 100. The box stretches; strokes do not. */
function UsageChart(props: {
  readonly lines: UsageLines;
  readonly window: ChartWindow;
  readonly height: number;
  readonly label: string;
}) {
  const box = { ...props.window, width: CHART_WIDTH, height: props.height };
  const fillId = useId();
  return (
    <svg
      role="img"
      aria-label={props.label}
      viewBox={`0 0 ${CHART_WIDTH} ${props.height}`}
      preserveAspectRatio="none"
      className="block w-full overflow-hidden rounded-md bg-muted/30"
      style={{ height: props.height }}
    >
      <defs>
        <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1" className={BUSY_CLASS}>
          <stop offset="0%" stopColor="currentColor" stopOpacity={0.2} />
          <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((share) => (
        <line
          key={share}
          x1={0}
          x2={CHART_WIDTH}
          y1={props.height * share}
          y2={props.height * share}
          vectorEffect="non-scaling-stroke"
          className="stroke-border/40"
          strokeWidth={1}
          strokeDasharray="2 4"
        />
      ))}
      <path d={usageAreaPath(props.lines.busy, box)} fill={`url(#${fillId})`} stroke="none" />
      {[
        { points: props.lines.memory, className: MEMORY_CLASS },
        { points: props.lines.busy, className: BUSY_CLASS },
      ].map(({ points, className }) => (
        <path
          key={className}
          d={usageBridgePath(points, box)}
          fill="none"
          vectorEffect="non-scaling-stroke"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeDasharray="5 3"
          opacity={0.85}
          className={className}
        />
      ))}
      <path
        d={usagePath(props.lines.busy, box)}
        fill="none"
        vectorEffect="non-scaling-stroke"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        className={BUSY_CLASS}
      />
      <path
        d={usagePath(props.lines.memory, box)}
        fill="none"
        vectorEffect="non-scaling-stroke"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinejoin="round"
        strokeLinecap="round"
        className={MEMORY_CLASS}
      />
    </svg>
  );
}

function TimeAxis({ minutes }: { readonly minutes: GpuUsageRangeMinutes }) {
  const gt = useGT();
  return (
    <div className="flex justify-between text-2xs text-muted-foreground">
      <span>
        {minutes >= 60 ? gt`${{ hours: minutes / 60 }} h ago` : gt`${{ minutes }} min ago`}
      </span>
      <span>
        <T>now</T>
      </span>
    </div>
  );
}

function Legend() {
  return (
    <span className="flex items-center gap-3 text-2xs text-muted-foreground">
      <span className="flex items-center gap-1">
        <span aria-hidden className={cn("h-0.5 w-3 rounded-full bg-current", BUSY_CLASS)} />
        <T>Utilization</T>
      </span>
      <span className="flex items-center gap-1">
        <span aria-hidden className={cn("h-0.5 w-3 rounded-full bg-current", MEMORY_CLASS)} />
        <T>Memory usage</T>
      </span>
    </span>
  );
}

function Now(props: { readonly lines: UsageLines; readonly memory?: string }) {
  const busy = props.lines.busy.at(-1)?.value;
  const memory = props.lines.memory.at(-1)?.value;
  if (busy === undefined || memory === undefined) return null;
  return (
    <span className="flex shrink-0 items-baseline gap-2 text-xs tabular-nums">
      <span className={cn("font-medium", BUSY_CLASS)}>{Math.round(busy)}%</span>
      <span className={cn("font-medium", MEMORY_CLASS)}>{Math.round(memory)}%</span>
      {props.memory ? <span className="text-muted-foreground">{props.memory}</span> : null}
    </span>
  );
}

function deviceSummary(usage: DesktopSshGpuUsage): string {
  const counts = new Map<string, number>();
  for (const device of usage.devices) {
    const name = device.name.replace(/^nvidia\s+/iu, "");
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => `${count} × ${name}`).join(", ");
}

function MachineUsage(props: {
  readonly label: string;
  readonly usage: DesktopSshGpuUsage;
  readonly window: ChartWindow;
  readonly minutes: GpuUsageRangeMinutes;
  readonly wide: boolean;
}) {
  const gt = useGT();
  const { usage } = props;
  const overall = machineUsageLines(usage);
  const latest = usage.samples.at(-1);
  const usedMb = latest?.readings.reduce((sum, reading) => sum + reading.memoryUsedMb, 0) ?? 0;
  const totalMb = usage.devices.reduce((sum, device) => sum + device.memoryTotalMb, 0);
  return (
    <li
      data-testid="gpu-usage-machine"
      className={cn(
        "flex min-w-0 flex-col gap-2 rounded-lg border border-border/60 p-3",
        props.wide && "@2xl:col-span-2",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{props.label}</span>
          <span className="truncate text-xs text-muted-foreground">{deviceSummary(usage)}</span>
        </div>
        <Now lines={overall} memory={`${gigabytes(usedMb)} / ${gigabytes(totalMb)} GB`} />
      </div>
      <UsageChart
        lines={overall}
        window={props.window}
        height={56}
        label={gt`GPU usage of ${{ machine: props.label }}`}
      />
      <TimeAxis minutes={props.minutes} />
      {/* One card's lines are the machine's own, so they are not drawn twice. */}
      {usage.devices.length > 1 ? (
        <ul className="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-3 border-t border-border/50 p-0 pt-3 @2xl:grid-cols-4">
          {usage.devices.map((device, position) => {
            const lines = deviceUsageLines(usage, position);
            const reading = latest?.readings[position];
            const usedShare =
              device.memoryTotalMb > 0
                ? ((reading?.memoryUsedMb ?? 0) / device.memoryTotalMb) * 100
                : 0;
            return (
              <li key={device.index} className="flex min-w-0 flex-col gap-1">
                <span className="flex items-baseline gap-1.5 text-2xs tabular-nums">
                  <span className="mr-auto font-medium">GPU {device.index}</span>
                  <span className={BUSY_CLASS}>{Math.round(reading?.utilization ?? 0)}%</span>
                  <span className={MEMORY_CLASS}>{Math.round(usedShare)}%</span>
                  <span className="truncate text-muted-foreground">
                    {gigabytes(reading?.memoryUsedMb ?? 0)} / {gigabytes(device.memoryTotalMb)} GB
                  </span>
                </span>
                <UsageChart
                  lines={lines}
                  window={props.window}
                  height={32}
                  label={gt`Usage of GPU ${{ index: device.index }} of ${{ machine: props.label }}`}
                />
              </li>
            );
          })}
        </ul>
      ) : null}
    </li>
  );
}

/** T4 fork: how busy the GPUs of the connected SSH machines are, over time. */
export function ForkGpuUsageSection(props: {
  readonly environments: ReadonlyArray<EnvironmentPresentation>;
}) {
  const gt = useGT();
  const [minutes, setMinutes] = useState<GpuUsageRangeMinutes>(10);
  const connected = props.environments.filter(
    (environment) => environment.connection.phase === "connected",
  );
  const saved = connected.flatMap((environment) => {
    const target = gpuUsageTarget(environment);
    return target === null
      ? []
      : [{ key: environment.environmentId as string, label: environment.label, target }];
  });
  // A worker attached to a connected devbox is read through the devbox, saved in T4 or not.
  const hosts = connected.flatMap((environment) => {
    const target = gpuWorkerHostTarget(environment);
    return target === null ? [] : [{ label: environment.label, target }];
  });
  const inventories = useAtomValue(desktopSshHostInventoriesAtom(hosts.map((host) => host.target)));
  const attached = hosts.flatMap((host, index) => {
    const inventory = inventories[index];
    if (inventory?._tag !== "Success") return [];
    return unsavedGpuWorkers(inventory.value.gpuWorkers, props.environments).map((worker) => ({
      key: `worker:${worker.id}`,
      label: gpuWorkerName(host.label, worker),
      target: {
        ...host.target,
        hop: {
          hostname: worker.hostname,
          port: worker.port,
          username: worker.username,
          serverHome: "",
        },
      },
    }));
  });
  const machines = [...saved, ...attached];
  const answers = useGpuUsage(machines.map((machine) => machine.target));
  const shown = machines.flatMap((machine, index) => {
    const usage = answers[index];
    return usage && usage.devices.length > 0 ? [{ ...machine, usage }] : [];
  });
  if (typeof window === "undefined" || !window.desktopBridge || machines.length === 0) return null;
  if (shown.length === 0) {
    return (
      <FoldedSettingsSection id="gpu-usage" title={gt`GPU usage`} defaultOpen>
        <p className="m-0 px-4 py-3 text-sm text-muted-foreground">
          {answers.some((answer) => answer === null || answer.available === null) ? (
            <T>Asking the connected machines for their GPUs…</T>
          ) : (
            <T>
              No connected machine has a GPU. A GPU worker attached to a connected devbox shows up
              here on its own.
            </T>
          )}
        </p>
      </FoldedSettingsSection>
    );
  }

  const to = latestUsageAt(shown.map((machine) => machine.usage));
  const window_ = { from: to - minutes * 60_000, to };
  // What the window shows and a little before it, which is where a line entering it starts.
  const since = window_.from - (window_.to - window_.from) * 0.05 - 60_000;
  const drawn = shown.map((machine) => ({ ...machine, usage: usageSince(machine.usage, since) }));
  const fleet = fleetUsageLines(drawn.map((machine) => machine.usage));
  // Small machines sit two to a row; one left alone at the end of a run takes the row.
  const wide = drawn.map((machine, index) => {
    if (machine.usage.devices.length > 1) return true;
    let before = 0;
    while (index - before > 0 && drawn[index - before - 1]?.usage.devices.length === 1) before += 1;
    return before % 2 === 0 && drawn[index + 1]?.usage.devices.length !== 1;
  });
  const cards = shown.reduce((sum, machine) => sum + machine.usage.devices.length, 0);
  return (
    <FoldedSettingsSection
      id="gpu-usage"
      title={gt`GPU usage`}
      defaultOpen
      summary={gt`${{ cards }} GPUs · ${{ busy: Math.round(fleet.busy.at(-1)?.value ?? 0) }}% utilization · ${{ memory: Math.round(fleet.memory.at(-1)?.value ?? 0) }}% memory`}
      control={
        <ToggleGroup
          aria-label={gt`Time shown`}
          value={[String(minutes)]}
          onValueChange={(next) => {
            const picked = GPU_USAGE_RANGES_MINUTES.find((range) => String(range) === next[0]);
            if (picked !== undefined) setMinutes(picked);
          }}
        >
          {GPU_USAGE_RANGES_MINUTES.map((range) => (
            <Toggle key={range} value={String(range)}>
              {range >= 60 ? gt`${{ hours: range / 60 }} h` : gt`${{ minutes: range }} min`}
            </Toggle>
          ))}
        </ToggleGroup>
      }
    >
      <div className="@container flex flex-col gap-3 px-4 py-3">
        {shown.length > 1 ? (
          <div data-testid="gpu-usage-fleet" className="flex flex-col gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-sm font-medium">
                <T>All machines</T>
              </span>
              <span className="text-xs text-muted-foreground">
                {gt`${{ cards }} GPUs on ${{ machines: shown.length }} machines`}
              </span>
              <span className="ml-auto flex items-baseline gap-3">
                <Legend />
                <Now lines={fleet} />
              </span>
            </div>
            <UsageChart
              lines={fleet}
              window={window_}
              height={72}
              label={gt`GPU usage of all machines`}
            />
            <TimeAxis minutes={minutes} />
          </div>
        ) : (
          <div className="flex justify-end">
            <Legend />
          </div>
        )}
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 @2xl:grid-cols-2">
          {drawn.map((machine, index) => (
            <MachineUsage
              key={machine.key}
              label={machine.label}
              usage={machine.usage}
              window={window_}
              minutes={minutes}
              wide={wide[index] === true}
            />
          ))}
        </ul>
      </div>
    </FoldedSettingsSection>
  );
}
