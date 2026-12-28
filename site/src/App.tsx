import { useEffect, useState, type ReactNode } from "react"
import {
  Ban,
  Hand,
  Keyboard,
  Lock,
  Move,
  Palette,
  Pause,
  Pencil,
  SlidersHorizontal,
} from "lucide-react"
import { DemoVideo, Screenshot } from "@/components/media"
import { TabDemo } from "@/components/tab-demo"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { fetchNewestRelease } from "@/lib/latest-release"
import {
  CHROME_STORE_URL,
  DEMO_VIDEO,
  FALLBACK_RELEASE,
  FIREFOX_ADDONS_URL,
  REPO_URL,
  SCREENSHOTS,
  type ReleasePackages,
} from "@/site"

// Default weights from src/background/embeddings.ts.
const SIGNALS = [
  {
    name: "Title",
    weight: 70,
    color: "var(--group-blue)",
    text: "Tabs whose titles mean similar things, even when they share no words. A small model inside the extension compares them. It reads English titles.",
  },
  {
    name: "Site",
    weight: 20,
    color: "var(--group-pink)",
    text: "Tabs on the same site, path, or a related subdomain.",
  },
  {
    name: "Switching",
    weight: 10,
    color: "var(--group-green)",
    text: "Tabs you keep flipping between.",
  },
]

const CONTROLS = [
  {
    icon: Hand,
    title: "Your moves win",
    text: "Drag a tab into or out of a group and Taber remembers that choice, including after a restart. Tabs you put together stay linked.",
  },
  {
    icon: Move,
    title: "Move tabs from Taber",
    text: "Drag a tab or a group in the popup or on the new tab page to move it. Hover a tab to show a six-dot handle. The tab you are dragging fades until you drop it.",
  },
  {
    icon: Pencil,
    title: "Rename a group",
    text: "Give a group your own name from the popup or the new tab page, with the pencil or by double-clicking the title. Taber keeps that name.",
  },
  {
    icon: Palette,
    title: "Recolor a group",
    text: "Click the color dot on a group in the popup or on the new tab page and pick a Chrome tab-group color. Taber keeps that color.",
  },
  {
    icon: Pause,
    title: "Pause any time",
    text: "Stop automatic grouping, regroup on demand, or ungroup Taber's groups from the popup. Ungroup all leaves groups you made.",
  },
  {
    icon: Keyboard,
    title: "Keyboard shortcuts",
    text: "Bind keys to pause auto-grouping or run Group tabs now. Taber ships with no default shortcuts.",
  },
  {
    icon: Ban,
    title: "Skip sites",
    text: "List sites that should stay out of grouping. Tabs on those hosts stay ungrouped.",
  },
  {
    icon: SlidersHorizontal,
    title: "Tune it",
    text: "Choose how alike tabs must be, and check every 30 seconds to 5 minutes. Settings also shows the installed version.",
  },
  {
    icon: Lock,
    title: "Stays on your device",
    text: "Tab titles, URLs, and settings are kept in your browser. There is no account and no server.",
  },
]

function useNewestRelease() {
  const [release, setRelease] = useState<ReleasePackages>(FALLBACK_RELEASE)

  useEffect(() => {
    let cancelled = false
    fetchNewestRelease()
      .then((next) => {
        if (!cancelled) setRelease(next)
      })
      .catch(() => {
        // Keep the fallback packages if GitHub is unreachable.
      })
    return () => {
      cancelled = true
    }
  }, [])

  return release
}

function Section({
  id,
  title,
  intro,
  children,
}: {
  id?: string
  title: string
  intro?: string
  children: ReactNode
}) {
  return (
    <section id={id} className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20">
      <h2 className="text-3xl font-semibold tracking-tight">{title}</h2>
      {intro && (
        <p className="mt-3 max-w-xl text-muted-foreground">{intro}</p>
      )}
      <div className="mt-8 sm:mt-10">{children}</div>
    </section>
  )
}

function AddToChromeButton({ size }: { size?: "lg" }) {
  return (
    <Button asChild size={size}>
      <a href={CHROME_STORE_URL}>Add to Chrome</a>
    </Button>
  )
}

function AddToFirefoxButton({
  size,
  variant = "outline",
  className,
}: {
  size?: "lg"
  variant?: "default" | "outline"
  className?: string
}) {
  return (
    <Button asChild size={size} variant={variant} className={className}>
      <a href={FIREFOX_ADDONS_URL}>Add to Firefox</a>
    </Button>
  )
}

function Header() {
  return (
    <header className="sticky top-0 z-10 border-b bg-background">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <a href="#top" className="flex items-center gap-2.5 font-semibold">
          <img src="./icon.svg" alt="" className="size-7" />
          Taber
        </a>
        <nav className="ml-auto flex items-center gap-1">
          <Button asChild variant="ghost" className="max-sm:hidden">
            <a href="#how">How it works</a>
          </Button>
          <Button asChild variant="ghost" className="max-sm:hidden">
            <a href="#screenshots">Screenshots</a>
          </Button>
          <Button asChild variant="ghost" className="mr-2">
            <a href={REPO_URL}>GitHub</a>
          </Button>
          <AddToChromeButton />
          <AddToFirefoxButton className="max-sm:hidden" />
        </nav>
      </div>
    </header>
  )
}

function Signals() {
  return (
    <ul className="grid gap-8 sm:flex sm:gap-1.5">
      {SIGNALS.map((signal) => (
        <li
          key={signal.name}
          className="min-w-0 sm:min-w-36 sm:basis-0"
          style={{ flexGrow: signal.weight }}
        >
          <div
            className="h-3 rounded-full sm:!w-full"
            style={{
              width: `${(signal.weight / SIGNALS[0].weight) * 100}%`,
              backgroundColor: signal.color,
            }}
          />
          <div className="mt-4 sm:pr-6">
            <h3 className="flex items-baseline gap-2 font-medium">
              {signal.name}
              <span className="font-normal text-muted-foreground tabular-nums">
                {signal.weight}%
              </span>
            </h3>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">
              {signal.text}
            </p>
          </div>
        </li>
      ))}
    </ul>
  )
}

export function App() {
  const release = useNewestRelease()
  const releaseKind = release.prerelease ? "prerelease" : "release"

  return (
    <div id="top">
      <Header />
      <main>
        <section className="mx-auto max-w-6xl px-4 pt-14 pb-14 sm:px-6 sm:pt-20 sm:pb-20">
          <div className="mx-auto max-w-2xl text-center">
            <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
              Your tabs, grouped by task
            </h1>
            <p className="mt-5 text-lg text-balance text-muted-foreground">
              Taber groups open tabs into named tasks using titles, sites, and
              how you switch between them.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <AddToChromeButton size="lg" />
              <AddToFirefoxButton size="lg" />
              <Button asChild size="lg" variant="outline">
                <a href="#video">Watch the demo</a>
              </Button>
            </div>
            <p className="mt-4 text-sm text-muted-foreground">
              Using Firefox?{" "}
              <a
                href={FIREFOX_ADDONS_URL}
                className="text-foreground underline underline-offset-4"
              >
                Add Taber from Firefox Add-ons
              </a>
              .{" "}
              <a
                href="#install"
                className="text-foreground underline underline-offset-4"
              >
                See the install steps
              </a>
            </p>
          </div>
          <div className="mt-12 sm:mt-14">
            <TabDemo />
          </div>
        </section>

        <Section
          id="how"
          title="What decides which tabs go together"
          intro="Taber scores every pair of open tabs, then builds groups whose tabs match well enough on average. When both tabs show a project, such as a repo or a ticket key, that decides half the score. Each group is named after its project or words its titles share."
        >
          <Signals />
        </Section>

        <Section id="video" title={DEMO_VIDEO.title} intro={DEMO_VIDEO.caption}>
          <DemoVideo media={DEMO_VIDEO} />
        </Section>

        <Section id="screenshots" title="Screenshots">
          <div className="grid gap-10 sm:grid-cols-3 sm:gap-6">
            {SCREENSHOTS.map((shot) => (
              <Screenshot key={shot.title} media={shot} />
            ))}
          </div>
        </Section>

        <Section title="You stay in charge">
          <div className="grid gap-4 sm:grid-cols-2">
            {CONTROLS.map(({ icon: Icon, title, text }) => (
              <Card key={title}>
                <CardHeader>
                  <Icon className="mb-2 size-5" aria-hidden />
                  <CardTitle>{title}</CardTitle>
                  <CardDescription>{text}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </Section>

        <Section
          id="install"
          title="Install"
          intro="Add Taber from the Chrome Web Store or Firefox Add-ons. GitHub packages are for trying a newer build."
        >
          <div className="grid gap-10 md:grid-cols-2">
            <div className="min-w-0">
              <h3 className="mb-4 font-medium">Chrome</h3>
              <AddToChromeButton />
              <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                <li>
                  On the store page, choose Add to Chrome, then Add extension.
                </li>
                <li>Pin Taber to the toolbar to reach its popup.</li>
              </ol>
              <h4 className="mt-10 font-medium">
                Try the {release.tag} {releaseKind}
              </h4>
              <p className="mt-2 mb-4 text-muted-foreground">
                New builds are released on GitHub first, so the store version
                can be older.
              </p>
              <Button asChild variant="outline">
                <a href={release.chromeZipUrl}>Download Chrome zip</a>
              </Button>
              <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                <li>
                  Download{" "}
                  <code className="font-mono text-sm text-foreground">
                    {release.chromeZipName}
                  </code>{" "}
                  and unzip it.
                </li>
                <li>
                  Open{" "}
                  <code className="font-mono text-sm text-foreground">
                    chrome://extensions
                  </code>{" "}
                  and turn on Developer mode.
                </li>
                <li>
                  Choose Load unpacked, then pick the unzipped folder that
                  contains{" "}
                  <code className="font-mono text-sm text-foreground">
                    manifest.json
                  </code>
                  .
                </li>
                <li>
                  If you also have the store version, turn it off so only one
                  copy groups your tabs.
                </li>
              </ol>
            </div>
            <div className="min-w-0">
              <h3 className="mb-4 font-medium">Firefox</h3>
              <AddToFirefoxButton variant="default" />
              <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                <li>
                  On the listing, choose Add to Firefox, then Add.
                </li>
                <li>
                  Pin Taber from the extensions menu to reach its popup.
                </li>
              </ol>
              <h4 className="mt-10 font-medium">
                Try the {release.tag} {releaseKind}
              </h4>
              <p className="mt-2 mb-4 text-muted-foreground">
                GitHub packages can be newer than the Firefox Add-ons listing.
                This xpi is unsigned, so Firefox keeps it until you restart.
              </p>
              <Button asChild variant="outline">
                <a href={release.firefoxXpiUrl}>Download Firefox xpi</a>
              </Button>
              <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                <li>
                  Download{" "}
                  <code className="font-mono text-sm text-foreground">
                    {release.firefoxXpiName}
                  </code>
                  .
                </li>
                <li>
                  Open{" "}
                  <code className="font-mono text-sm text-foreground">
                    about:debugging
                  </code>{" "}
                  and choose This Firefox.
                </li>
                <li>Choose Load Temporary Add-on, then pick the xpi file.</li>
                <li>
                  Pin Taber from the extensions menu to reach its popup.
                </li>
                <li>
                  Load it again after a restart.
                </li>
              </ol>
            </div>
          </div>
          <p className="mt-8 text-sm text-muted-foreground">
            Packages are on the{" "}
            <a
              href={release.url}
              className="text-foreground underline-offset-4 hover:underline"
            >
              {release.tag} release
            </a>
            .
          </p>
        </Section>
      </main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <span>Taber</span>
          <div className="flex items-center gap-4">
            <a
              href="./privacy.html"
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Privacy
            </a>
            <a
              href={REPO_URL}
              className="underline-offset-4 hover:text-foreground hover:underline"
            >
              Source on GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  )
}
