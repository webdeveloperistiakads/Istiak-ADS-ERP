import { http } from "./http/fetcher";

export interface TaskOptimizationInput {
  title: string;
  note?: string;
  client?: string;
  priority?: "low" | "medium" | "high";
  bucket?: "today" | "upcoming";
  due?: string;
}

export interface TaskOptimizationResult {
  title: string;
  client: string;
  note: string;
  priority: "low" | "medium" | "high";
  bucket: "today" | "upcoming";
  suggestedDays: number;
  recommendedDue: string;
  explanation: string;
}

export interface MeetingOptimizationInput {
  title: string;
  note?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
}

export interface MeetingOptimizationResult {
  title: string;
  note: string;
  suggestedDurationMinutes: number;
  explanation: string;
}

export async function optimizeTaskWithIris(input: TaskOptimizationInput): Promise<TaskOptimizationResult> {
  return http.post<TaskOptimizationResult>("/assistant/tasks/optimize", input);
}

export async function optimizeMeetingWithIris(input: MeetingOptimizationInput): Promise<MeetingOptimizationResult> {
  return http.post<MeetingOptimizationResult>("/assistant/meetings/optimize", input);
}
