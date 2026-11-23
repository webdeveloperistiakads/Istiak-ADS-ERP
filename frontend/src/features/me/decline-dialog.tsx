"use client";

import * as React from "react";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import type { WorkTask } from "@/lib/api/work-types";

interface DeclineDialogProps {
  task: WorkTask | null;
  partnerName?: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (reason: string, faceToFaceConfirmed: boolean) => void;
}

export function DeclineDialog({
  task,
  partnerName,
  isSubmitting = false,
  onClose,
  onConfirm,
}: DeclineDialogProps) {
  const [reason, setReason] = React.useState("");
  const [f2f, setF2f] = React.useState(false);

  if (!task) return null;

  const targetName =
    partnerName ||
    task.assignedBy ||
    (task.employeeId ? `employee (${task.employeeId})` : "the other party");
  const validReason = reason.trim().length >= 10;
  const canSubmit = validReason && f2f && !isSubmitting;

  return (
    <Dialog open={true} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title="Decline Task"
        description={`Decline "${task.title}". This requires a face-to-face discussion.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSubmit) {
              onConfirm(reason.trim(), f2f);
            }
          }}
        >
          <div>
            <label htmlFor="decline-reason" className="mb-1.5 block text-xs font-medium text-white/90">
              Reason for declining <span className="text-danger-text">*</span> (min 10 characters)
            </label>
            <Textarea
              id="decline-reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this task cannot be completed as planned..."
              className="w-full text-xs"
            />
            <div className="mt-1 flex justify-between text-[11px] text-muted">
              <span>{reason.trim().length}/10 minimum characters</span>
              {reason.trim().length > 0 && !validReason && (
                <span className="text-danger-text">At least 10 characters required</span>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
            <label className="flex items-start gap-2.5 cursor-pointer text-xs text-white/90">
              <input
                type="checkbox"
                required
                checked={f2f}
                onChange={(e) => setF2f(e.target.checked)}
                className="mt-0.5 size-4 rounded border-white/20 bg-navy text-sky focus:ring-sky/40"
              />
              <span>
                I have discussed this face-to-face with <strong className="text-white">{targetName}</strong>.
              </span>
            </label>
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!canSubmit}
              className="bg-danger text-white hover:bg-danger/80 disabled:opacity-40"
            >
              {isSubmitting ? "Declining…" : "Confirm Decline"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
