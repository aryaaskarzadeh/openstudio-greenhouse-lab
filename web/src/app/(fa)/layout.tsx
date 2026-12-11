import "../global.css";
import type { Metadata, Viewport } from "next";
import { RootShell } from "@/components/root-shell";
import { rootMetadata } from "@/lib/metadata";

export const metadata: Metadata = rootMetadata("fa");

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <RootShell lang="fa">{children}</RootShell>;
}
