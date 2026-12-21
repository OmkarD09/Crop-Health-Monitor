# Agent Instructions (Always On)

This repository includes workspace skills installed in `.agents/skills/` from:
- **ECC (`affaan-m/everything-claude-code`)**
- **Impeccable (`pbakaus/impeccable`)**
- **Taste Skill (`Leonxlnx/taste-skill`)**

Automatically read and apply the relevant `SKILL.md` file(s) below **without waiting to be asked** whenever a task touches their domain.

## Automatic Skill Routing

### Frontend Design, Critique, Polish & UI Copy
- **`impeccable`** (`.agents/skills/impeccable/SKILL.md`): Use for designing, redesigning, shaping, critiquing, auditing, polishing, simplifying, hardening, animating, or documenting any frontend UI (`frontend/`).
- **`design-taste-frontend`** (`.agents/skills/design-taste-frontend/SKILL.md`): Use alongside `impeccable` for new frontend views, layout/visual direction, dashboards, redesigns, and replacing generic AI-looking UI. Run a responsive local browser check when verifying visual changes.
- **`taste-copywriting`** (`.agents/skills/taste-copywriting/SKILL.md`): Use whenever writing or editing UI copy (buttons, labels, headings, empty states, errors, onboarding, dashboard text) across English, Marathi (`mr`), and Hindi (`hi`).

### Frontend Engineering
- **`frontend-patterns`** & **`react-patterns`**: React 19 component structure, hooks, state management, boundaries.
- **`react-performance`**: Render performance, memoization, bundle hygiene, and avoiding waterfalls.
- **`typescript-patterns`**: Strict typing, narrowing, discriminated unions, and clean module boundaries.
- **`vite-patterns`**: `vite.config.ts`, proxy config, HMR, env vars, and build optimization.
- **`frontend-a11y`**: Semantic HTML, ARIA, keyboard navigation, focus management, and form labels.
- **`i18n-sync`**: Synchronizing and checking EN/MR/HI locale JSON files whenever adding or editing user-facing strings.

### Backend, API, Database & Infrastructure
- **`fastapi-patterns`**: FastAPI structure, Pydantic v2 schemas, dependencies, async handlers, service layers.
- **`python-patterns`**: Pythonic idioms, typing, and clean structure.
- **`api-design`**: REST resource naming, status codes, pagination, filtering, and error responses.
- **`postgres-patterns`**: PostgreSQL/PostGIS schema design, indexing, and query optimization.
- **`docker-patterns`**: `compose.yaml`, container hygiene, volumes, and local networking.

### Testing, Security, Verification & Git
- **`tdd-workflow`**: Write failing tests first when implementing features or fixing bugs.
- **`python-testing`**: Pytest patterns, fixtures, parametrization, and mocking (`backend/`).
- **`react-testing`**: Component and hook tests with Testing Library/Vitest (`frontend/`).
- **`e2e-testing`**: Playwright E2E checks and flaky-test prevention.
- **`security-review`**: Automatically apply when touching auth, user input, secrets, API endpoints, or external requests.
- **`verification-loop`**: Run project-pinned type, lint, test, and diff checks before finishing any code change.
- **`git-workflow`**: Branching, clean commits, and diff hygiene.
- **`ecc-guide`**: Reference when answering questions about ECC conventions or installed skills.

## Repository Conventions
- Keep changes minimal, focused, and verified on the current feature branch.
- Do not commit `.env`, secrets, or generated cache directories.
- Maintain honest product status copy: satellite anomalies are inspection leads, not confirmed disease diagnoses.
