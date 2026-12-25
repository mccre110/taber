import type { ReactNode } from "react"
import { Hand, Lock, Pause, SlidersHorizontal } from "lucide-react"
import { CopyCommand } from "@/components/copy-command"
import { DemoVideo, Screenshot } from "@/components/media"
import { TabDemo } from "@/components/tab-demo"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  CHROME_ZIP_URL,
  DEMO_VIDEO,
  FIREFOX_XPI_URL,
  PRERELEASE_TAG,
  PRERELEASE_URL,
  REPO_URL,
  SCREENSHOTS,
  STORE_URL,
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
    text: "Drag a tab into or out of a group and automatic grouping leaves it where you put it.",
  },
  {
    icon: Pause,
    title: "Pause any time",
    text: "Stop automatic grouping, regroup on demand, or ungroup everything from the popup.",
  },
  {
    icon: SlidersHorizontal,
    title: "Tune it",
    text: "Choose how alike tabs must be, and check every 30 seconds to 5 minutes.",
  },
  {
    icon: Lock,
    title: "Stays on your device",
    text: "Tab titles, URLs, and settings are kept in your browser. There is no account and no server.",
  },
]

const INSTALL_COMMANDS = `git clone ${REPO_URL}.git
cd taber
npm ci
npm run build`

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

function InstallButton({ size }: { size?: "lg" }) {
  return (
    <Button asChild size={size}>
      {STORE_URL ? (
        <a href={STORE_URL}>Add to Chrome</a>
      ) : (
        <a href="#install">Install</a>
      )}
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
          <InstallButton />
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
              Taber is a Chrome extension that notices which tabs belong
              together and sorts them into named tab groups while you work.
            </p>
            <div className="mt-8 flex justify-center gap-3">
              <InstallButton size="lg" />
              <Button asChild size="lg" variant="outline">
                <a href="#video">Watch the demo</a>
              </Button>
            </div>
          </div>
          <div className="mt-12 sm:mt-14">
            <TabDemo />
          </div>
        </section>

        <Section
          id="how"
          title="Three signals decide what goes together"
          intro="Taber scores every pair of open tabs, then builds groups whose tabs match well enough on average. Each group is named after words its titles share."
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
          intro={`Download the ${PRERELEASE_TAG} prerelease for Chrome or Firefox, then load it in the browser.`}
        >
          <div className="grid gap-10 md:grid-cols-2">
            <div className="min-w-0">
              <h3 className="mb-4 font-medium">Chrome</h3>
              <Button asChild>
                <a href={CHROME_ZIP_URL}>Download Chrome zip</a>
              </Button>
              <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                <li>
                  Download{" "}
                  <code className="font-mono text-sm text-foreground">
                    taber-chrome-1.0.0-beta.1.zip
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
                <li>Pin Taber to the toolbar to reach its popup.</li>
              </ol>
            </div>
            <div className="min-w-0">
              <h3 className="mb-4 font-medium">Firefox</h3>
              <Button asChild variant="outline">
                <a href={FIREFOX_XPI_URL}>Download Firefox xpi</a>
              </Button>
              <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                <li>
                  Download{" "}
                  <code className="font-mono text-sm text-foreground">
                    taber-firefox-1.0.0-beta.1.xpi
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
                  This prerelease is unsigned, so Firefox keeps it until you
                  restart. Load it again after a restart.
                </li>
              </ol>
            </div>
          </div>
          <p className="mt-8 text-sm text-muted-foreground">
            Packages are on the{" "}
            <a
              href={PRERELEASE_URL}
              className="text-foreground underline-offset-4 hover:underline"
            >
              {PRERELEASE_TAG} release
            </a>
            .
          </p>
          <div className="mt-14 border-t pt-10">
            <h3 className="font-medium">Build from source</h3>
            <p className="mt-2 max-w-xl text-muted-foreground">
              You need Git, npm, and Node.js 18 or newer.
            </p>
            <div className="mt-8 grid gap-10 md:grid-cols-2">
              <div className="min-w-0">
                <h4 className="mb-4 font-medium">Build the extension</h4>
                <CopyCommand command={INSTALL_COMMANDS} />
              </div>
              <div className="min-w-0">
                <h4 className="mb-4 font-medium">Load it in Chrome</h4>
                <ol className="grid list-decimal gap-3 pl-5 text-muted-foreground marker:text-foreground">
                  <li>
                    Open{" "}
                    <code className="font-mono text-sm text-foreground">
                      chrome://extensions
                    </code>{" "}
                    and turn on Developer mode.
                  </li>
                  <li>
                    Choose Load unpacked, then pick the{" "}
                    <code className="font-mono text-sm text-foreground">
                      dist/chrome
                    </code>{" "}
                    folder.
                  </li>
                  <li>Pin Taber to the toolbar to reach its popup.</li>
                </ol>
              </div>
            </div>
          </div>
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
