// Server plugin: registers a `go_usage` custom tool so the agent itself can
// query Go plan usage (e.g. when asked "how much Go quota do I have left?").
//
// The tool definition is hand-written ({ description, args, execute }) to avoid
// a runtime dependency on @opencode-ai/plugin in the plugin directory.

import { fetchGoUsage, formatUsageText } from "./index.js"

/** @type {import("@opencode-ai/plugin").PluginModule} */
const module = {
  id: "opencode-plan-usage",
  async server(ctx) {
    return {
      tool: {
        go_usage: {
          description:
            "Query the user's OpenCode Go plan usage: rolling 5h, weekly and monthly windows, each shown as a progress bar, usage percent and time until reset (h:mm). Returns plain text.",
          args: {},
          async execute() {
            try {
              const usage = await fetchGoUsage()
              return formatUsageText(usage)
            } catch (error) {
              return `Error: ${error instanceof Error ? error.message : String(error)}`
            }
          },
        },
      },
    }
  },
}

export default module
