# ADR-0008: Design studio, and OpenAI for pictures

Date: 2026-12-20. Status: ACCEPTED by the founder in conversation for the two providers and the build.
Items marked HUMAN DECISION REQUIRED below are still open.

## Context

Teams asked to make posters, carousels and reels in their own brand and place them on the content
calendar. Pro only had a fixed green title card. Claude writes text but does not generate pictures.

## Decision

1. **Claude writes, SEctOr draws.** Claude returns structured text: title, caption, and a layout and
   words for each slide. One template, `packages/shared/src/studio.ts`, draws both the web preview and
   the exported file, so text stays editable and the logo and colours are exact.
2. **OpenAI makes backgrounds only, on request.** `packages/ai` calls its image endpoint when someone
   presses the button. The provider and model are environment settings. Unset means the button is
   replaced by a note, and the team's own photos still work.
3. **A design is a draft.** Its title, caption, revision and approval are a `content_assets` row, so
   the monthly post limit, consent rules, calendar and export checks are the existing ones. Slides are
   in `studio_designs`. Approval is only possible in the studio and freezes the brand that was seen.
4. **Files live in Postgres** (`brand_files`, at most 5 MB each and 200 per organization), so they
   share tenant scoping, backups and India hosting with the rest of the data. Exports stay on the
   media volume and expire after `MEDIA_RETENTION_DAYS`.

## What leaves SEctOr

| To | Sent | Never sent |
|---|---|---|
| Anthropic | The message, facts and brand voice, with known names masked. A brand guide, after a person confirms it has no personal details | Photos, logos, file names |
| OpenAI | A written scene description and two colour codes | Photos, logos, names on the consent list or in drafts |

Names in a PDF brand guide can't be masked, which is why the confirmation is required. Identifying
details typed into the facts (a village, an age) can't be detected; human approval covers those, as in
the Slice 5 spec.

## Consent

Uploading a photo requires naming the people in it or stating that nobody can be identified. Each
person needs an active `photo` (or `all`) consent when the photo is placed, when the design is saved,
when a file is made and when it is downloaded. Revoking consent blocks the next of those steps.
The picture request tells OpenAI to show no people. That is an instruction, not a guarantee, so the
approver is asked to check AI pictures.

## Limits

Reels are silent, up to six slides of three seconds. There are no video clips, music or voice-over.
Nothing is published automatically.

## Open: HUMAN DECISION REQUIRED

- AI pictures per month. `STUDIO_AI_PICTURES_PER_MONTH` defaults to a placeholder of 30 per
  organization. Set it from the provider's price and the Pro margin.
- Whether the privacy policy and the customer agreement must name OpenAI as a sub-processor before
  the key is set in production.
- How long brand files are kept after an organization leaves.
