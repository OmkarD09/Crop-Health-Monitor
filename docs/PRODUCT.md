# Farmer experience

[Team guide](../README.md) · [Figma comparison](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=9-3244)

## The first useful outcome

A farmer with a small field can find a patch worth inspecting, see the date of the evidence and understand what to check. The first useful comparison is between the normal field image and a highlighted layer for the same location. Keep technical band names in an optional explanation.

## Planned flow

1. Enter a farm name, crop and sowing date. Mark the boundary in perimeter order using four corners or more points for an irregular field.
2. Preview the outline and computed area. Correct misplaced corners before saving.
3. Open a dated field image. Switch between **Visible**, **Compare** and **Inspect** where the source supports them.
4. Select a highlighted area and read the reason. For example, “This patch looks less green than last week. Compare the plants and soil with the next row.”
5. Record what was seen on the ground. A visit and a recovery are two separate events.

## Design inventory

All links are prototypes. A teammate may need access to the Figma file.

| Tab | Farmer question | Content | Screens |
|---|---|---|---|
| Home | Where should I start? | Priority area, last usable image, weather and read-aloud entry | [Phone](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-2) · [Web](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-12) |
| My Farm | Where is the patch? | Field outline, labelled locations, areas and checklist | [Phone](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-3) · [Web](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-13) |
| Alerts | What changed? | Current inspection reminder and earlier updates | [Phone](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-4) · [Web](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-14) |
| Ask AI | What should I check? | Example questions, voice control and a cautious answer | [Phone](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-5) · [Web](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-15) |
| Profile | How do I change language? | Farm details, language, reading and alert preferences | [Phone](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-6) · [Web](https://www.figma.com/design/vUVl6E3H2qPKFDtZHDAh6b?node-id=2-16) |

Each layout also has a checklist, sample AI response, multilingual alert, spoken-update transcript and visit confirmation. The three-acre cotton example is fictional. [Research preview](RESEARCH.md) results come from another source.

## How to review a screen

- Ask someone unfamiliar with the project to identify the patch and next action within ten seconds. Record where they hesitated.
- Use a text label and a symbol alongside colour. Make buttons usable by touch and keyboard. Include large text and a readable transcript for voice actions.
- Review the same alert with Marathi, Hindi and English speakers. Verify the date, area, uncertainty and recommended action survive translation.
- Show an empty state for a new farm, a dated warning for an old observation and a reason when no image is usable. Never fill missing areas with a healthy colour.
