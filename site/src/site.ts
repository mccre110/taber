export const REPO_URL = "https://github.com/mccre110/taber"

/** Set this once Taber is listed, and the main button becomes "Add to Chrome". */
export const STORE_URL: string | null = null

export const RELEASES_API_URL =
  "https://api.github.com/repos/mccre110/taber/releases?per_page=20"

export interface ReleasePackages {
  tag: string
  url: string
  prerelease: boolean
  chromeZipName: string
  chromeZipUrl: string
  firefoxXpiName: string
  firefoxXpiUrl: string
}

/** Shown until the GitHub releases lookup finishes, and if that lookup fails. */
export const FALLBACK_RELEASE: ReleasePackages = {
  tag: "v1.0.0-beta.1",
  url: `${REPO_URL}/releases/tag/v1.0.0-beta.1`,
  prerelease: true,
  chromeZipName: "taber-chrome-1.0.0-beta.1.zip",
  chromeZipUrl: `${REPO_URL}/releases/download/v1.0.0-beta.1/taber-chrome-1.0.0-beta.1.zip`,
  firefoxXpiName: "taber-firefox-1.0.0-beta.1.xpi",
  firefoxXpiUrl: `${REPO_URL}/releases/download/v1.0.0-beta.1/taber-firefox-1.0.0-beta.1.xpi`,
}

export interface Media {
  /** Path under site/public, such as "media/demo.mp4". null shows a placeholder. */
  src: string | null
  title: string
  caption: string
}

/** Rendered from demo/. The poster is the still shown before play. */
export const DEMO_VIDEO: Media & { poster?: string } = {
  src: "media/demo.mp4",
  poster: "media/demo-poster.jpg",
  title: "See it work",
  caption:
    "A real window, start to finish: group the tabs, add a group of your own, regroup, and ungroup everything. Under a minute, no sound.",
}

/** 4:3, captured from the built extension by demo/capture/screenshots.mjs. */
export const SCREENSHOTS: Media[] = [
  {
    src: "media/tab-strip.webp",
    title: "Grouped tab strip",
    caption: "Related tabs sit together under a named, colored group.",
  },
  {
    src: "media/popup.webp",
    title: "Popup",
    caption:
      "Search your tabs, group them now, turn auto-grouping off, or ungroup everything.",
  },
  {
    src: "media/settings.webp",
    title: "Settings",
    caption: "Set how alike tabs must be, and how often Taber checks.",
  },
]
