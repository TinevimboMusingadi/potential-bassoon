"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type * as React from "react";
import { cn } from "@/lib/utils";

export const Sheet = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;

/** Glass side/bottom sheet (glass is allowed on sheets and the agent dock only, §2.4). */
export function SheetContent({
  side = "right",
  title,
  className,
  children,
}: {
  side?: "right" | "bottom";
  title: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="sheet-overlay fixed inset-0 z-50 bg-[var(--scrim)]" />
      <Dialog.Content
        className={cn(
          "glass fixed z-50 flex flex-col border-border outline-none",
          side === "right" && "sheet-right inset-y-0 right-0 w-[min(88vw,360px)] border-l",
          side === "bottom" && "sheet-bottom inset-x-0 bottom-0 max-h-[85vh] rounded-t-[20px] border-t",
          className,
        )}
      >
        <div className="flex items-center justify-between px-6 pb-2 pt-5">
          <Dialog.Title className="eyebrow">{title}</Dialog.Title>
          <Dialog.Close className="-mr-2 inline-flex size-9 items-center justify-center rounded-full text-fg hover:bg-surface-2">
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </Dialog.Close>
        </div>
        <Dialog.Description className="sr-only">{title}</Dialog.Description>
        {children}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
