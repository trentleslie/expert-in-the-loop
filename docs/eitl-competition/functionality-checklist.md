# EITL Competition Browser Functionality & Visual Gate Checklist

Zero PHI or real study data appears in this checklist. All checks verify live PGlite-backed behavior in a clean local browser slot (`1280x800`).

## Functional Gate Checks (`EITL-01` through `EITL-22`)

| ID | Surface | Check | Pass Criterion |
|---|---|---|---|
| `EITL-01` | Local Auth & Routing | Switch persona via `/api/__test/login-as` (`organizer`, `non_admin_owner`, `expert_1`, `expert_2`) and navigate main routes | Active user role reflects in UI without Clerk login redirects; protected routes stay gated when signed out. |
| `EITL-02` | Reviewer Join Link | Visit `/campaigns/:id/join` as unjoined `expert_1` | Auto-joins campaign, creates membership, and navigates smoothly to `/campaigns/:id/review`. |
| `EITL-03` | Campaign Creation & Presets | Create campaign from organizer UI using BioMapper preset template | Template defaults (`scoring`, `blinding`, `reasonTaxonomy`, `calibration`) populate config and persist across reload. |
| `EITL-04` | BioMapper JSON Upload | Upload `biomapper_entity_sample.json` and `organizer_upload_bundle.json` in Admin Upload | Auto-detects `biomapper_entity` format, preserves `candidates`, `resolutionCertificate`, `isWarmup`, `isSentinel`, and one-sided `unmapped` items (`targetId: null`). |
| `EITL-05` | TSV / Group Upload | Upload `harmonize_cohorts_sample.tsv` and `harmonize_many_groups.json` | 2-cohort links, 1-sided unresolved rows, and N-cohort `members` arrays ingest cleanly without deduplication collisions. |
| `EITL-06` | One-Sided Item Rendering | Open an `unmapped` (`targetId: null`) item in Review UI | Review page renders source evidence cleanly with no crashed/empty target card errors or `null` string artifacts. |
| `EITL-07` | Candidate Selection Mode | Review a `candidate_selection` item | Ranked candidates and dispositions (`none_match`, `mixture`, `unmappable`, `unsure`) render, submit, and persist on backend. |
| `EITL-08` | SSSOM Relation Mode | Review an `sssom_relation` item (with and without `exactOnly`) | SSSOM predicates (`exactMatch`, `closeMatch`, `broadMatch`, `narrowMatch`, `relatedMatch`, `no_match`, `unsure`) render and filter cleanly when `exactOnly=true`. |
| `EITL-09` | Certificate Review Mode | Review a `certificate_review` item with `ResolutionCertificate` | Certificate metadata displays clearly and verdicts (`confirmed`, `wrong_node`, `correct_refusal`, `missing_evidence`, `unsure`) submit accurately. |
| `EITL-10` | Partition & Exclusion Modes | Review `harmonize_many` `cohort_group` items | Partition grouping and exclusion flag checkboxes allow splitting over-merges and record valid vote payloads. |
| `EITL-11` | Reason Taxonomy Enforcement | Reject or disagree in a campaign with `reasonTaxonomy.enabled=true` and `requireReasonOnReject=true` | Rejection without selected reason code returns validation prompt/400; selecting reason code allows submission and stores `reasonCodes`. |
| `EITL-12` | Human-First Reveal Wire Blinding | Load `/api/campaigns/:id/next-pair` in `human_first_reveal` mode | Network response strips `llmReasoning`, `llmConfidence`, `llmModel`, `resolutionCertificate`, and candidate scores prior to `POST /api/pairs/:id/reveal`. |
| `EITL-13` | Reveal Reload Persistence | Lock initial judgment, reveal AI, then reload browser before final vote | Reload preserves `initialVote` and reveals AI; final vote cannot bypass initial commitment when Stage 1 is unfinished. |
| `EITL-14` | Calibration Warmups | Start reviewing campaign with `calibration.enabled=true` | Warmup items serve first, reveal `warmupExplanation` feedback upon vote, and do not count toward live exported results. |
| `EITL-15` | Hidden Sentinels | Review hidden sentinel item as `expert_1` | Reviewer wire payload always reports `isSentinel: false` and `sentinelExpected: null`; sentinel accuracy appears in campaign stats. |
| `EITL-16` | Vote Edit & Supersession | Edit a prior vote from Vote History (`/history`) | `PATCH /api/pairs/:id/vote` inserts a superseding active vote row and retains original row with `isActive: false`. |
| `EITL-17` | Campaign Archive & Restore (`#24`) | Archive an active campaign then restore it back to `active` | Restored campaign accepts new votes and appears back in active queue/dashboard filters. |
| `EITL-18` | Owner Access & Isolation (`#4`) | Sign in as `non_admin_owner` vs unowned campaign | Owner can view `/campaigns/:id/results`, `/stats`, `/report`, `/adjudicate`, and `/export` for owned campaign (200), while unowned/mutating admin routes return 403. |
| `EITL-19` | Adjudication & Chain Detection | Open `/campaigns/:id/adjudicate` on campaign with disputed item and open triangle | Disputed items and `A-B / B-C / A-C` non-transitive triangle appear; adjudicating preserves raw `votes` immutably. |
| `EITL-20` | Pair Deprecation | Deprecate a pair via adjudicate/deprecate UI with optional replacement ID | Deprecated pair shows `deprecated` tier and is excluded from future `/next-pair` review queues. |
| `EITL-21` | Statistical Verification Report | Open `/campaigns/:id/report` and `/api/stats/sample-size` | Displays Krippendorff's alpha + 95% CI, Gwet's AC1/AC2 + 95% CI, Specific Agreement, Dawid-Skene certainty, anchoring rate, sentinel accuracy, and Rotondi-Donner sample size calculation. |
| `EITL-22` | 6-Format Exports | Export `csv`, `tsv`, `json`, `sssom`, `html`, and `md` from Report/Results | All 6 endpoints return HTTP 200 with valid content; SSSOM TSV uses `semapv:Unmapped` / `sssom:NoMatch` on unmapped rows and emits zero U+2014 em dashes. |

## Review-Only Visual & Responsive Checks (`VR-01` through `VR-06`)

| ID | Surface | Check |
|---|---|---|
| `VR-01` | Review Screen (`1280x800`) | Entity evidence, BioMapper candidates/certificate, reason selector, and scoring controls align cleanly without horizontal overflow or clipped buttons. |
| `VR-02` | Review Screen Mobile (`390x844`) | Cards, keyboard hints, and action buttons stack legibly without overlapping text or offscreen submit controls. |
| `VR-03` | Organizer Config / Upload (`1280x800`) | Scoring mode controls, blinding/reason taxonomy/calibration panels, and JSON preview fit cleanly without overlapping dialogs or truncated labels. |
| `VR-04` | Stakeholder Report (`1280x800`) | Headline metrics (alpha, AC1/AC2, Dawid-Skene, anchoring, sentinels) and export action bar read clearly with balanced spacing and Phenome palette consistency. |
| `VR-05` | Adjudication Workbench (`1280x800`) | Disputed queue, triangle chain flags, and decision controls clearly distinguish pending vs resolved/deprecated items. |
| `VR-06` | Typography & Clean Copy | Zero raw JSON blobs overflowing cards, zero `undefined`/`NaN` text in empty states, and zero U+2014 em dashes in rendered UI or downloaded HTML/MD reports. |
