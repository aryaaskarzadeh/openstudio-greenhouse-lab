import { metaSchema, pageSchema } from "fumadocs-core/source/schema";
import { defineDocs } from "fumadocs-mdx/macro";

/*
 * The content collections, as in dimah-s3's `src/lib/collections.ts`. The
 * fumadocs-mdx macro compiles the call into imports of the content files.
 * Pages load their content on demand: `await page.data.load()`.
 */
export const docs = defineDocs({
  dir: "content/docs",
  docs: {
    schema: pageSchema,
  },
  meta: {
    schema: metaSchema,
  },
});
