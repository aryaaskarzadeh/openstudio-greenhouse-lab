import { gitConfig } from "./shared";

/**
 * The repository's star count at build time, as in dimah-s3's
 * `src/lib/github.ts`. `null` when GitHub does not answer, so the button shows
 * no count instead of a wrong one and the build never fails on it.
 */
export async function githubStars(): Promise<number | null> {
  const headers = new Headers({
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  });
  const token = process.env.DOCS_GITHUB_TOKEN?.trim();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  try {
    const response = await fetch(
      `https://api.github.com/repos/${gitConfig.user}/${gitConfig.repo}`,
      { headers, signal: AbortSignal.timeout(5000), cache: "force-cache" },
    );
    if (!response.ok) return null;

    const data = (await response.json()) as { stargazers_count?: unknown };
    return typeof data.stargazers_count === "number"
      ? data.stargazers_count
      : null;
  } catch {
    return null;
  }
}
