# PUM Canva Brand Kit audit — 8 December 2026

**Brand review complete against the user-approved available official Canva Kit.** All forty current post records are verified. Existing images match the kit's verified layout palette, available Heading/Bold and CTA font families, and authentic original logo. No corrective image edit was identified. Unavailable additional rules for logo placement, illustration and social-post typography remain explicit limits; full external-policy compliance is not claimed.

## Direct official evidence

The Canva plugin confirmed **PUM's nieuwe Brand Kit**, `kAF0RW_Znl0`. The signed-in Canva interface then supplied:

- Primary colours: mint `#D2E8D7`, dark teal `#0E5555`, orange `#FF8538`, white `#FFFFFF`.
- Secondary colours: `#659BD1`, `#D69A5F`, `#E9C779`, `#FFFFFF`, `#0E5555`, `#F8E3B3`.
- Kit font families: **Candara**, **Noto Sans**, **Permanent Marker Regular**. The Noto Sans variants include **Bold**.
- Configured roles: Candara for Titel/Ondertitel; Noto Sans for Heading/Lopende tekst; Permanent Marker for Call to action. These were applied to a one-page inspection copy and read back from the toolbar. The shared original was not edited.
- Original dark teal logo asset `MAF00oDJ-e0`, owned by **Communications PUM**, uploaded 22 November 2023, dimensions 1744 × 852. A fresh Canva download has different PNG encoding, but exactly the same decoded RGBA pixels as the authorised original used in all forty posts. Its SHA-256 and decoded-pixel identity are recorded in the machine-readable audit.

The existing Noto Sans Bold headings are an available kit Heading family/style, rather than an unverified substitute for the website's Retail font. The older social example uses Candara Bold Italic; no rule requiring every Instagram headline to use that example's title treatment was found. This audit does not invent such a hierarchy or a mandatory absolute font size.

Sources: [kit colours](https://www.canva.com/brand/kAF0RW_Znl0/ingredient/IG-FxO67cn4vD_-), [kit fonts](https://www.canva.com/brand/kAF0RW_Znl0/ingredient/IG-FxO67cngLrg8), [logo](https://www.canva.com/M/MAF00oDJ-e0), [working font-inspection copy](https://www.canva.com/design/DAHdGSsOSJA/edit).

## Scope accepted; unavailable guidance retained as limits

The kit's Brand voice page asks an administrator to add a voice. No written numeric logo-clear-space/minimum-size rule, normative illustration/photo policy, or mandatory Instagram typography hierarchy was found in its accessible categories or Canva design searches for PUM, guidelines, brand and huisstijl. The accessible PUM Brand Kit folder did not expose a manual.

An independent search of official public PUM material likewise did not locate a formal visual identity manual. [The new PUM](https://www.pum.nl/article/the-new-pum/) confirms PUM with its dot, Together we grow and a consistent identity. [PUM launches media campaign](https://www.pum.nl/article/pum-launches-media-campaign/) describes a particular brand-film production; it does not establish a prohibition on editorial illustrations. The [Code of Conduct](https://www.pum.nl/code-of-conduct/) addresses respectful representation and accurate information, without specifying visual spacing or illustration rules.

Not locating these rules does not establish that none exist. On **8 December 2026**, the user explicitly instructed: “Ya, pakai Brand Kit Canva PUM yang tersedia sebagai acuan final. Selesaikan status brand pending tanpa mengubah jadwal publikasi, dan tetap catat batas panduan yang belum tersedia.” That instruction establishes the final review scope. Pending status is closed within this scope, with the missing written rules retained as limits rather than invented or certified.

## Preservation and verification

All forty image bytes, caption bytes, manifest final-image hashes and campaign source hashes still match. Existing visual reviews therefore remain bound to the same images. Per-post family/style, palette and logo checks are in `brand/brand-audit-2026-12-08.json`.

The campaign's only change is its top-level `brandStatus`, from `pending` to `verified`. All other fields, including all forty complete post objects, remain exactly equal to baseline commit `eeed9b9cba792e9b8e3bf08c56e614d7fc727bef`. The original complete campaign SHA-256 was `127a3453bc1236e24a484103eb3850ac36368c1e616b80dec462712138ff065f`; both before/after hashes are recorded in the audit JSON. All forty `dueAt` values remain Mondays 10:00 WITA, 14 December 2026–13 September 2027. The workflow and its cron are unchanged. No Buffer post was uploaded, edited, deleted, rescheduled or published by this audit.

[Read-only Buffer reconciliation 47963181013](https://github.com/awthedev-888/pum-content/actions/runs/47963181013) passed at **8 December 2026 09:31 WITA**. It inspected 83 Buffer posts, matched all ten original scheduled entries including their exact dates and original image bytes, planned zero additions, found zero overdue entries, and correctly skipped the execution-journal writer. Its validation job passed **42 tests**, the 40-source validator and both batch validators. After the user's scope approval, both batch validators passed locally **without `--allow-drafts`**, and the 40-source/date validator passed again. These checks confirm the current metadata, assets and schedule; they do not certify unavailable external brand rules.

No paid API service, direct Meta credentials, or distributed font files were used. The only Canva content created is the one-page private working reference; official source designs and the Brand Kit were not modified.
