export const REPO_URL = "https://github.com/mccre110/taber"

/** Set this once Taber is listed, and the main button becomes "Add to Chrome". */
export const STORE_URL: string | null = null

export interface Media {
  /** Path under site/public, such as "media/demo.mp4". null shows a placeholder. */
  src: string | null
  title: string
  caption: string
}

/** Record at 16:9, 1920 x 1080. The poster is the still shown before play. */
export const DEMO_VIDEO: Media & { poster?: string } = {
  src: null,
  title: "Demo video",
  caption: "A messy window sorting itself into groups.",
}

/** Capture at 4:3, 1600 x 1200. */
export const SCREENSHOTS: Media[] = [
  {
    src: null,
    title: "Grouped tab strip",
    caption: "Related tabs sit together under a named, colored group.",
  },
  {
    src: null,
    title: "Popup",
    caption: "See active groups, regroup now, pause, or ungroup everything.",
  },
  {
    src: null,
    title: "Settings",
    caption: "Set how alike tabs must be, and how often Taber checks.",
  },
]
