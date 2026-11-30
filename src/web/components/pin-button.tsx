"use client";

import { PinIcon, PinOffIcon } from "lucide-react";
import { togglePinAction } from "@/modules/notices/notices.actions";
import { ActionForm } from "@/web/components/action-form";
import { SubmitButton } from "@/web/components/submit-button";

/** Pins/unpins a notice for the whole organization. `compact` renders an icon-only button for lists. */
export function PinButton({ noticeId, pinned, compact = false, className }: { noticeId: string; pinned: boolean; compact?: boolean; className?: string }) {
  const label = pinned ? "Desafixar" : "Fixar";
  const Icon = pinned ? PinOffIcon : PinIcon;
  return (
    <ActionForm action={togglePinAction} className={className}>
      <input type="hidden" name="noticeId" value={noticeId} />
      <input type="hidden" name="pin" value={pinned ? "0" : "1"} />
      {compact ? (
        <SubmitButton variant={pinned ? "secondary" : "ghost"} size="icon-sm" aria-label={label} title={label} aria-pressed={pinned}>
          <Icon />
        </SubmitButton>
      ) : (
        <SubmitButton variant="outline" size="sm" aria-pressed={pinned}>
          <Icon />
          {label}
        </SubmitButton>
      )}
    </ActionForm>
  );
}
