# Writing a SignUP source module

SignUP currently accepts mapped text variables and registered browser countdown sources. Choose the output the sign needs, then follow the corresponding recipe below.

## Map a field to text

For a feed returning `{"board":{"message":"Studio ready"}}`, create a JSON polling source under Dashboard → Variables → Sources. Enter the feed URL and a refresh interval of at least 10 seconds. Add a mapping with path `board.message` and key `studio_message`. Run the source, check the value in Variables, and play a sign containing `{{studio_message}}`. The expected text is “Studio ready”. Use the same flow for a number with units by setting the mapping suffix. With a source error, inspect its last run status before treating a displayed value as current.

## Add a countdown reader

1. Add a reader under `backend/countdowns/`. It can be async. Translate the provider's units into seconds and return one of the samples below. Derive age from the time of observation when the upstream feed supplies it. Configure a timeout and respect the provider's rate limit.
2. Register the function in the source map in `backend/countdowns/index.js`, for example `sources.set("event_timer", readEventTimer)`. Choose a unique key containing letters, digits or underscores. A watched reader can be called roughly twice per second. Cache upstream responses in the adapter when a provider requires slower polling, and advance the reported sample age on cached reads.
3. Rebuild staging, add `{{event_timer}}` to a browser sign, and play it. Use these fixture samples to check the output. A text-only duration, if required, needs its own mapped variable.

| Sample returned by the reader | Expected display |
| --- | --- |
| `{mode:"active", seconds:45, fraction:0.25, age:0, staleAfter:3}` | Start near 00:45.0 with the bar one quarter full. |
| `{mode:"unavailable"}` or `{mode:"stale"}` during the break | Continue toward the last verified end time. |
| Fresh active sample moving the projected end 10 seconds later | Adjust once to the later end and continue ticking. |
| `{mode:"idle", age:0, staleAfter:3}` | Show Idle and clear the bar. |

## Request a module

“Build a SignUP integration for [source]. Here is a sample response: [redacted JSON]. Show [fields and units] on [browser sign or text output]. Update at [interval or event]. When data is late or missing, [desired behavior]. Use [credential environment variable if needed]. Provide a staging sign and example inputs that demonstrate normal operation, failure and recovery.”

## What to specify

- Give the module a stable ID, version, supported SignUP interface version and configuration fields. Document the source URL, authentication, rate limits, polling or subscription method and cleanup on disable. Keep credentials server-side.
- Name each output and describe its units and states. Offer plain text for signs that consume variables. Declare any richer browser output and its fallback text. Treat physical LED support as a separately verified capability.
- Fetch once per configured source and share results across signs. Include observation time and freshness. Define what startup, missing data, disconnect, recovery and confirmed inactivity mean for each output.
- Provide example configuration, sample input and expected outputs, including failure cases. Demonstrate the module on a staging sign and check Companion operation before release.

## Reference examples

**NexGen hour fill.** Map the feed's reading to a text variable, preserving the hour, over/under direction and duration. Treat “Unable to Calculate” as a valid source state. Distinguish a failed read from that state.

**NexGen break.** Supply remaining time at observation and progress fraction. The renderer derives an end time and counts down locally. Keep that end through missed or stale samples and disconnects. Accept a fresh correction when its end differs by more than one second. Confirmed Idle immediately clears the timer. At expiry during an outage, hold at zero until valid input returns. Before the first valid sample, show availability. Supply a plain text duration or state as the fallback. Verify that another countdown source can reuse this behavior without a NexGen-specific sign template.

## Workflow

Initially, add a module on a feature branch, review its fixtures, build and run it on staging, then ship it with a tagged release. Eventual upload into an installed release should use the same contract and declare the minimum host capabilities it needs.

## Countdown sources in the browser build

Register a token and a read function in backend/countdowns/index.js. Use the token in double braces in a sign message. The first registered token in message order selects the display's countdown. Readers return mode (active, idle, stale or unavailable). Fresh active and idle samples include age and staleAfter in seconds. Active samples also include seconds remaining at observation and fraction elapsed from 0 to 1. The server shares one polling loop per watched source. Countdown.js handles display timing for every registered source.

The Booth adapter keeps the existing {{nexgen_break}} token and NEXGEN_FEED_URL setting. For a test instance, set COUNTDOWN_SIMULATOR=1, play a sign containing {{sim_break}}, and open /countdown-simulator for its controls. The simulated source starts Idle and resets to Idle on server restart.

## Generate an installable definition

Agent prompt: “Return one valid JSON file following the [version 1 example](../frontend/public/source-definition.json). Use the supplied feed URL and a representative response to choose dotted field paths (numeric segments select array items). Declare schemaVersion 1, type json_poll, a name, an HTTP(S) URL, an integer intervalSec between 10 and 86400, and a nonempty mappings array. Each mapping needs a path and a unique key consisting of letters, digits, underscores, periods or hyphens. Optional formatting fields are string prefix, string suffix and integer decimals (0–6). Use scalar fields and namespace the keys to avoid overwriting existing sign variables. Return JSON only.”

Save the file with a .json extension. In Variables → Sources → Import definition, select it, review the destination URL, and choose Preview live values. Preview issues one GET from the SignUP server. Enable source saves the definition as a standard polling source. Manage it in the existing source list. V1 supports text variables from unauthenticated JSON feeds. Browser countdown adapters still ship with the application.
