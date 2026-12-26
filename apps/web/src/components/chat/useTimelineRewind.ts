import { useMessages, msg } from "gt-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import type { EnvironmentThreadShell, ThreadStructure } from "@t3tools/client-runtime/state/shell";
import type { ComposerThreadTarget } from "../../composerDraftStore";
import type { ComposerHandleRef } from "../../composerHandleContext";
import { useStableCallback } from "../../hooks/useStableCallback";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId, MessageId, ThreadId, RunId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { useNavigate, useRouter } from "@tanstack/react-router";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { readLocalApi } from "../../localApi";
import { findRevertCheckpoint } from "@t3tools/client-runtime/state/thread-checkpoints";
import { type ChatMessage } from "../../types";
import { newThreadId } from "~/lib/utils";
import { buildThreadRouteParams } from "../../threadRoutes";
import { composerDraftHasUserContent, useComposerDraftStore } from "../../composerDraftStore";
import { threadEnvironment } from "../../state/threads";
import { waitForThreadShell } from "../../state/entities";
import { openRevertConfirm } from "./ChatOverlayHosts";
import { assetEnvironment } from "../../state/assets";
import { readEnvironmentScope } from "../../state/session";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { useAtomQueryRunner } from "../../state/use-atom-query-runner";
import { rewindToMessage } from "./chatViewSend";
import { splitPromptWords } from "@t3tools/client-runtime/composer-editor/inline-context-references";
import { makeThreadErrorSetter } from "../ChatView.logic";
interface TimelineRewindInput {
  readonly environmentId: EnvironmentId;
  readonly routeThreadRef: ScopedThreadRef;
  readonly routeThreadKey: string;
  readonly currentRouteThreadKeyRef: { readonly current: string | null };
  readonly serverProjection: Pick<ThreadStructure, "checkpoints" | "checkpointScopes"> | null;
  readonly activeThread: EnvironmentThreadShell | undefined;
  readonly timelineMessages: ReadonlyArray<ChatMessage>;
  readonly isSendBusy: boolean;
  readonly isRevertingCheckpoint: boolean;
  readonly supportsConversationRollback: boolean;
  readonly activeEnvironmentUnavailable: boolean;
  readonly activeEnvironmentUnavailableLabel: string | null;
  readonly promptRef: { current: string };
  readonly composerRef: ComposerHandleRef;
  readonly composerDraftTarget: ComposerThreadTarget;
  readonly setThreadError: ReturnType<typeof makeThreadErrorSetter>;
  /** Sends what the composer holds, as its send button does. */
  readonly sendComposer: () => void;
}

/**
 * Going back in a thread's timeline: reverting to an earlier turn (restoring that message into
 * the composer) and forking a new thread from a run.
 */
export function useTimelineRewind(input: TimelineRewindInput) {
  const m = useMessages();
  const {
    environmentId,
    routeThreadRef,
    routeThreadKey,
    currentRouteThreadKeyRef,
    serverProjection,
    activeThread,
    timelineMessages,
    isSendBusy,
    isRevertingCheckpoint,
    supportsConversationRollback,
    activeEnvironmentUnavailable,
    activeEnvironmentUnavailableLabel,
    promptRef,
    composerRef,
    composerDraftTarget,
    setThreadError,
    sendComposer,
  } = input;
  const navigate = useNavigate();
  const router = useRouter();
  const createAttachmentAssetUrl = useAtomQueryRunner(assetEnvironment.createUrl, {
    reportFailure: false,
    refresh: true,
  });

  const interruptThreadTurn = useOrchestrationCommand(threadEnvironment.interruptTurn, {
    reportFailure: false,
  });
  const revertThreadCheckpoint = useOrchestrationCommand(threadEnvironment.revertCheckpoint, {
    reportFailure: false,
  });
  const forkThreadFromRun = useAtomCommand(threadEnvironment.forkFromRun, {
    reportFailure: false,
  });

  // T4: an edit made in the bubble is sent from the composer, with the attachments the recall
  // puts back there, so the composer must be empty.
  const composerHoldsDraft = (threadId: ThreadId) => {
    const holdsDraft = composerDraftHasUserContent(
      useComposerDraftStore.getState().getComposerDraft(composerDraftTarget),
    );
    if (holdsDraft) {
      setThreadError(
        threadId,
        m(msg("Send or clear the message box first, then edit this message again.")),
      );
    }
    return holdsDraft;
  };
  // T4: the recalled message waits in the composer, unless the bubble already rewrote its words;
  // then they replace the recalled ones and the message is sent.
  const finishRecall = (recalledPrompt: string, editedText: string | undefined) => {
    const parts = editedText === undefined ? null : splitPromptWords(recalledPrompt);
    const nextPrompt = parts ? `${parts.lead}${editedText}${parts.trail}` : recalledPrompt;
    if (parts) useComposerDraftStore.getState().setPrompt(composerDraftTarget, nextPrompt);
    if (currentRouteThreadKeyRef.current !== routeThreadKey) return;
    promptRef.current = nextPrompt;
    composerRef.current?.resetCursorState({ prompt: nextPrompt, cursor: nextPrompt.length });
    requestAnimationFrame(() => {
      if (currentRouteThreadKeyRef.current !== routeThreadKey) return;
      if (!parts) {
        composerRef.current?.focusAtEnd();
        return;
      }
      // A second frame lets the composer commit the restored draft that the send reads.
      requestAnimationFrame(() => {
        if (currentRouteThreadKeyRef.current === routeThreadKey) sendComposer();
      });
    });
  };
  const onRevertToTurnCount = async (
    turnCount: number,
    messageId: MessageId,
    restoreFiles?: boolean,
    editedText?: string,
  ) => {
    const localApi = readLocalApi();
    if (
      !localApi ||
      !activeThread ||
      isRevertingCheckpoint ||
      !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)
    )
      return;
    const message = timelineMessages.find((message) => message.id === messageId);
    if (!message || message.role !== "user") return;

    if (!supportsConversationRollback) {
      setThreadError(
        activeThread.id,
        m(
          msg(
            "This provider does not support reverting conversation history. Start a new thread instead.",
          ),
        ),
      );
      return;
    }
    if (activeEnvironmentUnavailable && activeEnvironmentUnavailableLabel) {
      setThreadError(
        activeThread.id,
        m(
          msg`Reconnect ${{ environment: activeEnvironmentUnavailableLabel }} before reverting checkpoints.`,
        ),
      );
      return;
    }
    if (isSendBusy) {
      setThreadError(
        activeThread.id,
        m(msg("Wait for the current message to finish sending before rewinding.")),
      );
      return;
    }
    if (editedText !== undefined && composerHoldsDraft(activeThread.id)) return;
    // Outside its own worktree a thread can only rewind the chat, so there is nothing to ask.
    if (restoreFiles === undefined && activeThread.worktreePath !== null) {
      openRevertConfirm(routeThreadKey, {
        turnCount,
        messageId,
        ...(editedText === undefined ? {} : { editedText }),
      });
      return;
    }

    useComposerDraftStore.setState((store) => ({
      rewindingThreadKeys: new Set(store.rewindingThreadKeys).add(routeThreadKey),
    }));
    setThreadError(activeThread.id, null);
    const rewind = await rewindToMessage({
      message,
      environmentId,
      routeThreadRef,
      threadId: activeThread.id,
      turnCount,
      restoreFiles: restoreFiles ?? false,
      // Keep the live checkpoint identity when command context refetches a bounded window.
      checkpoint: findRevertCheckpoint(serverProjection, turnCount),
      draftTarget: composerDraftTarget,
      composerHasPendingAttachments: composerRef.current?.hasPendingAttachments() === true,
      createAssetUrl: createAttachmentAssetUrl,
      interruptThreadTurn,
      revertThreadCheckpoint,
    });
    useComposerDraftStore.setState((store) => {
      const remaining = new Set(store.rewindingThreadKeys);
      remaining.delete(routeThreadKey);
      return { rewindingThreadKeys: remaining };
    });
    if (rewind.error !== null) {
      setThreadError(activeThread.id, rewind.error);
      return;
    }
    finishRecall(rewind.prompt, editedText);
  };
  const onRevertToTurnCountStable = useStableCallback(onRevertToTurnCount);
  // T4: a turn that failed before the provider started has nothing to rewind; its message
  // only goes back into the composer, to be changed and sent again.
  const onEditFailedMessage = async (messageId: MessageId, editedText?: string) => {
    if (!activeThread || !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope))
      return;
    const message = timelineMessages.find((message) => message.id === messageId);
    if (!message || message.role !== "user") return;
    if (editedText !== undefined && composerHoldsDraft(activeThread.id)) return;
    const recalled = await rewindToMessage({
      message,
      environmentId,
      routeThreadRef,
      threadId: activeThread.id,
      turnCount: 0,
      restoreFiles: false,
      checkpoint: undefined,
      draftTarget: composerDraftTarget,
      composerHasPendingAttachments: composerRef.current?.hasPendingAttachments() === true,
      createAssetUrl: createAttachmentAssetUrl,
    });
    if (recalled.error !== null) {
      setThreadError(activeThread.id, recalled.error);
      return;
    }
    finishRecall(recalled.prompt, editedText);
  };
  const onEditFailedMessageStable = useStableCallback(
    (messageId: MessageId, editedText?: string) => {
      void onEditFailedMessage(messageId, editedText);
    },
  );
  const onConfirmRevert = (
    turnCount: number,
    messageId: MessageId,
    restoreFiles: boolean,
    editedText?: string,
  ) => {
    void onRevertToTurnCount(turnCount, messageId, restoreFiles, editedText);
  };
  const onConfirmRevertStable = useStableCallback(onConfirmRevert);

  const onForkFromRun = async (input: {
    readonly sourceThreadId: ThreadId;
    readonly runId: RunId;
  }) => {
    if (!activeThread || activeEnvironmentUnavailable) return;
    const sourcePathname = (router.state.resolvedLocation ?? router.state.location).pathname;
    const targetThreadId = newThreadId();
    const targetThreadRef = scopeThreadRef(environmentId, targetThreadId);
    const result = await forkThreadFromRun({
      environmentId,
      input: {
        sourceThreadId: input.sourceThreadId,
        targetThreadId,
        runId: input.runId,
        title: m(msg`${{ title: activeThread.title }} fork`),
      },
    });
    if (result._tag === "Failure") {
      if (!isAtomCommandInterrupted(result)) {
        const error = squashAtomCommandFailure(result);
        setThreadError(
          activeThread.id,
          thrownErrorMessage(error, m) ?? m(msg("Failed to fork this response.")),
        );
      }
      return;
    }
    const targetThreadReady = await waitForThreadShell(targetThreadRef);
    if (!targetThreadReady) {
      setThreadError(
        activeThread.id,
        m(
          msg(
            "The fork was created, but its thread data did not reach this client. Reconnect and try opening it from the sidebar.",
          ),
        ),
      );
      return;
    }
    // The source is the chat on screen; latestLocation also holds a pending navigation away from it.
    if (router.latestLocation.pathname !== sourcePathname) return;
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(targetThreadRef),
    });
  };
  const onForkFromRunStable = useStableCallback(onForkFromRun);
  const onRevertTimelineTurn = (
    targetTurnCount: number,
    messageId: MessageId,
    editedText?: string,
  ) => {
    void onRevertToTurnCountStable(targetTurnCount, messageId, undefined, editedText);
  };
  const onRevertTimelineTurnStable = useStableCallback(onRevertTimelineTurn);
  return {
    onConfirmRevertStable,
    onForkFromRunStable,
    onRevertTimelineTurnStable,
    onEditFailedMessageStable,
  };
}
