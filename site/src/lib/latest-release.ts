import {
  FALLBACK_RELEASE,
  RELEASES_API_URL,
  type ReleasePackages,
} from "@/site"

interface GitHubAsset {
  name?: string
  browser_download_url?: string
}

interface GitHubRelease {
  tag_name?: string
  html_url?: string
  draft?: boolean
  prerelease?: boolean
  published_at?: string | null
  assets?: GitHubAsset[]
}

function assetNamed(
  assets: GitHubAsset[],
  pattern: RegExp
): { name: string; url: string } | null {
  for (const asset of assets) {
    if (
      asset.name &&
      asset.browser_download_url &&
      pattern.test(asset.name)
    ) {
      return { name: asset.name, url: asset.browser_download_url }
    }
  }
  return null
}

/** Newest published release that has both a Chrome zip and a Firefox xpi. */
export function pickNewestRelease(
  releases: GitHubRelease[]
): ReleasePackages | null {
  const published = releases
    .filter((release) => !release.draft && release.tag_name && release.html_url)
    .slice()
    .sort((a, b) => {
      const aTime = Date.parse(a.published_at ?? "") || 0
      const bTime = Date.parse(b.published_at ?? "") || 0
      return bTime - aTime
    })

  for (const release of published) {
    const chrome = assetNamed(release.assets ?? [], /^taber-chrome-.+\.zip$/)
    const firefox = assetNamed(release.assets ?? [], /^taber-firefox-.+\.xpi$/)
    if (!chrome || !firefox || !release.tag_name || !release.html_url) continue
    return {
      tag: release.tag_name,
      url: release.html_url,
      prerelease: Boolean(release.prerelease),
      chromeZipName: chrome.name,
      chromeZipUrl: chrome.url,
      firefoxXpiName: firefox.name,
      firefoxXpiUrl: firefox.url,
    }
  }

  return null
}

export async function fetchNewestRelease(): Promise<ReleasePackages> {
  const response = await fetch(RELEASES_API_URL, {
    headers: { Accept: "application/vnd.github+json" },
  })
  if (!response.ok) return FALLBACK_RELEASE
  const releases = (await response.json()) as GitHubRelease[]
  return pickNewestRelease(releases) ?? FALLBACK_RELEASE
}
