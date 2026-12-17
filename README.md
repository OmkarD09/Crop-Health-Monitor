# Crop Health Monitor

**Continuing development?** Start with the [AI agent handoff](AI_HANDOFF.md) for the project purpose, working code, all 11 phases and the next implementation steps.

**Where should I walk first?** A farmer marks a field once. The planned app will compare usable satellite observations, highlight patches that changed and explain what to check on the ground. A green-looking field can still contain unusual patches.

**17 December 2026** — Phase 2 is implemented locally. Register an account, save farms, draw or enter boundaries, review acres and hectares, and record crop seasons. Read the [Phase 2 guide](docs/PHASE2.md) for the workflow, validation and local account limits. Satellite imagery begins in Phase 3.

After [first-time setup](docs/SETUP.md), run `.\start.ps1` from this folder in PowerShell. Open [My farms](http://127.0.0.1:5174/) or [System status](http://127.0.0.1:5174/status). Use `.\stop.ps1` in another PowerShell window to stop the stack and preserve its data.

## Joining the team

If you received the handoff ZIP, extract it first. The `Crop Health Monitor` folder contains the setup snapshot. The separate `Preview/Field comparison.html` runs offline. The ZIP omits Git history, passwords, installed packages and the raw research downloads. Use the shared Git repository for collaboration once the setup snapshot is published.

1. Read [Project status](docs/STATUS.md) for what exists, evidence and the next unassigned tasks.
2. Follow [Windows setup](docs/SETUP.md). Verify the live status page and record [second-machine results](docs/TESTING.md).
3. Explore the [phone prototype](https://www.figma.com/proto/vUVl6E3H2qPKFDtZHDAh6b/Crop-Health-Monitor?node-id=2-2&starting-point-node-id=2%3A2&scaling=scale-down) or [desktop prototype](https://www.figma.com/proto/vUVl6E3H2qPKFDtZHDAh6b/Crop-Health-Monitor?node-id=2-12&starting-point-node-id=2%3A12&scaling=scale-down). Both use sample readings.
4. Read the [ten development phases](docs/ROADMAP.md), claim a task on the [Phase 1 board](docs/STATUS.md#phase-1-task-board) and follow [the contribution guide](CONTRIBUTING.md).

## Where to find answers

| Question | Document |
|---|---|
| What can a farmer do in the proposed app? | [Product and screens](docs/PRODUCT.md) |
| How do the frontend, API, database and analysis fit together? | [Architecture](docs/ARCHITECTURE.md) |
| What should a request or response look like? | [Proposed API](docs/API.md) |
| How should farm data be stored? | [Proposed database](docs/DATABASE.md) |
| What do the satellites, indices and map colours mean? | [Satellite analysis](docs/SATELLITES.md) |
| What did the 204-band experiment actually measure? | [Research preview](docs/RESEARCH.md) |
| How will we test a change and check a field alert? | [Testing and validation](docs/TESTING.md) |
| Why did we choose this approach? | [Decision log](docs/DECISIONS.md) |
| What changed, and when? | [Changelog](CHANGELOG.md) |

**Project constraints** — Keep the student prototype within ₹0 of additional spend. Keep the earlier CropMonitor project independent. Keep real farm boundaries, credentials and imagery out of Git. Never present an unusual signal as a confirmed diagnosis.
