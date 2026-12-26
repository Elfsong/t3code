import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { CursorSettings } from "../settings.ts";
import { CURSOR_USAGE_WINDOWS } from "@t3tools/shared/usageLimits";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import {
  clampPercent,
  makeUnavailableUsageLimits,
  makeUsageLimits,
} from "@t3tools/provider-core/server/usageLimits";
import { DEFAULT_CURSOR_API_ENDPOINT, exchangeCursorApiKey } from "./apiKey.ts";

const CursorUsageResponse = Schema.Struct({
  billingCycleStart: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  billingCycleEnd: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
  planUsage: Schema.optional(
    Schema.Struct({
      totalPercentUsed: Schema.optional(Schema.Number),
      autoPercentUsed: Schema.optional(Schema.Number),
      apiPercentUsed: Schema.optional(Schema.Number),
    }),
  ),
});

/** Cursor's dashboard percentages include bonus usage; spend / limit does not. */
export function cursorUsageResponseToLimits(
  response: typeof CursorUsageResponse.Type,
  checkedAt: string,
) {
  const reset = DateTime.make(Number(response.billingCycleEnd));
  const resetsAt =
    Number(response.billingCycleEnd) > 0 && Option.isSome(reset)
      ? DateTime.formatIso(reset.value)
      : undefined;
  const cycleStart = Number(response.billingCycleStart);
  const windowDurationMins =
    resetsAt && cycleStart > 0
      ? Math.round((Number(response.billingCycleEnd) - cycleStart) / 60_000)
      : 0;
  const windows: ServerProviderUsageWindow[] = [];
  if (response.planUsage) {
    for (const { id, label } of CURSOR_USAGE_WINDOWS) {
      const usedPercent = response.planUsage[id];
      if (usedPercent === undefined || !Number.isFinite(usedPercent)) continue;
      windows.push({
        id,
        kind: "monthly",
        label,
        usedPercent: clampPercent(usedPercent),
        ...(resetsAt ? { resetsAt } : {}),
        ...(windowDurationMins > 0 ? { windowDurationMins } : {}),
      });
    }
  }
  return windows.length > 0
    ? makeUsageLimits({ checkedAt, windows })
    : makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
}

const CursorTeams = Schema.Struct({
  teams: Schema.optional(
    Schema.Array(
      Schema.Struct({
        id: Schema.Number,
        billingCycleStart: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
        billingCycleEnd: Schema.optional(Schema.Union([Schema.String, Schema.Number])),
      }),
    ),
  ),
});
const CursorMe = Schema.Struct({ userId: Schema.Number });
const CursorUsageEventsPage = Schema.Struct({
  totalUsageEventsCount: Schema.optional(Schema.Number),
  usageEventsDisplay: Schema.optional(
    Schema.Array(
      Schema.Struct({
        usageEventId: Schema.optional(Schema.String),
        timestamp: Schema.optional(Schema.String),
        chargedCents: Schema.optional(Schema.Number),
      }),
    ),
  ),
});

class CursorBudgetReadError extends Schema.TaggedError<CursorBudgetReadError>()(
  "CursorBudgetReadError",
  { method: Schema.String, cause: Schema.Defect() },
) {}

/** T4 fork: parses the monthly budget setting; empty or zero means none. */
export function parseCursorMonthlyBudget(value: string | undefined): number | undefined {
  const budget = Number(value?.trim() || "");
  return Number.isFinite(budget) && budget > 0 ? budget : undefined;
}

const calendarMonth = (nowMs: number) => {
  const start = DateTime.startOf(DateTime.makeUnsafe(nowMs), "month");
  return {
    billingCycleStart: DateTime.toEpochMillis(start),
    billingCycleEnd: DateTime.toEpochMillis(DateTime.add(start, { months: 1 })),
  };
};

const formatUsd = (value: number) =>
  `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** T4 fork: this cycle's spend against the user's budget, for plans with no usage percentage. */
export function cursorBudgetLimits(input: {
  readonly spentUsd: number;
  readonly budgetUsd: number;
  readonly response: typeof CursorUsageResponse.Type;
  readonly checkedAt: string;
}) {
  const end = Number(input.response.billingCycleEnd);
  const start = Number(input.response.billingCycleStart);
  const reset = DateTime.make(end);
  const resetsAt = end > 0 && Option.isSome(reset) ? DateTime.formatIso(reset.value) : undefined;
  const windowDurationMins = resetsAt && start > 0 ? Math.round((end - start) / 60_000) : 0;
  return makeUsageLimits({
    checkedAt: input.checkedAt,
    windows: [
      {
        id: "monthlyBudget",
        kind: "monthly",
        label: `Budget · ${formatUsd(input.spentUsd)} of ${formatUsd(input.budgetUsd)}`,
        usedPercent: clampPercent((input.spentUsd / input.budgetUsd) * 100),
        ...(resetsAt ? { resetsAt } : {}),
        ...(windowDurationMins > 0 ? { windowDurationMins } : {}),
      },
    ],
  });
}

export const readCursorUsageLimits = Effect.fn("readCursorUsageLimits")(function* (
  settings: Pick<CursorSettings, "apiEndpoint"> & { readonly monthlyBudgetUsd?: string },
  environment: NodeJS.ProcessEnv = process.env,
) {
  const checkedAt = DateTime.formatIso(yield* DateTime.now);
  return yield* Effect.gen(function* () {
    const endpoint = (
      settings.apiEndpoint?.trim() ||
      environment.CURSOR_API_ENDPOINT?.trim() ||
      DEFAULT_CURSOR_API_ENDPOINT
    ).replace(/\/$/, "");
    let token = environment.CURSOR_AUTH_TOKEN?.trim();
    const apiKey = environment.CURSOR_API_KEY?.trim();
    if (!token && apiKey) {
      if (endpoint !== DEFAULT_CURSOR_API_ENDPOINT) {
        return makeUnavailableUsageLimits({
          checkedAt,
          reason: "unsupported",
          message: "Grok Build usage for an API key requires the default Cursor endpoint.",
        });
      }
      token = yield* exchangeCursorApiKey(apiKey);
    }
    if (!token) return makeUnavailableUsageLimits({ checkedAt, reason: "unsupported" });
    const client = yield* HttpClient.HttpClient;
    const response = yield* client.execute(
      HttpClientRequest.post(`${endpoint}/aiserver.v1.DashboardService/GetCurrentPeriodUsage`).pipe(
        HttpClientRequest.bearerToken(token),
        HttpClientRequest.setHeaders({
          "connect-protocol-version": "1",
          "x-cursor-client-type": "cli",
        }),
        HttpClientRequest.bodyJsonUnsafe({}),
      ),
    );
    const body = yield* HttpClientResponse.schemaBodyJson(CursorUsageResponse)(
      yield* HttpClientResponse.filterStatusOk(response),
    );
    const limits = cursorUsageResponseToLimits(body, checkedAt);
    const budgetUsd = parseCursorMonthlyBudget(settings.monthlyBudgetUsd);
    if (limits.windows.length > 0 || budgetUsd === undefined) return limits;

    const dashboard = <A>(method: string, schema: Schema.Decoder<A>, payload: object) =>
      client
        .execute(
          HttpClientRequest.post(`${endpoint}/aiserver.v1.DashboardService/${method}`).pipe(
            HttpClientRequest.bearerToken(token),
            HttpClientRequest.setHeaders({
              "connect-protocol-version": "1",
              "x-cursor-client-type": "cli",
            }),
            HttpClientRequest.bodyJsonUnsafe(payload),
          ),
        )
        .pipe(
          Effect.flatMap(HttpClientResponse.filterStatusOk),
          Effect.flatMap((response) => response.json),
          Effect.flatMap(Schema.decodeUnknownEffect(schema)),
          Effect.mapError((cause) => new CursorBudgetReadError({ method, cause })),
        );
    const [teams, me] = yield* Effect.all(
      [dashboard("GetTeams", CursorTeams, {}), dashboard("GetMe", CursorMe, {})],
      { concurrency: 2 },
    );
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const teamIds = (teams.teams ?? []).map((team) => team.id);
    // Enterprise members get an empty cycle from GetCurrentPeriodUsage; their team carries it.
    const validCycle = (cycle: typeof CursorUsageResponse.Type) =>
      Number(cycle.billingCycleStart) > 0 &&
      Number(cycle.billingCycleEnd) > Number(cycle.billingCycleStart);
    const cycle = [body, ...(teams.teams ?? [])].find(validCycle) ?? calendarMonth(nowMs);
    const cycleStart = Number(cycle.billingCycleStart);
    const seen = new Set<string>();
    let spentCents = 0;
    // Team plans list a member's events under the team; personal plans under no team.
    for (const teamId of teamIds.length > 0 ? teamIds : [undefined]) {
      const pageSize = 500;
      for (let page = 1; page <= 40; page++) {
        const result = yield* dashboard("GetFilteredUsageEvents", CursorUsageEventsPage, {
          page,
          pageSize,
          startDate: String(Math.floor(cycleStart)),
          endDate: String(Math.ceil(nowMs)),
          ...(teamId === undefined ? {} : { teamId, userId: me.userId }),
        });
        const events = result.usageEventsDisplay ?? [];
        for (const event of events) {
          const key = event.usageEventId || `${teamId}:${event.timestamp}:${event.chargedCents}`;
          if (seen.has(key)) continue;
          seen.add(key);
          spentCents += event.chargedCents ?? 0;
        }
        if (events.length < pageSize) break;
      }
    }
    return cursorBudgetLimits({
      spentUsd: spentCents / 100,
      budgetUsd,
      response: cycle,
      checkedAt,
    });
  }).pipe(
    Effect.timeout("30 seconds"),
    Effect.orElseSucceed(() =>
      makeUnavailableUsageLimits({
        checkedAt,
        reason: "probeFailed",
        message: "Grok Build could not read usage limits.",
      }),
    ),
  );
});
