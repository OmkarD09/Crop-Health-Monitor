# Demonstration Script & Video Storyboard (`H02`)

- **Total target duration:** ~3 minutes
- **Recommended runner for repeatable offline recording:** `.\demo_offline.ps1` (from project root with Docker Desktop running)
- **Audio/Caption requirement:** Label every shown screen clearly as **Live App**, **Offline Redacted Demo Fixture**, **Archived Research Preview**, or **Illustrative Prototype**.

---

## Scene 1 · Launch & Provenance (0:00 – 0:25)
- **Visual:** Terminal running `.\demo_offline.ps1`, showing clean Alembic head migration, local mock STAC/Meteo server startup, and redacted test coordinates (`[75.0, 19.0]`–`[75.002, 19.002]`).
- **On-screen label:** `Offline Redacted Demo Fixture (Synthetic Non-Diagnostic Data · ₹0 Stack)`
- **Narration cue:** Explain that any teammate can run the stack locally without private farmer data, paid imagery, or a GPU. Mention `.\start.ps1` runs the same code against live Earth Search Sentinel-2, Planetary Computer Sentinel-1, and Open-Meteo APIs.

## Scene 2 · Home & 10-Second Priority Summary (0:25 – 0:55)
- **Visual:** Sign in at `http://127.0.0.1:5174/` (`demo_farmer`). Show the **Home** tab (`! Check first #1`, clear date `2026-12-14`, `100%` clear view, local weather context). Click **Read aloud** to display the permanent **Readable voice summary** transcript fallback.
- **On-screen label:** `Live UI + Synthetic Fixture`
- **Narration cue:** Highlight how a farmer identifies where to walk first in seconds without reading index acronyms like `NDVI`.

## Scene 3 · My Farm, Compare Slider & Priority Zones (0:55 – 1:40)
- **Visual:** Click **Open priority patch** -> lands on **My Farm**. Drag the **Visible ↔ NDVI Compare** divider, inspect a spot, check the 4-source status cards (showing Sentinel-2/Sentinel-1 supported and LISS-IV/EnMAP honestly marked `Blocked` at ₹0). Scroll to **Where to walk first**, toggle the separate `possible_water` overlay, and show **Recorded field visits** separate from **Subsequent measurement status (`Measured improving`)**. Expand **Field validation consent & trial sample (`V01`)**.
- **Narration cue:** Emphasize that cloudy pixels are never drawn green, water overlay isn't double-counted, and field visits are separated from later recovery measurements.

## Scene 4 · Alerts & Unified Timeline (1:40 – 2:05)
- **Visual:** Click **Alerts** tab -> show Open-Meteo observed/forecast (`~11 km` rounded grid), click **Run monitoring check**, show single deduplicated alert + timeline listing `recovery`, `visit`, `alert`, and `measurement` separately.

## Scene 5 · Ask AI & Multilingual Accessibility (2:05 – 2:35)
- **Visual:** Click **Ask AI** tab -> tap **Speak question** (showing text fallback when microphone/speech API isn't attached), click **Explain measurements** -> grounded response. Switch to **Profile** tab -> switch language to **मराठी**, enable **Larger text & spacing**, reload the page to prove PostgreSQL persistence.

## Scene 6 · Prototype Honesty & Validation Report (2:35 – 3:00)
- **Visual:** Scroll down in **Profile** to **Field validation & prototype report (`V01` / `V02`)**, displaying `! Research prototype · claims open`, `unknown` excluded count, and laptop RSS (`~116–123 MB`). Briefly cut to `docs/RESEARCH.md` / `Crop Health Monitor Previews` labeled **`Archived Airborne Research Preview (NASA AVIRIS Salinas)`** and Figma labeled **`Illustrative Prototype`**.
- **Closing cue:** Summarize Phase 9 validation status transparently: software tests and resource telemetry pass, while real farmer effectiveness claims stay open until held-out seasonal trials complete.
