import "./global.css";
import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/logo";
import { RootShell } from "@/components/root-shell";
import { getDictionary } from "@/lib/dictionary";

export const metadata: Metadata = {
  title: "Page not found · Greenhouse Lab",
  robots: { index: false },
};

/**
 * The 404 page for both languages (one static `404.html`): the message in
 * English, then in Persian, with a way back in each.
 */
export default function GlobalNotFound() {
  const en = getDictionary("en").notFound;
  const fa = getDictionary("fa").notFound;
  const link =
    "inline-flex h-10 items-center rounded-lg border border-fd-border px-4 text-sm font-medium transition-colors hover:bg-fd-accent";

  return (
    <RootShell lang="en">
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-10 px-6 py-24 text-center">
        <Logo size="lg" className="size-10" />
        <section className="flex flex-col items-center gap-3">
          <p className="font-mono text-sm text-fd-primary">404</p>
          <h1 className="text-3xl font-semibold tracking-tight">{en.title}</h1>
          <p className="text-fd-muted-foreground">{en.body}</p>
          <div className="mt-2 flex gap-3">
            <Link href="/" className={link}>{en.home}</Link>
            <Link href="/docs" className={link}>{en.docs}</Link>
          </div>
        </section>
        <section lang="fa" dir="rtl" className="flex flex-col items-center gap-3 border-t border-fd-border pt-10">
          <h2 className="text-2xl font-semibold">{fa.title}</h2>
          <p className="text-fd-muted-foreground">{fa.body}</p>
          <div className="mt-2 flex gap-3">
            <Link href="/fa" className={link}>{fa.home}</Link>
            <Link href="/fa/docs" className={link}>{fa.docs}</Link>
          </div>
        </section>
      </main>
    </RootShell>
  );
}
