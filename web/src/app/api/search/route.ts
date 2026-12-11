import { createFromSource } from "fumadocs-core/search/server";
import { source } from "@/lib/source";

/**
 * The search index of both languages, exported once at build time and
 * searched in the browser (`type: "static"` in `RootProvider`). The default
 * multilingual tokenizer handles Persian and English.
 */
export const revalidate = false;
export const dynamic = "force-static";

export const { staticGET: GET } = createFromSource(source);
