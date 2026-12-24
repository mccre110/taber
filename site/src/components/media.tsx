import { Image, Play } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Media } from "@/site"

function Placeholder({
  icon: Icon,
  label,
  className,
}: {
  icon: typeof Play
  label: string
  className?: string
}) {
  return (
    <div
      className={cn(
        "grid w-full place-items-center rounded-xl border border-dashed bg-muted/60 text-muted-foreground",
        className
      )}
    >
      <div className="grid justify-items-center gap-3 p-4 text-center text-sm">
        <span className="grid size-12 place-items-center rounded-full border bg-background text-foreground">
          <Icon className="size-5" aria-hidden />
        </span>
        {label}
      </div>
    </div>
  )
}

export function DemoVideo({ media }: { media: Media & { poster?: string } }) {
  if (!media.src)
    return (
      <Placeholder
        icon={Play}
        label="Demo video coming soon"
        className="aspect-video"
      />
    )
  return (
    <video
      className="aspect-video w-full rounded-xl border bg-muted"
      src={media.src}
      poster={media.poster}
      aria-label={media.title}
      controls
      playsInline
      preload="metadata"
    />
  )
}

export function Screenshot({ media }: { media: Media }) {
  return (
    <figure className="min-w-0">
      {media.src ? (
        <img
          className="aspect-4/3 w-full rounded-xl border bg-muted object-cover object-top"
          src={media.src}
          alt={media.caption}
          loading="lazy"
        />
      ) : (
        <Placeholder
          icon={Image}
          label="Screenshot coming soon"
          className="aspect-4/3"
        />
      )}
      <figcaption className="mt-4">
        <span className="block font-medium">{media.title}</span>
        <span className="mt-1 block text-sm text-muted-foreground">
          {media.caption}
        </span>
      </figcaption>
    </figure>
  )
}
