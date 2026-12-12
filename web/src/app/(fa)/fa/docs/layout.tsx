import { DocsLayout } from "fumadocs-ui/layouts/spacious";
import { SkipLink } from "@/components/skip-link";
import { baseOptions } from "@/lib/layout.shared";
import { source } from "@/lib/source";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SkipLink lang="fa" target="nd-page" />
      <DocsLayout {...baseOptions("fa")} tree={source.getPageTree("fa")}>
        {children}
      </DocsLayout>
    </>
  );
}
