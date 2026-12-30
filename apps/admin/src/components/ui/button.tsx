import type { ComponentPropsWithoutRef } from "react";

type ButtonVariant = "primary" | "secondary" | "danger";

type ButtonSize = "default" | "compact";

export type ButtonProps = ComponentPropsWithoutRef<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

const baseStyles = [
  "inline-flex items-center justify-center gap-2",
  "rounded-admin-md border",
  "text-sm font-semibold leading-tight",
  "text-center",
  "transition-colors duration-150",
  "disabled:cursor-default disabled:opacity-45",
].join(" ");

const variantStyles: Record<ButtonVariant, string> = {
  primary: [
    "bg-admin-primary text-admin-surface",
    "border-admin-primary shadow-admin-sm",
    "enabled:hover:bg-admin-primary-hover",
    "enabled:hover:border-admin-primary-hover",
  ].join(" "),

  secondary: [
    "bg-admin-surface text-admin-primary",
    "border-admin-border",
    "enabled:hover:bg-admin-primary-tint",
    "enabled:hover:text-admin-primary-hover",
  ].join(" "),

  danger: [
    "bg-[#faf0f0] text-admin-danger",
    "border-[#efd5d5]",
    "enabled:hover:bg-[#f4dddd]",
  ].join(" "),
};

const sizeStyles: Record<ButtonSize, string> = {
  default: "min-h-[42px] px-[13px] py-[9px]",
  compact: "min-h-[36px] px-[10px] py-[7px]",
};

export function Button({
  variant = "secondary",
  size = "default",
  type = "button",
  className,
  children,
  ...props
}: ButtonProps) {
  const classes = [
    baseStyles,
    variantStyles[variant],
    sizeStyles[size],
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      {...props}
      type={type}
      className={classes}
    >
      {children}
    </button>
  );
}
