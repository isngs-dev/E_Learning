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
