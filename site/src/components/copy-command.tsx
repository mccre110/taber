import { useState } from "react"
import { Check, Copy } from "lucide-react"
import { Button } from "@/components/ui/button"

export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Clipboard access can be blocked. The text stays selectable.
    }
  }

  return (
    <div className="flex items-start gap-2 rounded-lg border bg-muted/60 p-2 pl-4">
      <pre className="min-w-0 flex-1 overflow-x-auto py-2 font-mono text-sm leading-6">
        {command}
      </pre>
      <Button
        variant="ghost"
        size="icon"
        onClick={copy}
        aria-label={copied ? "Copied" : "Copy commands"}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
    </div>
  )
}
