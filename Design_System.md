# Design System

## 1. Design intent
Create a modern, professional, restrained enterprise learning product. The interface must feel intentionally art-directed and human-designed, not like a generic AI-generated dashboard or template.

Do not default to the familiar AI/SaaS visual formula: purple-blue gradients, glowing accents, excessive glassmorphism, oversized rounded cards, decorative blobs, random gradient backgrounds, emoji iconography or oversized marketing typography.

## 2. Visual direction
- Use a calm, editorial and functional visual language.
- Establish hierarchy through typography, spacing, alignment, contrast and disciplined use of color.
- Use a neutral foundation with one considered primary brand color and a limited semantic palette.
- Select colors only after reviewing product context and proposing a coherent palette; do not assume a trendy palette.
- Use subtle borders and restrained elevation rather than stacking cards for every element.
- Prefer purposeful whitespace and clear page grids.
- Use a consistent professional icon set; do not mix icon families.
- Use real product-relevant imagery only where it improves understanding.

## 3. Layout
- Separate Admin and Learner navigation models while sharing components and tokens.
- Admin shell: clear sidebar/navigation, compact top bar, page title, primary action and contextual filters.
- Learner shell: course-oriented navigation, clear next action, progress and personal learning context.
- Use responsive breakpoints and test common laptop, tablet and mobile widths.
- Tables should support readable density, sorting/filtering where needed, pagination and useful empty states.
- Forms should use logical groups, clear labels, inline validation and save/cancel affordances.
- Avoid unnecessary nested cards and excessive dashboard widgets.

## 4. Typography
Choose a legible, professional type family with reliable weights and broad character support. Define a type scale for display, page title, section title, body, label, caption and numeric data. Use tabular numerals for scores and analytics where supported. Keep line lengths comfortable and avoid all-caps for long labels.

## 5. Color tokens
Define semantic tokens rather than hardcoding colors:
- `canvas`, `surface`, `surface-subtle`
- `text-primary`, `text-secondary`, `text-muted`
- `border`, `border-strong`
- `brand`, `brand-hover`, `on-brand`
- `success`, `warning`, `danger`, `info` and their subtle backgrounds

Check WCAG 2.2 AA contrast for normal text and controls. Color must never be the only indicator of status.

## 6. Components
Create documented reusable patterns for:
- Buttons (primary, secondary, tertiary, destructive).
- Inputs, selects, textareas, checkboxes, radios and switches.
- Dialogs, drawers, popovers and confirmation patterns.
- Tabs, breadcrumbs, pagination and filters.
- Data tables, metric summaries and charts.
- Status labels, progress indicators and empty states.
- Course/module/topic navigation and resource rows.
- Assessment question renderers and answer review.
- Benchmark indicators, AI insight panels and certificates.

## 7. Interaction principles
- Make the next meaningful action obvious.
- Keep navigation predictable and preserve context when moving between course, module and assessment.
- Provide immediate, understandable feedback for save, submit, publish and upload operations.
- Confirm destructive or irreversible actions.
- Preserve drafts where appropriate and warn before losing unsaved changes.
- Use motion sparingly, respect reduced-motion preferences and never use animation to hide latency.
- Use skeletons only when they reflect the real content layout; provide stable loading states.

## 8. Accessibility
Target WCAG 2.2 AA:
- Full keyboard operation and visible focus.
- Semantic landmarks and heading hierarchy.
- Accessible names and descriptions for controls.
- Error identification and instructions.
- Sufficient contrast and non-color status cues.
- Screen-reader announcements for dynamic updates.
- Captions/transcripts only when supplied as learning content; do not introduce video watch-time tracking.
- Test with automated tools and manual keyboard/screen-reader checks.

## 9. Design review checklist
- Does the page look specific to a learning and performance platform?
- Is the hierarchy clear within five seconds?
- Are the main actions easy to find?
- Is data density appropriate to the task?
- Are empty, loading, error and success states designed?
- Does the layout work at mobile and desktop sizes?
- Is the palette restrained and consistent?
- Have generic AI visual clichés been avoided?

## 10. Current implementation (redesign, December 2026)
The rules above still apply. This section records how the web app (`apps/web`) meets them after the modern redesign.

### Visual language
- **Palette:** a cool neutral canvas (`canvas` #f4f5f2) with white surfaces, one deep teal brand (`brand` #0b6a60) and a dark green "ink" (`ink` #0f2420) used in three places only: the Admin sidebar, the learner course header, and the sign-in column. A mint accent (`ink-accent`) marks the active item on ink. No gradients, glass or glow.
- **Type:** IBM Plex Sans throughout (400, 500, 600, 700). Headings are bold with slightly tight tracking; display 36 px, title 26 px, section 20 px, metric figures 30 px. Numbers use tabular figures. IBM Plex Serif was removed with its package.
- **Shape and depth:** controls 8 px radius, panels 12 px, pills for status labels and counts. Panels have a 1 px border and a light `shadow-sm`; hover on cards and metric tiles lifts to `shadow-md` by 2–3 px. Dialogs use `shadow-lg`.
- **Decoration:** one faint ring on the course header and on course covers. Nothing else is decorative.
- **Contrast:** every token pair, including ink, chart and cover tones, is checked by `npm run check:contrast` (56 pairs, WCAG 2.2 AA).

### Layout
- **Admin shell:** sticky white top bar; the wordmark and navigation sit on one ink column (16 rem) from 64 rem up, with group headings (Overview, Learning, People, Settings). Below 64 rem the menu button opens the same navigation.
- **Learner shell:** white top bar with underlined tabs (the current page is marked by an underline and bold weight, not colour alone). Sticky from 48 rem up; on phones the tabs take their own row and the bar scrolls away. Between 48 and 64 rem the tabs drop their icons and the wordmark shows its mark only (the name stays for screen readers); the user's name appears beside the avatar from 80 rem. `scroll-padding-top` keeps focused content clear of the sticky bar (WCAG 2.4.11).
- **Public pages:** a white top bar; from 64 rem up an ink column with three factual points sits beside the form.
- **Learner course cards:** a solid-colour cover (one of six muted tones, chosen from the course code so a course always looks the same) with the course code, then the title, summary, progress bar and status. Cards sit in a responsive grid.
- **Learner course page:** an ink header with the code, title, summary, assignment date, module and topic counts, and a progress ring. Below, the course content (results, study suggestions, about, modules) beside a sticky status column (progress, certificate) from 64 rem up. Modules are numbered panels with their own progress bar; topics are indented outlines with resource rows.

### Charts
- `design-system/components/Charts.tsx`: `ComparisonChart` (pre against post), `ChangeChart` (learning gain either side of zero), `RatioChart` ("x of y"), `PercentChart`, `SegmentBar` (parts of a whole), `ProgressRing`, `ProgressBar` and `ChartGrid`. HTML and CSS only; no chart library.
- They draw only figures the API already returns: Admin dashboard (status mix per tile; course pre/post, learning gain, post-assessment pass rate, average progress, certificates), course performance (pre/post and gain per learner, benchmark attainment), learner performance (progress by part, pre/post, objective scores) and the learner's own results (before/after, objectives).
- **Accessibility:** each chart is a `<figure>` with a visible caption; the drawing is `aria-hidden` because the table or figures beside it carry the same data. Pre is hatched and post solid; every bar prints its value; drops print a minus sign. Charts switch to two columns by the space they have (a container query), not the window width. Colour is never the only cue.
- `ProgressBar` has `role="progressbar"` with a name and value.

### Motion
- Tokens: `duration-fast` 120 ms, `duration-medium` 240 ms, `duration-slow` 600 ms; `easing-emphasised` for entrances.
- Page entrance: the page and its first sections fade up 8 px in turn (40 ms apart). Course cards follow the same pattern. Bars and segments grow from the start, rings sweep, banners, dialogs and menus pop in, the catalogue outline rotates its chevron.
- Hover and focus: buttons press 1 px, cards and tiles lift, nav icons nudge, tabs grow their underline.
- `prefers-reduced-motion: reduce` sets every duration to 0 (tokens and a global rule), so content appears at once. Motion never hides loading: loading states are unchanged.
- The E2E accessibility helper waits for running animations to finish before axe measures contrast.
