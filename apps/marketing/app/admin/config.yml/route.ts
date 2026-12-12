import { NextResponse } from "next/server";

// Served dynamically (not a static public/ file) so `base_url` always matches
// whatever origin actually loaded /admin — production, a Vercel preview
// deployment, or localhost — instead of being hardcoded to one domain, which
// otherwise breaks Decap's OAuth popup everywhere except that one domain.
function configYaml(origin: string) {
  return `backend:
  name: github
  repo: RonanOD/dailyscribe
  branch: main
  base_url: ${origin}
  auth_endpoint: api/decap-oauth/auth

publish_mode: simple
media_folder: "apps/marketing/public/uploads"
public_folder: "/uploads"

collections:
  - name: landing
    label: "Landing Page"
    files:
      - file: "apps/marketing/content/landing.yml"
        label: "Landing Page"
        name: landing
        fields:
          - { label: "Dateline (small label above the headline)", name: dateline, widget: string }
          - { label: "Hero Heading", name: hero_heading, widget: string }
          - { label: "Hero Subheading", name: hero_subheading, widget: text }
          - { label: "Hero Image", name: hero_image, widget: image }
          - { label: "Hero Image Alt Text", name: hero_image_alt, widget: string }
          - label: "Teaser Columns"
            name: teasers
            widget: list
            fields:
              - { label: Kicker, name: kicker, widget: string }
              - { label: Title, name: title, widget: string }
              - { label: Body, name: body, widget: text }
              - { label: "Anchor (matches a Feature Deep-Dive id below)", name: anchor, widget: string }
          - label: "How It Works Steps"
            name: how_it_works
            widget: list
            fields:
              - { label: Numeral, name: numeral, widget: string }
              - { label: Title, name: title, widget: string }
              - { label: Body, name: body, widget: text }
          - label: "Sample Edition Download"
            name: sample_edition
            widget: object
            fields:
              - { label: Kicker, name: kicker, widget: string }
              - { label: Heading, name: heading, widget: string }
              - { label: Body, name: body, widget: text }
              - { label: "Button Label", name: button_label, widget: string }
              - { label: "PDF File", name: file, widget: file }
          - label: "Get Started Block"
            name: get_started
            widget: object
            fields:
              - { label: Heading, name: heading, widget: string }
              - { label: Body, name: body, widget: text }
              - { label: "Button Label", name: button_label, widget: string }
              - { label: "Note (small line beside the button)", name: note, widget: string }
          - label: "Feature Deep-Dives"
            name: features
            widget: list
            fields:
              - { label: "Id (used as the page anchor)", name: id, widget: string }
              - { label: Kicker, name: kicker, widget: string }
              - { label: Title, name: title, widget: string }
              - { label: Body, name: body, widget: markdown }
              - { label: "Note (small italic line under the body)", name: note, widget: string }
              - { label: "Coming soon", name: coming_soon, widget: boolean, default: false }
              - { label: "New (shows a New stamp)", name: is_new, widget: boolean, default: false, required: false }
              - { label: "Image on the right", name: media_right, widget: boolean, default: false }
              - { label: Image, name: image, widget: image }
              - { label: "Image Alt Text", name: image_alt, widget: string }
          - label: "Open Source Callout"
            name: open_source
            widget: object
            fields:
              - { label: Heading, name: heading, widget: string }
              - { label: Body, name: body, widget: text }
              - { label: "Link Label", name: link_label, widget: string }
              - { label: "Link URL", name: link_url, widget: string }
              - { label: Image, name: image, widget: image }
              - { label: "Image Alt Text", name: image_alt, widget: string }
          - label: "Plain-Email Reassurance"
            name: plain_email_note
            widget: object
            fields:
              - { label: Heading, name: heading, widget: string }
              - { label: Body, name: body, widget: text }
              - { label: Image, name: image, widget: image }
              - { label: "Image Alt Text", name: image_alt, widget: string }
          - label: "Social Proof Vignettes"
            name: vignettes
            widget: list
            fields:
              - { label: Caption, name: caption, widget: text }
              - { label: Image, name: image, widget: image }
              - { label: "Image Alt Text", name: image_alt, widget: string }
          - label: "Testimonials (quote readers only with their permission)"
            name: testimonials
            widget: list
            required: false
            fields:
              - { label: Quote, name: quote, widget: text }
              - { label: "Attribution (e.g. a first name, or 'A Classic Novel reader')", name: attribution, widget: string }
          - label: "Final Call to Action"
            name: final_cta
            widget: object
            fields:
              - { label: Heading, name: heading, widget: string }
              - { label: Body, name: body, widget: text }

  - name: guides
    label: "Guides"
    label_singular: "Guide"
    folder: "apps/marketing/content/guides"
    extension: md
    format: frontmatter
    create: true
    slug: "{{fields.slug}}"
    summary: "{{title}}"
    sortable_fields: [order, title, updated]
    fields:
      - { label: "URL slug (lowercase, hyphens)", name: slug, widget: string, pattern: ['^[a-z0-9-]+$', 'lowercase letters, numbers and hyphens only'] }
      - { label: Title, name: title, widget: string }
      - { label: "Meta description (shown in search results)", name: description, widget: text }
      - { label: "Updated", name: updated, widget: datetime, date_format: "YYYY-MM-DD", time_format: false, format: "YYYY-MM-DD" }
      - { label: "Sort order (lower shows first on /guides)", name: order, widget: number, default: 999, value_type: int }
      - { label: Body, name: body, widget: markdown }
`;
}

export function GET(request: Request) {
  const origin = new URL(request.url).origin;
  return new NextResponse(configYaml(origin), {
    headers: { "Content-Type": "text/yaml; charset=utf-8" },
  });
}
