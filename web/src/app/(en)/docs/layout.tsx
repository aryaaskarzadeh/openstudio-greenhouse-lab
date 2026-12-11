import { DocsLayout } from "fumadocs-ui/layouts/spacious";
import { baseOptions } from "@/lib/layout.shared";
import { source } from "@/lib/source";

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <DocsLayout {...baseOptions("en")} tree={source.getPageTree("en")}>
      {children}
    </DocsLayout>
  );
}
