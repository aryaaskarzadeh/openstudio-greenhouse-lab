import { HomeLayout } from "fumadocs-ui/layouts/home";
import { SkipLink } from "@/components/skip-link";
import { baseOptions } from "@/lib/layout.shared";

export default function Layout({ children }: { children: React.ReactNode }) {
  const base = baseOptions("en");

  return (
    <>
      <SkipLink lang="en" target="main-content" />
      <HomeLayout {...base} nav={{ ...base.nav, transparentMode: "top" }}>
        {children}
      </HomeLayout>
    </>
  );
}
