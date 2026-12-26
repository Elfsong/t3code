import type { MessageId } from "@t3tools/contracts/baseSchemas";
import { create } from "zustand";

/** T4: the sent message being rewritten in place, from its edit pencil. One at a time. */
export const useInlineMessageEdit = create<{
  readonly messageId: MessageId | null;
  readonly open: (messageId: MessageId) => void;
  readonly close: () => void;
}>((set) => ({
  messageId: null,
  open: (messageId) => set({ messageId }),
  close: () => set({ messageId: null }),
}));
