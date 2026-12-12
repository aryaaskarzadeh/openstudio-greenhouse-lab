import type { ReactNode } from "react";

/** Keeps a signed number or a value with a unit in left-to-right order inside Persian text, for example `<Ltr>+60.1</Ltr>`. */
export function Ltr({ children }: { children: ReactNode }) {
  return <bdi dir="ltr">{children}</bdi>;
}
