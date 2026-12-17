"use client";

import { createContext, useContext, useTransition, type ComponentProps } from "react";

const Pending = createContext(false);

export const useActionFormPending = () => useContext(Pending);

export function ActionForm({
  action,
  children,
  ...props
}: Omit<ComponentProps<"form">, "action" | "onSubmit"> & { action: (fd: FormData) => void }) {
  const [pending, startTransition] = useTransition();
  return (
    <Pending value={pending}>
      <form
        {...props}
        onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
          startTransition(() => action(fd));
        }}
      >
        {children}
      </form>
    </Pending>
  );
}
