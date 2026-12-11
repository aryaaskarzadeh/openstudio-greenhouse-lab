import type { Metadata } from "next";
import { HomePage } from "@/components/home/home-page";
import { alternates } from "@/lib/metadata";

export const metadata: Metadata = {
  alternates: alternates("en", "/"),
};

export default function Page() {
  return <HomePage lang="en" />;
}
