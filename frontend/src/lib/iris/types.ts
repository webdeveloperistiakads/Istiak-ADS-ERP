import type { UserRole } from "@/types";

export type IrisRole = "user" | "assistant";

export interface IrisAttachment {
  id: string;
  kind: "image" | "video";
  mimeType: string;
  name: string;
  sizeBytes: number;
  durationSeconds?: number | null;
  url: string;
  analysisStatus: "pending" | "analyzing" | "ready" | "failed";
  analysisError?: string;
}

export interface IrisCapabilities {
  images: boolean;
  videos: boolean;
  maxImageMb: number;
  maxVideoMb: number;
  maxVideoSeconds: number;
  maxAttachments: number;
  /** green: main model OK, amber: running on the backup, red: nothing reachable. */
  aiStatus?: "green" | "amber" | "red";
}

export interface IrisMessage {
  id: string;
  role: IrisRole;
  content: string;
  attachments?: IrisAttachment[];
  createdAt?: string;
  /** True while tokens are still arriving. */
  streaming?: boolean;
  /** What Istiak AI is doing before the answer starts, e.g. "Checking attendance…". */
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
  /** True once a task drafted in this chat was confirmed. */
  taskCreated?: boolean;
}

export interface IrisConversation extends IrisConversationSummary {
  messages: IrisMessage[];
}

export interface IrisStreamEvent {
  delta?: string;
  /** A progress line while Istiak AI thinks or looks data up; not part of the answer. */
  status?: string;
  done?: boolean;
  conversationId?: string;
  messageId?: number;
  text?: string;
}

export interface IrisSendInput {
  /** A voice note: the recording itself, sent instead of typed text. */
  audio?: Blob;
  role: UserRole;
  message: string;
  attachmentIds?: string[];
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

export interface IrisDraftAssignee {
  id: string | number;
  name: string;
  code?: string;
  department?: string;
  avatarTone?: string;
}

export interface IrisUnresolvedMention {
  text: string;
  candidates: IrisDraftAssignee[];
}

export interface IrisTaskDraftItem {
  index: number;
  originalText?: string;
  improvedTitle: string;
  improvedDescription: string;
  estimatedMinutes: number;
  estimateReason?: string;
  priority: "low" | "medium" | "high";
  priorityReason?: string;
  /** ISO timestamp with the Asia/Dhaka offset, or null when there is no assignee to suggest for. */
  dueAt?: string | null;
  dueLabel?: string;
  deadlineSource?: "stated" | "suggested" | "none";
  deadlineText?: string;
  deadlineNote?: string;
  assignees: IrisDraftAssignee[];
  unresolvedMentions?: IrisUnresolvedMention[];
  status?: "open" | "confirmed" | "discarded";
  createdTaskId?: string;
}

export interface IrisRefusedItem {
  text: string;
  reason: string;
}

export interface IrisTaskDraftBatchPayload {
  type: "task_drafts";
  message: string;
  draftBatchId: string;
  drafts: IrisTaskDraftItem[];
  refused: IrisRefusedItem[];
}

export interface ConfirmTaskDraftsInput {
  batchId: string;
  drafts: Array<{
    index: number;
    title: string;
    description: string;
    estimatedMinutes: number;
    priority: "low" | "medium" | "high";
    assigneeIds: Array<string | number>;
    dueAt?: string | null;
  }>;
}

export interface DiscardTaskDraftsInput {
  batchId: string;
  index?: number;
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
  getCapabilities?(): Promise<IrisCapabilities>;
  uploadAttachment?(file: File, onProgress?: (percent: number) => void): Promise<IrisAttachment>;
  getTaskDraftBatch?(id: string): Promise<IrisTaskDraftBatchPayload | null>;
  confirmTaskDrafts?(input: ConfirmTaskDraftsInput): Promise<{ createdTasks: unknown[] }>;
  discardTaskDrafts?(input: DiscardTaskDraftsInput): Promise<{ ok: boolean }>;
}
