import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import {
  DEMO_TABS,
  groupDemoTabs,
  type DemoGroup,
  type DemoTab,
} from "@/lib/demo-tabs"

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)"

/** Slides each tab from where it was to where the new grouping puts it. */
function useTabMotion(layoutKey: string) {
  const ref = useRef<HTMLDivElement>(null)
  const last = useRef(new Map<string, { x: number; y: number }>())

  useLayoutEffect(() => {
    const root = ref.current
    if (!root) return
    const origin = root.getBoundingClientRect()
    const next = new Map<string, { x: number; y: number }>()
    const still = window.matchMedia(REDUCED_MOTION).matches
    for (const el of root.querySelectorAll<HTMLElement>("[data-tab]")) {
      for (const running of el.getAnimations()) running.cancel()
      const box = el.getBoundingClientRect()
      const at = { x: box.left - origin.left, y: box.top - origin.top }
      const from = last.current.get(el.dataset.tab!)
      next.set(el.dataset.tab!, at)
      if (!from || still || (from.x === at.x && from.y === at.y)) continue
      el.animate(
        [
          { transform: `translate(${from.x - at.x}px, ${from.y - at.y}px)` },
          { transform: "none" },
        ],
        { duration: 450, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
      )
    }
    last.current = next
  }, [layoutKey])

  return ref
}

function Tab({ tab }: { tab: DemoTab }) {
  return (
    <li
      data-tab={tab.id}
      className="flex min-w-0 items-center gap-2.5 rounded-md border bg-card px-3 py-2"
    >
      <span
        aria-hidden
        className="grid size-6 shrink-0 place-items-center rounded bg-muted text-xs font-medium text-muted-foreground"
      >
        {tab.title[0].toUpperCase()}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm">{tab.title}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {tab.host}
        </span>
      </span>
    </li>
  )
}

function Group({ group }: { group: DemoGroup }) {
  return (
    <section
      className="min-w-0 rounded-lg p-2"
      style={{
        backgroundColor: `color-mix(in oklab, ${group.color} 14%, transparent)`,
      }}
    >
      <h3
        className="mb-2 w-fit max-w-full truncate rounded-md px-2 py-0.5 text-sm font-medium"
        style={{
          backgroundColor: group.color,
          color: "var(--group-foreground)",
        }}
      >
        {group.name}
      </h3>
      <ul className="grid gap-1.5">
        {group.tabs.map((tab) => (
          <Tab key={tab.id} tab={tab} />
        ))}
      </ul>
    </section>
  )
}

export function TabDemo() {
  const [grouping, setGrouping] = useState(true)
  const [threshold, setThreshold] = useState(0.325)
  const { groups, loose } = useMemo(
    () =>
      grouping ? groupDemoTabs(threshold) : { groups: [], loose: DEMO_TABS },
    [grouping, threshold]
  )
  const layoutKey = JSON.stringify([
    groups.map((g) => g.tabs.map((t) => t.id)),
    loose.map((t) => t.id),
  ])
  const ref = useTabMotion(layoutKey)

  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-b px-4 py-3 sm:px-5">
        <label className="flex min-h-9 items-center gap-3 text-sm font-medium">
          <Switch checked={grouping} onCheckedChange={setGrouping} />
          Group tabs
        </label>
        <div className="flex min-h-9 w-full items-center gap-3 text-sm sm:w-auto">
          <span id="threshold-label" className="shrink-0">
            Match threshold
          </span>
          <Slider
            aria-labelledby="threshold-label"
            className="min-w-24 flex-1 sm:w-44"
            min={0.3}
            max={0.6}
            step={0.025}
            value={[threshold]}
            disabled={!grouping}
            onValueChange={([value]) => setThreshold(value)}
          />
          <output className="w-12 text-right font-mono tabular-nums">
            {threshold.toFixed(3)}
          </output>
        </div>
      </div>

      <div ref={ref} className="grid gap-3 p-3 sm:min-h-[21rem] sm:p-5">
        {groups.length > 0 && (
          <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {groups.map((group) => (
              <Group key={group.key} group={group} />
            ))}
          </div>
        )}
        {loose.length > 0 && (
          <ul className="grid content-start gap-1.5 px-2 sm:grid-cols-2 sm:gap-x-7 lg:grid-cols-3">
            {loose.map((tab) => (
              <Tab key={tab.id} tab={tab} />
            ))}
          </ul>
        )}
      </div>

      <p className="border-t px-4 py-3 text-sm text-muted-foreground sm:px-5">
        Sample tabs, sorted by the same code the extension runs, using title
        scores saved from its model. Raise the threshold and only the closest
        matches stay together.
      </p>
    </div>
  )
}
