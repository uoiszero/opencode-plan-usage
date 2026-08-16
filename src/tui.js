// TUI plugin: registers a /usage slash command that shows your Go plan
// usage (rolling 5h / weekly / monthly) and reset times as a toast.

import { fetchGoUsage, formatUsageText } from "./index.js"

/** @type {import("@opencode-ai/plugin/tui").TuiPluginModule} */
const module = {
  id: "opencode-plan-usage",
  async tui(api) {
    api.command.register(() => [
      {
        category: "OpenCode",
        title: "Go plan usage",
        description: "Show Go plan usage (5h/weekly/monthly) and reset times",
        value: "go-usage",
        slash: { name: "usage", aliases: ["go-usage"] },
        onSelect: async () => {
          api.ui.toast({
            title: "OpenCode Go",
            message: "Fetching usage…",
            variant: "info",
          })
          try {
            const usage = await fetchGoUsage()
            api.ui.toast({
              title: "OpenCode Go usage",
              message: formatUsageText(usage),
              variant: "info",
              duration: 10_000,
            })
          } catch (error) {
            api.ui.toast({
              title: "OpenCode Go usage",
              message: error instanceof Error ? error.message : String(error),
              variant: "error",
              duration: 10_000,
            })
          }
        },
      },
    ])
  },
}

export default module
