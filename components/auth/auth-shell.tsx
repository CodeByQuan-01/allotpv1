import Link from "next/link";
import type { ReactNode } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

/**
 * Shared centered layout for auth screens (sign-up, sign-in, password flows).
 * Server component — pages pass the Turnstile site key down to client forms.
 */
export function AuthShell({
  title,
  description,
  footer,
  children,
}: {
  title: string;
  description?: string;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-8 bg-muted/40 px-4 py-12 font-sans">
      <Link href="/" className="flex items-center gap-2" aria-label="AllOTP home">
        <svg
          viewBox="0 0 64 64"
          fill="currentColor"
          className="shrink-0 size-8"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M14.76 35.04 L24.95 12.2 L30.96 30.71 L29.02 35.04Z M11.47 42.4 L14.06 36.6 L28.32 36.6 L25.73 42.4Z M6.24 54.08 L10.77 43.96 L25.03 43.96 L20.5 54.08Z M26 9.92 L38 9.92 L57.76 54.08 L43.5 54.08 L38.27 42.4 L27.53 42.4 L30.12 36.6 L35.68 36.6 L32 28.38Z" />
        </svg>
        <span className="font-sans font-bold text-lg tracking-tight">AllOTP</span>
      </Link>

      <Card className="w-full max-w-sm [--card-spacing:--spacing(5)]">
        <CardHeader>
          <CardTitle className="font-sans text-base">{title}</CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>

      {footer && (
        <p className="text-center text-xs text-muted-foreground">{footer}</p>
      )}
    </div>
  );
}

/** Destructive inline error message used across auth forms. */
export function AuthError({ message }: { message: string }) {
  return (
    <p role="alert" className="text-xs text-destructive">
      {message}
    </p>
  );
}

/** Muted helper text + link row (e.g. "Forgot password?"). */
export function AuthLinks({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      {children}
    </div>
  );
}