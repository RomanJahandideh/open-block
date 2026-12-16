# Open Block

**A public co-design table where residents and AI agents reshape one street block together. The agents advise; people decide.**

Live prototype: https://romanjahandideh.github.io/open-block/ · Project page: https://romanjahandideh.com/projects/open-block.html

By Roman Jahandideh. This is an independent research prototype. It is not affiliated with or endorsed by any university lab or city.

## Why

Planning rules and environmental tradeoffs are hard to read for the people who live with the results. AI agents could translate them, or they could quietly take over the decisions. Open Block explores a different arrangement:

- the agents cite the rule card or formula they used, and say **"not covered"** instead of guessing;
- people keep the decisions: agents never block, vote, remove or accept their own drafts;
- disagreement stays on the record: support and concern are shown side by side, withdrawn proposals leave an outline, and every action is in a replayable ledger;
- the group sets how much initiative the agents take: **Off, Explain, Suggest or Draft**.

## What you can do

| Interaction | Where |
|---|---|
| Take a seat with a name and role (renter, homeowner, business owner and others) | People tab |
| Open more seats in other windows; they sync live through `BroadcastChannel` | People tab |
| Propose 8 kinds of change by tapping the isometric block (tree, rain garden, bench, bike corral, laneway home, shared garden, street plaza, 4-storey homes) | Toolbox and scene |
| Preview what the sample bylaw says while hovering (green, amber, red, purple outlines) | Scene |
| Read the bylaw agent's verdict and the rule card it quotes | Agents and Details tabs |
| Move the sun from 8:00 to 18:00 and watch building shadows and the shade count change | Sun slider |
| See homes, canopy, permeable ground, curb parking, shaded yard cells and places to gather, compared with today | Indicator bar |
| Accept, dismiss or locate facilitator suggestions; at Draft level, accept ghost proposals placed on the block | Agents tab |
| Support, raise a concern, comment, withdraw | Details tab |
| Scrub a replay of the whole session and export or import it as JSON | Ledger tab |
| Use the block with a keyboard: arrow keys move a cursor, Enter places or inspects, Escape clears the tool | Scene |

## The agents

All three are deterministic and rule-based, standing in for language-model agents so that every answer can be traced to a rule or formula. They make **no network calls**.

- **Bylaw agent**: checks proposals against seven numbered rule cards of a fictional sample bylaw (`RULES` in `assets/app.js`). Verdicts: Allowed, Needs approval, Against the rule, Not covered.
- **Climate agent**: computes illustrative proxies and shows the formulas (see below).
- **Facilitator agent**: looks for gaps (low canopy, low permeability, few homes, nowhere to sit) and proposes an allowed change. It never accepts its own drafts.

A study version could replace any of them with a language model behind the same contract: cite a source, say "not covered", never decide.

### Proxies (not a simulation)

- Canopy = trees × 1.5 ÷ 52 open cells
- Permeable ground = open cells not paved, built on or gravel ÷ 52
- Shade = yard and boulevard cells inside a building's shadow at the chosen hour. The sun path is a simple sine curve and north faces the street.
- Homes = 5 houses + laneway homes + 14 if the corner building is proposed

## Research questions

1. How does the level of agent initiative (off, explain, suggest, draft) change who proposes, who decides and how disagreement is handled at a public co-design table?
2. Do cited rule cards and explicit "not covered" answers help non-expert participants calibrate their trust in agent advice?
3. When performance proxies such as shade, canopy and permeable ground are visible during discussion, which tradeoffs do participants raise, and which do they accept?

A possible study design is in [docs/STUDY.md](docs/STUDY.md). **No study has been run and no data has been collected.**

## Limits

- The block, its houses and the sample bylaw are fictional. Nothing here is legal or planning advice.
- Live sync works between windows of one browser. Seats on several devices would need a small relay (for example a WebSocket server that forwards the same state messages); the state format is already serializable for this.
- Sessions are stored in `localStorage` only. Export writes a JSON file the user chooses to keep.

## Run locally

No build step. Serve the folder with any static server, for example:

```sh
npx serve .
```

## Tests

End-to-end checks run in Chromium through `playwright-core`:

```sh
npm install
CHROMIUM_PATH=/path/to/chrome npm test
```

They cover seats, placement and verdicts, all four initiative levels, draft acceptance, support and concern, withdrawal, the ledger replay, export, two-window live sync, keyboard placement, mobile layout at 320 to 430 px, and the absence of any network request outside the page itself.

## License

MIT for the code. Fraunces and Inter are under the SIL Open Font License 1.1.
