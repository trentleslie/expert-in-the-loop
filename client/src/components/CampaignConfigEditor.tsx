import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import { ScoringControls } from "@/components/ScoringControls";
import {
  AI_VISIBILITY_VALUES,
  CONSENSUS_METHOD_VALUES,
  DEFAULT_BIOMAPPER_REASON_CODES,
  QUEUE_STRATEGY_VALUES,
  campaignConfigSchema,
  defaultNumericThresholds,
  resolveCampaignConfig,
  type AiVisibility,
  type CampaignConfig,
  type ConsensusMethod,
  type QueueStrategy,
  type ScoringMode,
} from "@shared/campaignConfig";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  describeAiVisibility,
  describeQueueStrategy,
} from "@/lib/competitionHelpers";

/**
 * Controlled editor for a campaign's CampaignConfig.
 *
 * Sections: Scoring Mode, Scoring Labels, Consensus Thresholds, Display Options,
 * Import Options. Scoring + Display expand by default; Consensus + Import are
 * collapsible (collapsed). A read-only ScoringControls preview shows what a
 * reviewer will see under the current scoring config.
 *
 * Mode-switch state preservation: switching binary<->numeric keeps each mode's
 * previously-entered fields in local state, so flipping back restores them. Only
 * the active mode's config is emitted via onChange.
 *
 * NO multi-criteria mode and NO templates here — both are deferred.
 */

type BinaryScoring = Extract<CampaignConfig["scoring"], { mode: "binary" }>;
type NumericScoring = Extract<CampaignConfig["scoring"], { mode: "numeric" }>;
type PartitionScoring = Extract<CampaignConfig["scoring"], { mode: "partition" }>;
type ExclusionScoring = Extract<CampaignConfig["scoring"], { mode: "exclusion" }>;
type CandidateScoring = Extract<CampaignConfig["scoring"], { mode: "candidate_selection" }>;
type SssomScoring = Extract<CampaignConfig["scoring"], { mode: "sssom_relation" }>;
type CertificateScoring = Extract<CampaignConfig["scoring"], { mode: "certificate_review" }>;

const DEFAULT_BINARY: BinaryScoring = {
  mode: "binary",
  binary: { labels: { positive: "Match", negative: "No Match", neutral: "Unsure" } },
};
const DEFAULT_NUMERIC: NumericScoring = {
  mode: "numeric",
  numeric: { min: 1, max: 5 },
};
const DEFAULT_PARTITION: PartitionScoring = {
  mode: "partition",
  partition: { maxGroups: 8 },
};
const DEFAULT_EXCLUSION: ExclusionScoring = {
  mode: "exclusion",
};
const DEFAULT_CANDIDATE: CandidateScoring = {
  mode: "candidate_selection",
};
const DEFAULT_SSSOM: SssomScoring = {
  mode: "sssom_relation",
  sssom: { exactOnly: false },
};
const DEFAULT_CERTIFICATE: CertificateScoring = {
  mode: "certificate_review",
};

function SectionHeading({ children }: { children: React.ReactNode }) {
  return <h4 className="text-sm font-semibold text-foreground">{children}</h4>;
}

function CollapsibleSection({
  title,
  description,
  defaultOpen,
  children,
  testid,
}: {
  title: string;
  description?: string;
  defaultOpen: boolean;
  children: React.ReactNode;
  testid: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border border-border rounded-md">
      <CollapsibleTrigger asChild>
        <button
          type="button"
          className="flex w-full items-center justify-between p-3 text-left"
          data-testid={`config-section-${testid}`}
        >
          <SectionHeading>{title}</SectionHeading>
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="px-3 pb-3 space-y-3">
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
        {children}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** One-line muted description shown under a section heading. */
function SectionDescription({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function CampaignConfigEditor({
  value,
  onChange,
}: {
  value: CampaignConfig;
  onChange: (next: CampaignConfig) => void;
}) {
  // Preserve the "other" mode's fields locally so switching back restores them.
  const [savedBinary, setSavedBinary] = useState<BinaryScoring>(
    value.scoring.mode === "binary" ? value.scoring : DEFAULT_BINARY,
  );
  const [savedNumeric, setSavedNumeric] = useState<NumericScoring>(
    value.scoring.mode === "numeric" ? value.scoring : DEFAULT_NUMERIC,
  );
  const [savedPartition, setSavedPartition] = useState<PartitionScoring>(
    value.scoring.mode === "partition" ? value.scoring : DEFAULT_PARTITION,
  );
  const [savedExclusion, setSavedExclusion] = useState<ExclusionScoring>(
    value.scoring.mode === "exclusion" ? value.scoring : DEFAULT_EXCLUSION,
  );
  const [savedSssom, setSavedSssom] = useState<SssomScoring>(
    value.scoring.mode === "sssom_relation" ? value.scoring : DEFAULT_SSSOM,
  );

  const mode = value.scoring.mode;

  const setScoring = (scoring: CampaignConfig["scoring"]) => {
    if (scoring.mode === "binary") setSavedBinary(scoring);
    else if (scoring.mode === "numeric") setSavedNumeric(scoring);
    else if (scoring.mode === "partition") setSavedPartition(scoring);
    else if (scoring.mode === "exclusion") setSavedExclusion(scoring);
    else if (scoring.mode === "sssom_relation") setSavedSssom(scoring);

    // Follow the range: when the numeric min/max changes and the consensus
    // thresholds are still the values we auto-seeded for the OLD range (i.e.
    // the user hasn't customized them), re-seed for the new range — so widening
    // 1–5 → 1–20 moves the 30/70 marks from 2/4 to 7/14 instead of leaving a
    // stale 2/4 that makes no sense on the new scale. Manually-edited thresholds
    // are left untouched.
    if (
      value.scoring.mode === "numeric" &&
      scoring.mode === "numeric" &&
      (value.scoring.numeric.min !== scoring.numeric.min ||
        value.scoring.numeric.max !== scoring.numeric.max)
    ) {
      const prev = defaultNumericThresholds(value.scoring.numeric.min, value.scoring.numeric.max);
      const untouched =
        value.consensus.numericConfirmThreshold == null ||
        value.consensus.numericRejectThreshold == null ||
        (value.consensus.numericConfirmThreshold === prev.numericConfirmThreshold &&
          value.consensus.numericRejectThreshold === prev.numericRejectThreshold);
      if (untouched) {
        const next = defaultNumericThresholds(scoring.numeric.min, scoring.numeric.max);
        onChange({
          ...value,
          scoring,
          consensus: {
            ...value.consensus,
            numericConfirmThreshold: next.numericConfirmThreshold,
            numericRejectThreshold: next.numericRejectThreshold,
          },
        });
        return;
      }
    }

    onChange({ ...value, scoring });
  };

  const handleModeChange = (nextMode: ScoringMode) => {
    if (nextMode === mode) return;
    // Persist the current mode's fields, then restore the target mode's saved state.
    if (mode === "binary") setSavedBinary(value.scoring as BinaryScoring);
    else if (mode === "numeric") setSavedNumeric(value.scoring as NumericScoring);
    else if (mode === "partition") setSavedPartition(value.scoring as PartitionScoring);
    else if (mode === "exclusion") setSavedExclusion(value.scoring as ExclusionScoring);
    else if (mode === "sssom_relation") setSavedSssom(value.scoring as SssomScoring);
    const restored: CampaignConfig["scoring"] =
      nextMode === "binary"
        ? savedBinary
        : nextMode === "numeric"
          ? savedNumeric
          : nextMode === "partition"
            ? savedPartition
            : nextMode === "exclusion"
              ? savedExclusion
              : nextMode === "candidate_selection"
                ? DEFAULT_CANDIDATE
                : nextMode === "sssom_relation"
                  ? savedSssom
                  : DEFAULT_CERTIFICATE;
    // Seed sensible numeric consensus thresholds the first time a campaign
    // switches to numeric (the schema requires both, with confirm > reject).
    if (
      nextMode === "numeric" &&
      (value.consensus.numericConfirmThreshold == null ||
        value.consensus.numericRejectThreshold == null)
    ) {
      const { min, max } = (restored as NumericScoring).numeric;
      const defaults = defaultNumericThresholds(min, max);
      onChange({
        ...value,
        scoring: restored,
        consensus: {
          ...value.consensus,
          numericConfirmThreshold: value.consensus.numericConfirmThreshold ?? defaults.numericConfirmThreshold,
          numericRejectThreshold: value.consensus.numericRejectThreshold ?? defaults.numericRejectThreshold,
        },
      });
      return;
    }
    onChange({ ...value, scoring: restored });
  };

  const resolved = resolveCampaignConfig(value);

  const setConsensus = (patch: Partial<CampaignConfig["consensus"]>) =>
    onChange({ ...value, consensus: { ...value.consensus, ...patch } });
  const setDisplay = (patch: Partial<CampaignConfig["display"]>) =>
    onChange({ ...value, display: { ...value.display, ...patch } });
  const setImport = (patch: Partial<CampaignConfig["import"]>) =>
    onChange({ ...value, import: { ...value.import, ...patch } });
  const setBlinding = (patch: Partial<NonNullable<CampaignConfig["blinding"]>>) =>
    onChange({ ...value, blinding: { ...resolved.blinding, ...patch } });
  const setReasonTaxonomy = (patch: Partial<NonNullable<CampaignConfig["reasonTaxonomy"]>>) =>
    onChange({ ...value, reasonTaxonomy: { ...resolved.reasonTaxonomy, ...patch } });
  const setCalibration = (patch: Partial<NonNullable<CampaignConfig["calibration"]>>) =>
    onChange({ ...value, calibration: { ...resolved.calibration, ...patch } });
  const setQueueStrategy = (queueStrategy: QueueStrategy) =>
    onChange({ ...value, queueStrategy });

  // Validation feedback from the shared schema (single source of truth).
  const issues = useMemo(() => {
    const parsed = campaignConfigSchema.safeParse(value);
    if (parsed.success) return new Map<string, string>();
    const map = new Map<string, string>();
    for (const issue of parsed.error.issues) {
      const key = issue.path.join(".");
      if (!map.has(key)) map.set(key, issue.message);
    }
    return map;
  }, [value]);
  const errorFor = (key: string) => issues.get(key);

  const FieldError = ({ k }: { k: string }) => {
    const msg = errorFor(k);
    return msg ? <p className="text-xs text-destructive" data-testid={`config-error-${k}`}>{msg}</p> : null;
  };

  // Numeric per-value label editing (stored as record keyed by stringified value).
  const numericLabels = mode === "numeric" ? (value.scoring as NumericScoring).numeric.labels ?? {} : {};
  const setNumericLabel = (k: string, label: string) => {
    const next = { ...numericLabels };
    if (label.trim() === "") delete next[k];
    else next[k] = label;
    const numeric = (value.scoring as NumericScoring).numeric;
    setScoring({
      mode: "numeric",
      numeric: { ...numeric, labels: Object.keys(next).length ? next : undefined },
    });
  };

  const prefixes = value.import.sourcePrefixes ?? [];

  return (
    <div className="space-y-4" data-testid="campaign-config-editor">
      {/* ---- Scoring Mode (expanded) ---- */}
      <div className="space-y-3 border border-border rounded-md p-3">
        <SectionHeading>Scoring Mode</SectionHeading>
        <SectionDescription>
          How reviewers score each pair: a yes/no/unsure choice (binary), a numeric scale, grouping a
          pair&apos;s member variables into distinct concepts (partition), or flagging the member
          variables that don&apos;t belong to the concept (exclusion).
        </SectionDescription>
        <RadioGroup
          value={mode}
          onValueChange={(v) => handleModeChange(v as ScoringMode)}
          className="flex gap-6 flex-wrap"
        >
          <div className="flex items-center gap-2">
            <RadioGroupItem value="binary" id="mode-binary" data-testid="radio-mode-binary" />
            <Label htmlFor="mode-binary">Binary (match / no match / unsure)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="numeric" id="mode-numeric" data-testid="radio-mode-numeric" />
            <Label htmlFor="mode-numeric">Numeric (scored range)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="partition" id="mode-partition" data-testid="radio-mode-partition" />
            <Label htmlFor="mode-partition">Partition (group members into concepts)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem value="exclusion" id="mode-exclusion" data-testid="radio-mode-exclusion" />
            <Label htmlFor="mode-exclusion">Exclusion (flag members that don&apos;t belong)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem
              value="candidate_selection"
              id="mode-candidate-selection"
              data-testid="radio-mode-candidate-selection"
            />
            <Label htmlFor="mode-candidate-selection">Candidate Selection (pick top BioMapper candidate)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem
              value="sssom_relation"
              id="mode-sssom-relation"
              data-testid="radio-mode-sssom-relation"
            />
            <Label htmlFor="mode-sssom-relation">SSSOM Relation (exactMatch / closeMatch / broadMatch)</Label>
          </div>
          <div className="flex items-center gap-2">
            <RadioGroupItem
              value="certificate_review"
              id="mode-certificate-review"
              data-testid="radio-mode-certificate-review"
            />
            <Label htmlFor="mode-certificate-review">Certificate Review (audit ResolutionCertificate)</Label>
          </div>
        </RadioGroup>

        {/* ---- Scoring Labels (dynamic by mode) ---- */}
        <div className="space-y-3 pt-1">
          <SectionHeading>Scoring Labels</SectionHeading>
          <SectionDescription>
            The button/scale text reviewers see. Customize per campaign.
          </SectionDescription>
          {mode === "binary" ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* negative → neutral → positive, matching the review buttons
                  (No Match · Unsure · Match) and the results votes column. */}
              <div className="space-y-1">
                <Label htmlFor="label-negative">Negative</Label>
                <Input
                  id="label-negative"
                  value={(value.scoring as BinaryScoring).binary.labels.negative}
                  onChange={(e) =>
                    setScoring({
                      mode: "binary",
                      binary: {
                        labels: { ...(value.scoring as BinaryScoring).binary.labels, negative: e.target.value },
                      },
                    })
                  }
                  data-testid="input-label-negative"
                />
                <FieldError k="scoring.binary.labels.negative" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="label-neutral">Neutral</Label>
                <Input
                  id="label-neutral"
                  value={(value.scoring as BinaryScoring).binary.labels.neutral}
                  onChange={(e) =>
                    setScoring({
                      mode: "binary",
                      binary: {
                        labels: { ...(value.scoring as BinaryScoring).binary.labels, neutral: e.target.value },
                      },
                    })
                  }
                  data-testid="input-label-neutral"
                />
                <FieldError k="scoring.binary.labels.neutral" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="label-positive">Positive</Label>
                <Input
                  id="label-positive"
                  value={(value.scoring as BinaryScoring).binary.labels.positive}
                  onChange={(e) =>
                    setScoring({
                      mode: "binary",
                      binary: {
                        labels: { ...(value.scoring as BinaryScoring).binary.labels, positive: e.target.value },
                      },
                    })
                  }
                  data-testid="input-label-positive"
                />
                <FieldError k="scoring.binary.labels.positive" />
              </div>
            </div>
          ) : mode === "numeric" ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 max-w-xs">
                <div className="space-y-1">
                  <Label htmlFor="numeric-min">Min</Label>
                  <Input
                    id="numeric-min"
                    type="number"
                    value={(value.scoring as NumericScoring).numeric.min}
                    onChange={(e) =>
                      setScoring({
                        mode: "numeric",
                        numeric: {
                          ...(value.scoring as NumericScoring).numeric,
                          min: parseInt(e.target.value, 10) || 0,
                        },
                      })
                    }
                    data-testid="input-numeric-min"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="numeric-max">Max</Label>
                  <Input
                    id="numeric-max"
                    type="number"
                    value={(value.scoring as NumericScoring).numeric.max}
                    onChange={(e) =>
                      setScoring({
                        mode: "numeric",
                        numeric: {
                          ...(value.scoring as NumericScoring).numeric,
                          max: parseInt(e.target.value, 10) || 0,
                        },
                      })
                    }
                    data-testid="input-numeric-max"
                  />
                </div>
              </div>
              <FieldError k="scoring.numeric" />
              <div className="space-y-2">
                <Label>Per-value labels (optional)</Label>
                <div className="space-y-2">
                  {(() => {
                    const { min, max } = (value.scoring as NumericScoring).numeric;
                    const range: number[] = [];
                    if (max >= min && max - min <= 50) {
                      for (let i = min; i <= max; i++) range.push(i);
                    }
                    return range.map((n) => (
                      <div key={n} className="flex items-center gap-2">
                        <span className="w-8 text-sm tabular-nums text-muted-foreground">{n}</span>
                        <Input
                          value={numericLabels[String(n)] ?? ""}
                          placeholder={`Label for ${n}`}
                          onChange={(e) => setNumericLabel(String(n), e.target.value)}
                          data-testid={`input-numeric-label-${n}`}
                        />
                      </div>
                    ));
                  })()}
                </div>
              </div>
            </div>
          ) : mode === "partition" ? (
            <div className="space-y-3 max-w-xs">
              <div className="space-y-1">
                <Label htmlFor="partition-max-groups">Max concept groups</Label>
                <Input
                  id="partition-max-groups"
                  type="number"
                  min={2}
                  max={26}
                  value={(value.scoring as PartitionScoring).partition.maxGroups}
                  onChange={(e) =>
                    setScoring({
                      mode: "partition",
                      partition: {
                        maxGroups: Math.min(26, Math.max(2, parseInt(e.target.value, 10) || 2)),
                      },
                    })
                  }
                  data-testid="input-partition-max-groups"
                />
                <FieldError k="scoring.partition.maxGroups" />
              </div>
              <SectionDescription>
                Reviewers group each pair&apos;s member variables (from <code>source_metadata.members</code>)
                into up to this many concepts. Exactly one group ⇒ coherent (confirmed); more than one ⇒ an
                over-merge (rejected), using the same confirm/reject consensus percentages below.
              </SectionDescription>
            </div>
          ) : mode === "exclusion" ? (
            <div className="space-y-3 max-w-md">
              <SectionDescription>
                Reviewers see each pair&apos;s member variables (from <code>source_metadata.members</code>)
                with a checkbox and flag any that do NOT belong to the concept. Nothing flagged implies coherent
                (confirmed); one or more flagged implies an over-merge (rejected), using the same confirm/reject
                consensus percentages below. No extra labels to configure.
              </SectionDescription>
            </div>
          ) : mode === "sssom_relation" ? (
            <div className="space-y-3 max-w-md">
              <div className="flex items-center gap-2">
                <Switch
                  id="sssom-exact-only"
                  checked={(value.scoring as SssomScoring).sssom.exactOnly}
                  onCheckedChange={(checked) =>
                    setScoring({
                      mode: "sssom_relation",
                      sssom: { exactOnly: checked },
                    })
                  }
                  data-testid="switch-sssom-exact-only"
                />
                <Label htmlFor="sssom-exact-only">
                  Restrict choices to exactMatch / no_match / unsure only
                </Label>
              </div>
              <SectionDescription>
                SSSOM predicate classification exports directly to SSSOM TSV with SEMAPV mapping justification.
              </SectionDescription>
            </div>
          ) : mode === "candidate_selection" ? (
            <div className="space-y-3 max-w-md">
              <SectionDescription>
                Reviewers pick from ranked BioMapper candidates or record a disposition (none_match, mixture, unmappable, unsure).
              </SectionDescription>
            </div>
          ) : (
            <div className="space-y-3 max-w-md">
              <SectionDescription>
                Reviewers audit single-entity BioMapper ResolutionCertificates (confirmed, wrong_node, correct_refusal, missing_evidence, unsure).
              </SectionDescription>
            </div>
          )}
          {/* Preview as reviewer (read-only) */}
          <div className="rounded-md border border-dashed border-border p-4 bg-muted/30 space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Preview as reviewer</p>
            <div className="pointer-events-none opacity-90" data-testid="config-preview">
              <ScoringControls
                scoring={value.scoring}
                onBinarySelect={() => {}}
                onNumericSelect={() => {}}
                members={[]}
                onPartitionSelect={() => {}}
                exclusionMemberCount={0}
                onExclusionSubmit={() => {}}
              />
            </div>
          </div>
        </div>
      </div>

      {/* ---- Display Options (expanded) ---- */}
      <div className="space-y-3 border border-border rounded-md p-3">
        <SectionHeading>Display Options</SectionHeading>
        <SectionDescription>
          Which panels appear on the review screen: external links, alternatives, metadata.
        </SectionDescription>
        <div className="flex items-center justify-between">
          <Label htmlFor="show-external-links">Show external links</Label>
          <Switch
            id="show-external-links"
            checked={value.display.showExternalLinks}
            onCheckedChange={(c) => setDisplay({ showExternalLinks: c })}
            data-testid="switch-show-external-links"
          />
        </div>
        {value.display.showExternalLinks && (
          <div className="space-y-1">
            <Label htmlFor="link-template">Link template</Label>
            <Input
              id="link-template"
              value={value.display.linkTemplate ?? ""}
              placeholder="https://example.org/{targetId}"
              onChange={(e) => setDisplay({ linkTemplate: e.target.value || undefined })}
              data-testid="input-link-template"
            />
            <FieldError k="display.linkTemplate" />
            <p className="text-xs text-muted-foreground">
              Must be https:// and contain the {"{targetId}"} placeholder.
            </p>
          </div>
        )}
        <div className="flex items-center justify-between">
          <Label htmlFor="show-alternatives">Show alternatives</Label>
          <Switch
            id="show-alternatives"
            checked={value.display.showAlternatives}
            onCheckedChange={(c) => setDisplay({ showAlternatives: c })}
            data-testid="switch-show-alternatives"
          />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="show-metadata-panel">Show metadata panel</Label>
          <Switch
            id="show-metadata-panel"
            checked={value.display.showMetadataPanel}
            onCheckedChange={(c) => setDisplay({ showMetadataPanel: c })}
            data-testid="switch-show-metadata-panel"
          />
        </div>
      </div>

      {/* ---- Cognitive Forcing & Blinding (expanded) ---- */}
      <CollapsibleSection
        title="Cognitive Forcing & Blinding"
        description="Control when AI reasoning, confidence scores, and resolution certificates are revealed to reviewers."
        defaultOpen={true}
        testid="blinding"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="select-ai-visibility">AI Evidence Visibility</Label>
            <Select
              value={resolved.blinding.aiVisibility}
              onValueChange={(v) => setBlinding({ aiVisibility: v as AiVisibility })}
            >
              <SelectTrigger id="select-ai-visibility" data-testid="select-ai-visibility">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AI_VISIBILITY_VALUES.map((vis) => (
                  <SelectItem key={vis} value={vis}>
                    {describeAiVisibility(vis)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Human-First Reveal requires Stage 1 commitment before unlocking AI evidence.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="select-queue-strategy">Queue Ordering Strategy</Label>
            <Select
              value={resolved.queueStrategy}
              onValueChange={(v) => setQueueStrategy(v as QueueStrategy)}
            >
              <SelectTrigger id="select-queue-strategy" data-testid="select-queue-strategy">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {QUEUE_STRATEGY_VALUES.map((qs) => (
                  <SelectItem key={qs} value={qs}>
                    {describeQueueStrategy(qs)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Controls how remaining items are prioritized in reviewer queues.
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between pt-1">
          <div className="space-y-0.5">
            <Label htmlFor="randomize-candidates">Randomize candidate order</Label>
            <p className="text-xs text-muted-foreground">
              Deterministic per-reviewer shuffle to reduce position bias in candidate selection.
            </p>
          </div>
          <Switch
            id="randomize-candidates"
            checked={resolved.blinding.randomizeCandidateOrder}
            onCheckedChange={(c) => setBlinding({ randomizeCandidateOrder: c })}
            data-testid="switch-randomize-candidates"
          />
        </div>
      </CollapsibleSection>

      {/* ---- Override Reason Taxonomy ---- */}
      <CollapsibleSection
        title="Override & Rejection Reason Taxonomy"
        description="Structured reason codes recorded when reviewers reject or override an automated mapping."
        defaultOpen={resolved.reasonTaxonomy.enabled}
        testid="reason-taxonomy"
      >
        <div className="flex items-center justify-between">
          <Label htmlFor="reason-taxonomy-enabled">Enable reason taxonomy</Label>
          <Switch
            id="reason-taxonomy-enabled"
            checked={resolved.reasonTaxonomy.enabled}
            onCheckedChange={(c) =>
              setReasonTaxonomy({
                enabled: c,
                codes:
                  resolved.reasonTaxonomy.codes.length > 0
                    ? resolved.reasonTaxonomy.codes
                    : DEFAULT_BIOMAPPER_REASON_CODES,
              })
            }
            data-testid="switch-reason-taxonomy-enabled"
          />
        </div>
        {resolved.reasonTaxonomy.enabled && (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label htmlFor="require-reason-on-reject">Require reason on rejection</Label>
                <p className="text-xs text-muted-foreground">
                  Enforces selecting at least one reason code before submitting a negative/override verdict.
                </p>
              </div>
              <Switch
                id="require-reason-on-reject"
                checked={resolved.reasonTaxonomy.requireReasonOnReject}
                onCheckedChange={(c) => setReasonTaxonomy({ requireReasonOnReject: c })}
                data-testid="switch-require-reason-on-reject"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">
                Active reason codes ({resolved.reasonTaxonomy.codes.length})
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {resolved.reasonTaxonomy.codes.map((rc) => (
                  <span
                    key={rc.code}
                    className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5 text-xs"
                  >
                    <span>{rc.label}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </CollapsibleSection>

      {/* ---- Calibration Warmups ---- */}
      <CollapsibleSection
        title="Calibration Warmups"
        description="Serve practice items with reference explanations before live review items."
        defaultOpen={resolved.calibration.enabled}
        testid="calibration"
      >
        <div className="flex items-center justify-between">
          <Label htmlFor="calibration-enabled">Enable calibration warmups</Label>
          <Switch
            id="calibration-enabled"
            checked={resolved.calibration.enabled}
            onCheckedChange={(c) => setCalibration({ enabled: c })}
            data-testid="switch-calibration-enabled"
          />
        </div>
        {resolved.calibration.enabled && (
          <div className="space-y-1 max-w-xs">
            <Label htmlFor="calibration-warmup-count">Warmup items per reviewer</Label>
            <Input
              id="calibration-warmup-count"
              type="number"
              min={0}
              max={20}
              value={resolved.calibration.warmupCount}
              onChange={(e) =>
                setCalibration({
                  warmupCount: Math.min(20, Math.max(0, parseInt(e.target.value, 10) || 0)),
                })
              }
              data-testid="input-warmup-count"
            />
          </div>
        )}
      </CollapsibleSection>

      {/* ---- Consensus Thresholds (collapsed) ---- */}
      <CollapsibleSection
        title="Consensus & Statistical Settings"
        description="How much agreement, how many votes, and which statistical method decide an item's evidence tier."
        defaultOpen={false}
        testid="consensus"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="select-consensus-method">Consensus method</Label>
            <Select
              value={resolved.consensus.method}
              onValueChange={(v) => setConsensus({ method: v as ConsensusMethod })}
            >
              <SelectTrigger id="select-consensus-method" data-testid="select-consensus-method">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONSENSUS_METHOD_VALUES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m === "dawid_skene" ? "Dawid-Skene EM Posterior" : "Agreement Threshold"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between pt-5">
            <Label htmlFor="include-unsure-alpha" className="text-xs">
              Include unsure in alpha
            </Label>
            <Switch
              id="include-unsure-alpha"
              checked={resolved.consensus.includeUnsureInAlpha}
              onCheckedChange={(c) => setConsensus({ includeUnsureInAlpha: c })}
              data-testid="switch-include-unsure-alpha"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label htmlFor="min-votes">Min votes</Label>
            <Input
              id="min-votes"
              type="number"
              min={1}
              value={value.consensus.minVotes}
              onChange={(e) => setConsensus({ minVotes: parseInt(e.target.value, 10) || 1 })}
              data-testid="input-min-votes"
            />
            <FieldError k="consensus.minVotes" />
            {value.consensus.minVotes >= 2 && (
              <p className="text-xs text-muted-foreground" data-testid="warning-min-votes">
                Needs {value.consensus.minVotes} distinct reviewers per item before
                consensus is computed (with fewer active reviewers, items remain in review).
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="confirm-pct">Confirm %</Label>
            <Input
              id="confirm-pct"
              type="number"
              min={0}
              max={100}
              value={value.consensus.confirmPct}
              onChange={(e) => setConsensus({ confirmPct: Number(e.target.value) })}
              data-testid="input-confirm-pct"
            />
            <FieldError k="consensus.confirmPct" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="reject-pct">Reject %</Label>
            <Input
              id="reject-pct"
              type="number"
              min={0}
              max={100}
              value={value.consensus.rejectPct}
              onChange={(e) => setConsensus({ rejectPct: Number(e.target.value) })}
              data-testid="input-reject-pct"
            />
            <FieldError k="consensus.rejectPct" />
          </div>
        </div>
        {mode === "numeric" && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="numeric-confirm">Numeric confirm threshold (mean ≥)</Label>
              <Input
                id="numeric-confirm"
                type="number"
                step="any"
                value={value.consensus.numericConfirmThreshold ?? ""}
                onChange={(e) =>
                  setConsensus({
                    numericConfirmThreshold: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                data-testid="input-numeric-confirm"
              />
              <FieldError k="consensus.numericConfirmThreshold" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="numeric-reject">Numeric reject threshold (mean ≤)</Label>
              <Input
                id="numeric-reject"
                type="number"
                step="any"
                value={value.consensus.numericRejectThreshold ?? ""}
                onChange={(e) =>
                  setConsensus({
                    numericRejectThreshold: e.target.value === "" ? undefined : Number(e.target.value),
                  })
                }
                data-testid="input-numeric-reject"
              />
              <FieldError k="consensus.numericRejectThreshold" />
            </div>
          </div>
        )}
      </CollapsibleSection>

      {/* ---- Import Options (collapsed) ---- */}
      <CollapsibleSection
        title="Import Options"
        description="Optional filtering applied when importing pairs (e.g. drop same-source pairs)."
        defaultOpen={false}
        testid="import"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-0.5">
            <Label htmlFor="source-prefix-filter">Drop same-source pairs</Label>
            <p className="text-xs text-muted-foreground">
              Pairs whose source and target IDs share one of these prefixes are skipped at
              import. Add the prefixes that identify each source (e.g. arivale_, ukbb_).
            </p>
          </div>
          <Switch
            id="source-prefix-filter"
            checked={value.import.sourcePrefixFilter}
            onCheckedChange={(c) => setImport({ sourcePrefixFilter: c })}
            data-testid="switch-source-prefix-filter"
          />
        </div>
        {value.import.sourcePrefixFilter && (
          <div className="space-y-2">
            <Label>Source prefixes</Label>
            {prefixes.map((p, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  value={p}
                  onChange={(e) => {
                    const next = [...prefixes];
                    next[idx] = e.target.value;
                    setImport({ sourcePrefixes: next });
                  }}
                  data-testid={`input-source-prefix-${idx}`}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setImport({ sourcePrefixes: prefixes.filter((_, i) => i !== idx) })}
                  data-testid={`button-remove-prefix-${idx}`}
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1"
              onClick={() => setImport({ sourcePrefixes: [...prefixes, ""] })}
              data-testid="button-add-prefix"
            >
              <Plus className="w-4 h-4" />
              Add prefix
            </Button>
            <FieldError k="import.sourcePrefixes" />
          </div>
        )}
      </CollapsibleSection>
    </div>
  );
}
