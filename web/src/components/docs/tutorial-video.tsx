/**
 * A tutorial film from `static/video`, in the page's language:
 * `/video/<name>-<lang>.mp4`, with `/video/<name>-<lang>.jpg` as its poster and
 * `/video/<name>-<lang>.vtt` as its captions.
 * Nothing downloads until the reader presses play.
 */
export function TutorialVideo({ name, lang, title }: { name: string; lang: "en" | "fa"; title: string }) {
  const base = `/video/${name}-${lang}`;
  return (
    <figure className="not-prose my-8">
      <div className="overflow-hidden rounded-xl border border-fd-border bg-black shadow-[0_1px_2px_rgb(0_0_0/0.06),0_8px_24px_-8px_rgb(0_0_0/0.18)] dark:shadow-[0_1px_2px_rgb(0_0_0/0.5),0_8px_28px_-8px_rgb(0_0_0/0.7)]">
        <video
          controls
          playsInline
          preload="none"
          poster={`${base}.jpg`}
          aria-label={title}
          className="block aspect-video h-auto w-full"
          width={1280}
          height={720}
        >
          <source src={`${base}.mp4`} type="video/mp4" />
          {/* The subtitles are also burned into the picture; this track serves screen readers and search. */}
          <track kind="captions" src={`${base}.vtt`} srcLang={lang} label={lang === "fa" ? "فارسی" : "English"} />
        </video>
      </div>
      <figcaption className="mt-2.5 px-2 text-center text-sm text-pretty text-fd-muted-foreground">{title}</figcaption>
    </figure>
  );
}
