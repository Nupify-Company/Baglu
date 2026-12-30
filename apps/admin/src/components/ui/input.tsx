import type { ComponentPropsWithoutRef, ReactNode } from "react";

export type InputProps = ComponentPropsWithoutRef<"input"> & {
  id: string;
  label?: string;
  error?: string;
  description?: string;
  endAction?: ReactNode;
};

export function Input({
  id,
  label,
  error,
  description,
  endAction,
  className,
  type = "text",
  required,
  "aria-describedby": ariaDescribedBy,
  "aria-invalid": ariaInvalid,
  ...props
}: InputProps) {
  const hasError = Boolean(error);

  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;

  const describedBy = [
    ariaDescribedBy,
    description ? descriptionId : undefined,
    hasError ? errorId : undefined,
  ]
    .filter(Boolean)
    .join(" ") || undefined;

  const classes = [
    "w-full min-w-0 min-h-[42px]",
    "rounded-admin-md border",
    "bg-admin-surface text-admin-text",
    endAction ? "pl-[10px] pr-12 py-[9px]" : "px-[10px] py-[9px]",
    "text-base sm:text-sm font-normal",
    "placeholder:text-admin-text-secondary",
    "transition-colors duration-150",
    "disabled:cursor-not-allowed disabled:opacity-50",
    hasError
      ? "border-admin-danger"
      : "border-admin-field-border enabled:hover:border-admin-primary focus-visible:border-admin-primary",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="grid min-w-0 content-start gap-[5px]">
      {label && (
        <label
          htmlFor={id}
          className="text-sm font-semibold"
        >
          {label}

          {required && (
            <span
              className="ml-1 text-admin-danger"
              aria-hidden="true"
            >
              *
            </span>
          )}
        </label>
      )}

      <div className="relative min-w-0">
        <input
          {...props}
          id={id}
          type={type}
          required={required}
          className={classes}
          aria-invalid={hasError ? true : ariaInvalid}
          aria-describedby={describedBy}
        />
        {endAction && (
          <div className="absolute inset-y-0 right-1 flex items-center">
            {endAction}
          </div>
        )}
      </div>

      {description && (
        <p
          id={descriptionId}
          className="text-xs text-admin-text-secondary"
        >
          {description}
        </p>
      )}

      {hasError && (
        <p
          id={errorId}
          className="text-xs text-admin-danger"
        >
          {error}
        </p>
      )}
    </div>
  );
}
