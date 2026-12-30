"use client";

import {
  useEffect,
  useId,
  useRef,
  type ReactNode,
} from "react";

export type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
};

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;

    if (!dialog) {
      return;
    }

    if (open && !dialog.open) {
      dialog.showModal();
    }

    if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={
        description ? descriptionId : undefined
      }
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClose={() => {
        if (!dialogRef.current?.open) {
          onOpenChange(false);
        }
      }}
      className={[
        "fixed inset-0 m-auto",
        "w-[calc(100%-32px)] max-w-md",
        "max-h-[calc(100dvh-32px)] overflow-y-auto",
        "rounded-admin-xl",
        "border border-admin-border",
        "bg-admin-surface text-admin-text",
        "p-6 shadow-xl",
        "backdrop:bg-admin-primary-dark/50",
      ].join(" ")}
    >
      <div className="space-y-2">
        <h2
          id={titleId}
          className="text-xl font-semibold tracking-tight"
        >
          {title}
        </h2>

        {description && (
          <p
            id={descriptionId}
            className="text-sm leading-relaxed text-admin-text-secondary"
          >
            {description}
          </p>
        )}
      </div>

      {children && (
        <div className="mt-4">
          {children}
        </div>
      )}

      {footer && (
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          {footer}
        </div>
      )}
    </dialog>
  );
}
