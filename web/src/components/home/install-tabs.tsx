import {
  CodeBlockTab,
  CodeBlockTabs,
  CodeBlockTabsList,
  CodeBlockTabsTrigger,
} from "fumadocs-ui/components/codeblock";
import { HighlightedCode } from "@/components/highlighted-code";
import { installCommand, sourceZipUrl } from "@/lib/shared";

/**
 * The installer commands with a tab per way of running it, after dimah-s3's
 * `InstallTabs`. Every command installs the same six measures.
 */
export function InstallTabs({ className }: { className?: string }) {
  const ways = [
    { name: "uv", command: installCommand() },
    { name: "python", command: "python -I install.py" },
    {
      name: "pip",
      command: `python -m pip install --upgrade ${sourceZipUrl}\ngreenhouse-lab install`,
    },
  ];

  return (
    <div dir="ltr" className={className}>
      <CodeBlockTabs defaultValue={ways[0].name} className="my-0 overflow-hidden text-start">
        <CodeBlockTabsList className="border-b border-fd-border">
          {ways.map((way) => (
            <CodeBlockTabsTrigger key={way.name} value={way.name}>
              {way.name}
            </CodeBlockTabsTrigger>
          ))}
        </CodeBlockTabsList>
        {ways.map((way) => (
          <CodeBlockTab key={way.name} value={way.name}>
            <HighlightedCode code={way.command} className="my-0 border-0" />
          </CodeBlockTab>
        ))}
      </CodeBlockTabs>
    </div>
  );
}
