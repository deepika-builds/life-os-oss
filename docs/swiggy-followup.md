# Swiggy integration — deferred

Decision (May 10, 2026): not building Swiggy into the voice agent in v1. Apply
to Swiggy Builders Club when ready, then revisit.

## When you have time, fill out

https://docs.google.com/forms/d/e/1FAIpQLSfUhtaGOQjnxS0o8uHFZwZGNxJhJzyYhxiYVotlqdBCpizpUw/viewform

(Swiggy Builders Club application — invite-based, gives access to 18+ APIs and
3 MCP servers covering Food, Instamart, and Dineout. Includes ability to place
orders programmatically.)

## What to build once invite lands

1. `lib/voice-context/mcp-bridge.ts` — generic MCP-to-tool-schema bridge so any
   MCP server can surface its tools through the voice agent.
2. Wire Swiggy Instamart MCP first (cherry-pick: `search_products`,
   `your_go_to_items`, `update_cart` — skip `checkout`/`place_order` until
   confirmation flow is designed).
3. Pattern from the existing log-meal flow: voice agent never auto-executes
   write/delete tools — UI confirm-before-write is required.

## Alternative path (no Builders Club needed)

The Swiggy Instamart MCP is already installed in Anthropic's Claude product —
the voice agent could delegate to a Claude sub-agent via the Messages API
`mcp_servers` parameter. Blocker: needs a Swiggy auth token issued for *our*
app, not the one held by Anthropic. Probably not worth pursuing unless
Anthropic ships shareable connector tokens.
