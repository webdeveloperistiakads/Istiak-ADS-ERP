import type { UserRole } from "@/types";

export type IrisRole = "user" | "assistant";

export interface IrisMessage {
  id: string;
  role: IrisRole;
  content: string;
  createdAt?: string;
  /** True while tokens are still arriving. */
  streaming?: boolean;
  /** What Iris is doing before the answer starts, e.g. "Checking attendance…". */
  status?: string;
}

export interface IrisConversationSummary {
  id: string;
  title: string;
  pinned?: boolean;
  pinnedAt?: string | null;
  preview?: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessage: string;
}

export interface IrisConversation extends IrisConversationSummary {
  messages: IrisMessage[];
}

export interface IrisStreamEvent {
  delta?: string;
  /** A progress line while Iris thinks or looks data up; not part of the answer. */
  status?: string;
  done?: boolean;
  conversationId?: string;
  messageId?: number;
  text?: string;
}

export interface IrisSendInput {
  role: UserRole;
  message: string;
  conversationId?: string;
  onToken: (token: string) => void;
  onStatus?: (status: string) => void;
  signal?: AbortSignal;
  onConversation?: (id: string) => void;
}

export interface IrisSendResult {
  conversationId: string;
  text: string;
  messageId?: number;
}

export interface IrisClient {
  listConversations(): Promise<IrisConversationSummary[]>;
  getConversation(id: string): Promise<IrisConversation | null>;
  deleteConversation(id: string): Promise<void>;
  updateConversation(
    id: string,
    patch: { title?: string; pinned?: boolean },
  ): Promise<IrisConversationSummary>;
  sendMessage(input: IrisSendInput): Promise<IrisSendResult>;
}
