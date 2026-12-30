import type { ComponentPropsWithoutRef } from "react";

export function Card({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      {...props}
      className={[
        "min-w-0 rounded-admin-xl",
        "border border-admin-border",
        "bg-admin-surface shadow-admin-md",
        className,
      ].filter(Boolean).join(" ")}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      {...props}
      className={[
        "flex flex-col gap-1",
        "px-[18px] pt-4",
        className,
      ].filter(Boolean).join(" ")}
    />
  );
}

export function CardTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<"h2">) {
  return (
    <h2
      {...props}
      className={[
        "text-xl font-semibold tracking-tight",
        "text-admin-primary-dark",
        className,
      ].filter(Boolean).join(" ")}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<"p">) {
  return (
    <p
      {...props}
      className={[
        "text-sm text-admin-text-secondary",
        className,
      ].filter(Boolean).join(" ")}
    />
  );
}

export function CardContent({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      {...props}
      className={[
        "px-[18px] py-4",
        className,
      ].filter(Boolean).join(" ")}
    />
  );
}

export function CardFooter({
  className,
  ...props
}: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      {...props}
      className={[
        "flex flex-wrap items-center gap-2",
        "px-[18px] pb-4",
        className,
      ].filter(Boolean).join(" ")}
    />
  );
}
