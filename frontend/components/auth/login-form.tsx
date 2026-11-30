"use client";

import { CircleAlertIcon } from "lucide-react";
import { useActionState } from "react";
import { describedBy, Field } from "@/components/admin/field";
import { useFieldIds } from "@/components/admin/use-field-ids";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { loginAction, type LoginState } from "@/features/auth/actions";

const INITIAL_STATE: LoginState = { status: "idle" };

export function LoginForm({ next }: { next: string }) {
  const [state, dispatch, pending] = useActionState(loginAction, INITIAL_STATE);
  const emailError = state.fieldErrors?.email;
  const passwordError = state.fieldErrors?.password;
  const fid = useFieldIds("login");

  return (
    <form action={dispatch} className="grid gap-4">
      <input type="hidden" name="next" value={next} />
      {state.message ? (
        <Alert variant="destructive">
          <CircleAlertIcon aria-hidden />
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}
      <Field id={fid("email")} label="Email" error={emailError}>
        <Input
          id={fid("email")}
          name="email"
          type="email"
          autoComplete="username"
          required
          defaultValue={state.email}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={describedBy(fid("email"), { error: emailError })}
        />
      </Field>
      <Field id={fid("password")} label="Password" error={passwordError}>
        <Input
          id={fid("password")}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={describedBy(fid("password"), { error: passwordError })}
        />
      </Field>
      <Button type="submit" size="lg" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
