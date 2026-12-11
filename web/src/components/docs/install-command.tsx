import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { installCommand } from "@/lib/shared";

/**
 * The installer command on this deployment's origin, optionally with
 * arguments (`check`, `--dry-run`). The origin follows
 * `GREENHOUSE_LAB_SITE_URL`, so the docs stay right after a domain move.
 */
export function InstallCommand({ args }: { args?: string }) {
  const code = args ? `${installCommand()} ${args}` : installCommand();
  return (
    <div dir="ltr">
      <ServerCodeBlock code={code} lang="bash" />
    </div>
  );
}
