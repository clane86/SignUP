# Writing a SignUP source module

Proposed contract for the first implementation. Today the March prototype uses JSON mappings for hour fill and a dedicated socket subscription and browser component for the countdown.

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
