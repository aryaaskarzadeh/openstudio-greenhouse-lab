import type { Metadata } from "next";
import { HomePage } from "@/components/home/home-page";
import { pageMetadata } from "@/lib/metadata";

export const metadata: Metadata = pageMetadata("en", "/");

export default function Page() {
  return <HomePage lang="en" />;
}
