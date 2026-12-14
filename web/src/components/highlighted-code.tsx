import { cn } from "cn";
import { Pre } from "fumadocs-ui/components/codeblock";
import { ServerCodeBlock } from "fumadocs-ui/components/codeblock.rsc";
import { SiteCodeBlock } from "@/components/code-block";

/**
 * A command highlighted on the server, in the site's code block (its copy
 * button works where the Clipboard API is refused). Spaced like the code
 * blocks of MDX unless `className` says otherwise.
 */
export function HighlightedCode({
  code,
  lang = "bash",
  className,
}: {
  code: string;
  lang?: string;
  className?: string;
}) {
  return (
    <ServerCodeBlock
      code={code}
      lang={lang}
      components={{
        pre: (props) => (
          <SiteCodeBlock {...props} className={cn(props.className, className)}>
            <Pre>{props.children}</Pre>
          </SiteCodeBlock>
        ),
      }}
    />
  );
}
