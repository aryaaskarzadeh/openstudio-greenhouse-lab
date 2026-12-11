import type { Metadata } from "next";
import { DocsPageView, docsMetadata, docsStaticParams } from "@/components/docs/docs-page";

type Props = { params: Promise<{ slug?: string[] }> };

export default async function Page({ params }: Props) {
  const { slug } = await params;
  return <DocsPageView lang="en" slug={slug} />;
}

export function generateStaticParams() {
  return docsStaticParams("en");
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return docsMetadata("en", slug);
}
