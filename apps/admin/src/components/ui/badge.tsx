import type { ComponentPropsWithoutRef } from "react";

type BadgeVariant =
  | "default"
  | "success"
  | "warning"
  | "danger";

export type BadgeProps = ComponentPropsWithoutRef<"span"> & {
  variant?: BadgeVariant;
};

const baseStyles = [
  "inline-flex items-center gap-1",
  "rounded-full",
  "px-2 py-1",
  "text-[0.79rem] font-semibold",
  "whitespace-nowrap",
].join(" ");

const variantStyles: Record<BadgeVariant, string> = {
  default: "bg-admin-background text-admin-text",

  success: [
    "bg-admin-success-background",
    "text-admin-success",
  ].join(" "),

  warning: [
    "bg-admin-warning-background",
    "text-admin-warning",
  ].join(" "),

  danger: [
    "bg-admin-critical-background",
    "text-admin-critical",
  ].join(" "),
};

export function Badge({
  variant = "default",
  className,
  children,
  ...props
}: BadgeProps) {
  const classes = [
    baseStyles,
    variantStyles[variant],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span {...props} className={classes}>
      {children}
    </span>
  );
}
