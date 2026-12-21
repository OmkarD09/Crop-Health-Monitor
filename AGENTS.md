# Agent Instructions (Always On)

This repository includes workspace skills installed in `.agents/skills/` from:
- **ECC (`affaan-m/everything-claude-code`)**
- **Impeccable (`pbakaus/impeccable`)**
- **Taste Skill (`Leonxlnx/taste-skill`)**
- **Vercel Web Design Guidelines (`vercel-labs/agent-skills`)**
- **Anthropic Frontend Design (`anthropics/skills`)**
- **Emil Kowalski Animation Craft (`emilkowalski/skills`)**
- **UI/UX Pro Max (`nextlevelbuilder/ui-ux-pro-max-skill`)**
- **Better Typography (`jakubkrehel/skills`)**
- **Hallmark (`nutlope/hallmark`)**
- **GSAP ScrollTrigger (`greensock/gsap-skills`)**

Automatically read and apply the relevant `SKILL.md` file(s) below **without waiting to be asked** whenever a task touches their domain.

## Automatic Skill Routing

### Frontend Design, Critique, Polish & UI Copy
- **`impeccable`** (`.agents/skills/impeccable/SKILL.md`): Use for designing, redesigning, shaping, critiquing, auditing, polishing, simplifying, hardening, animating, or documenting any frontend UI (`frontend/`).
- **`frontend-design`** (`.agents/skills/frontend-design/SKILL.md`): Use for distinctive, non-templated visual direction, palette, typography, and layout architecture.
- **`ui-ux-pro-max`** (`.agents/skills/ui-ux-pro-max/SKILL.md`): Query for palettes, font pairings, UX patterns, icons, charts, and stack rules.
- **`web-design-guidelines`** (`.agents/skills/web-design-guidelines/SKILL.md`): Audit every UI edit against Vercel's Web Interface Guidelines (a11y, focus, forms, animation, typography, touch, safe areas, i18n).
- **`better-typography`** (`.agents/skills/better-typography/SKILL.md`): Enforce type scale, unitless line-height, `em` tracking, `tabular-nums`, wrapping, `16px` mobile inputs, and loaded weights.
- **`animate`** & **`animation-performance`** (`.agents/skills/animate/SKILL.md`, `.agents/skills/animation-performance/SKILL.md`): Design purposeful, compositor-only animations (`transform`/`opacity`, strong `ease-out` curves, spring gestures, reduced-motion fallbacks, zero `transition: all`).
- **`gsap-core`** & **`gsap-scrolltrigger`** (`.agents/skills/gsap-core/SKILL.md`, `.agents/skills/gsap-scrolltrigger/SKILL.md`): Scroll-linked parallax, pinned timelines, and ScrollTrigger reveals with proper React cleanup.
- **`hallmark`** (`.agents/skills/hallmark/SKILL.md`): Anti-slop design rules and `scripts/sloplint.mjs` check for new websites and explicit redesigns.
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
