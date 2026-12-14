import defaultMdxComponents from "fumadocs-ui/mdx";
import * as AccordionComponents from "fumadocs-ui/components/accordion";
import * as TabsComponents from "fumadocs-ui/components/tabs";
import * as CardComponents from "fumadocs-ui/components/card";
import * as StepsComponents from "fumadocs-ui/components/steps";
import { ImageZoom } from "fumadocs-ui/components/image-zoom";
import type { MDXComponents } from "mdx/types";
import { MeasureArguments } from "@/components/docs/measure-arguments";
import { InstallTabs } from "@/components/home/install-tabs";
import { InstallCommand } from "@/components/docs/install-command";
import { Figure, Kbd, UiPath } from "@/components/docs/docs-ui";
import { TutorialVideo } from "@/components/docs/tutorial-video";
import { OpenStudioDiagram } from "@/components/docs/openstudio-diagram";
import { WorldTable } from "@/components/docs/world-table";
import { Ltr } from "@/components/ltr";
import { PromptBox } from "@/components/prompt-box";
import { ModelView } from "@/components/model/model-view";
import { TemplateGallery, TemplateResultsTable } from "@/components/docs/template-gallery";
import { Changelog, TestedOpenStudio } from "@/components/docs/changelog";
import { WeatherFiles } from "@/components/docs/weather-files";
import { GreenhouseLabDownloads, ReleaseTable, SetupCommand, ToolCards } from "@/components/docs/downloads";

/** Components available in every docs page, as in dimah-s3's `mdx.tsx`. */
export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    img: (props) => <ImageZoom {...(props as React.ComponentProps<typeof ImageZoom>)} />,
    MeasureArguments,
    InstallTabs,
    InstallCommand,
    WorldTable,
    OpenStudioDiagram,
    Figure,
    TutorialVideo,
    Kbd,
    Ltr,
    PromptBox,
    UiPath,
    ModelView,
    GreenhouseLabDownloads,
    ReleaseTable,
    SetupCommand,
    ToolCards,
    WeatherFiles,
    Changelog,
    TestedOpenStudio,
    TemplateGallery,
    TemplateResultsTable,
    ...AccordionComponents,
    ...TabsComponents,
    ...CardComponents,
    ...StepsComponents,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
