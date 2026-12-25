export const REPO_URL = "https://github.com/mccre110/taber"

/** Set this once Taber is listed, and the main button becomes "Add to Chrome". */
export const STORE_URL: string | null = null

export const PRERELEASE_TAG = "v1.0.0-beta.1"
export const PRERELEASE_URL = `${REPO_URL}/releases/tag/${PRERELEASE_TAG}`
export const CHROME_ZIP_URL = `${REPO_URL}/releases/download/${PRERELEASE_TAG}/taber-chrome-1.0.0-beta.1.zip`
export const FIREFOX_XPI_URL = `${REPO_URL}/releases/download/${PRERELEASE_TAG}/taber-firefox-1.0.0-beta.1.xpi`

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
