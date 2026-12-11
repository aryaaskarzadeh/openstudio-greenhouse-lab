/**
 * Serialize data for an inline `<script type="application/ld+json">`. The characters
 * that could close the script or break the line (`<`, `>`, `&`, U+2028, U+2029) are
 * written as JSON `\uXXXX` escapes, so the output text contains a backslash-u sequence.
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** A JSON-LD block. See `serializeJsonLd` for the escaping. */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      // eslint-disable-next-line react/no-danger -- serialized data, escaped by serializeJsonLd
      dangerouslySetInnerHTML={{ __html: serializeJsonLd(data) }}
    />
  );
}
