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
    // `metaDescription`: a shorter description for search results and link
    // previews, for a page whose `description` (shown on the page) runs past
    // about 160 characters. Optional.
    schema: pageSchema.extend({ metaDescription: pageSchema.shape.description }),
  },
  meta: {
    schema: metaSchema,
  },
});
