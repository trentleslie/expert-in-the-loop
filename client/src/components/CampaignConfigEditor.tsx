import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, X, Sparkles, Save, Loader2 } from "lucide-react";
import { ScoringControls } from "@/components/ScoringControls";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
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
import type { CampaignTemplate } from "@shared/schema";
import { humanizeIdentifier } from "@/lib/competitionHelpers";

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
  return <h4 className="text-sm font-semibold text-[#0B152D]">{children}</h4>;
}

function SectionDescription({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

export function CampaignConfigEditor({
  value,
  onChange,
  onTemplateApplied,
}: {
  value: CampaignConfig;
  onChange: (next: CampaignConfig) => void;
  onTemplateApplied?: (template: CampaignTemplate) => void;
}) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const resolved = resolveCampaignConfig(value);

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

  const [newReasonCode, setNewReasonCode] = useState("");
  const [newReasonLabel, setNewReasonLabel] = useState("");
  const [templateName, setTemplateName] = useState("");

  const { data: templates = [] } = useQuery<CampaignTemplate[]>({
    queryKey: ["/api/campaign-templates"],
  });

  const saveTemplateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/campaign-templates", {
        name: templateName.trim(),
        description: `Custom ${humanizeIdentifier(value.scoring.mode)} preset`,
        config: resolved,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: "Template saved", description: `Saved "${templateName.trim()}" for reuse.` });
      setTemplateName("");
      qc.invalidateQueries({ queryKey: ["/api/campaign-templates"] });
    },
    onError: (err: Error) => {
      toast({
        title: "Could not save template",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const mode = value.scoring.mode;

  const applyTemplate = (templateId: string) => {
    const tpl = templates.find((t) => t.id === templateId);
    if (!tpl) return;
    const nextCfg = resolveCampaignConfig(tpl.config);
    onChange(nextCfg);
    onTemplateApplied?.(tpl);
    toast({
      title: `Preset applied: ${tpl.name}`,
      description: `Scoring (${humanizeIdentifier(nextCfg.scoring.mode)}), blinding (${humanizeIdentifier(nextCfg.blinding.aiVisibility)}), reason taxonomy, and calibration updated.`,
    });
  };

  const setScoring = (scoring: CampaignConfig["scoring"]) => {
    if (scoring.mode === "binary") setSavedBinary(scoring);
    else if (scoring.mode === "numeric") setSavedNumeric(scoring);
    else if (scoring.mode === "partition") setSavedPartition(scoring);
    else if (scoring.mode === "exclusion") setSavedExclusion(scoring);
    else if (scoring.mode === "sssom_relation") setSavedSssom(scoring);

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
          numericConfirmThreshold:
            value.consensus.numericConfirmThreshold ?? defaults.numericConfirmThreshold,
          numericRejectThreshold:
            value.consensus.numericRejectThreshold ?? defaults.numericRejectThreshold,
        },
      });
      return;
    }
    onChange({ ...value, scoring: restored });
  };

  const setConsensus = (patch: Partial<CampaignConfig["consensus"]>) =>
    onChange({ ...value, consensus: { ...resolved.consensus, ...patch } });
  const setDisplay = (patch: Partial<CampaignConfig["display"]>) =>
    onChange({ ...value, display: { ...resolved.display, ...patch } });
  const setImport = (patch: Partial<CampaignConfig["import"]>) =>
    onChange({ ...value, import: { ...resolved.import, ...patch } });
  const setBlinding = (patch: Partial<NonNullable<CampaignConfig["blinding"]>>) =>
    onChange({ ...value, blinding: { ...resolved.blinding, ...patch } });
  const setReasonTaxonomy = (patch: Partial<NonNullable<CampaignConfig["reasonTaxonomy"]>>) =>
    onChange({ ...value, reasonTaxonomy: { ...resolved.reasonTaxonomy, ...patch } });
  const setCalibration = (patch: Partial<NonNullable<CampaignConfig["calibration"]>>) =>
    onChange({ ...value, calibration: { ...resolved.calibration, ...patch } });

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
    return msg ? (
      <p className="text-xs text-destructive" data-testid={`config-error-${k}`}>
        {msg}
      </p>
    ) : null;
  };

  const numericLabels =
    mode === "numeric" ? (value.scoring as NumericScoring).numeric.labels ?? {} : {};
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
  const reasonCodes = resolved.reasonTaxonomy.codes;

  const handleAddReasonCode = () => {
    const code = newReasonCode.trim().toLowerCase().replace(/\s+/g, "_");
    const label = newReasonLabel.trim();
    if (!code || !label) return;
    if (reasonCodes.some((r) => r.code === code)) return;
    setReasonTaxonomy({
      codes: [...reasonCodes, { code, label, semapv: "semapv:ManualMappingCuration" }],
    });
    setNewReasonCode("");
    setNewReasonLabel("");
  };

  return (
    <div className="space-y-3" data-testid="campaign-config-editor">
      {/* Template Preset Strip */}
      <div className="rounded-md border border-[#113682]/20 bg-[#FAFBFD] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#113682]" />
            <SectionHeading>Template Presets</SectionHeading>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Populates scoring, blinding, reason taxonomy, and calibration
          </span>
        </div>
        {templates.length > 0 ? (
          <div className="flex flex-wrap gap-1.5" data-testid="template-preset-list">
            {templates.map((tpl) => (
              <Button
                key={tpl.id}
                type="button"
                variant="outline"
                size="sm"
                className="h-7 px-2.5 text-xs bg-white hover:border-[#113682]"
                onClick={() => applyTemplate(tpl.id)}
                data-testid={`button-apply-template-${tpl.id}`}
              >
                {tpl.name}
              </Button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No saved templates yet.</p>
        )}
      </div>

      {/* Unified Tabbed Studio */}
      <Tabs defaultValue="scoring" className="w-full">
        <TabsList className="grid grid-cols-4 w-full h-9">
          <TabsTrigger value="scoring" className="text-xs" data-testid="tab-config-scoring">
            Scoring
          </TabsTrigger>
          <TabsTrigger value="blinding" className="text-xs" data-testid="tab-config-blinding">
            Blinding &amp; Warmups
          </TabsTrigger>
          <TabsTrigger value="reasons" className="text-xs" data-testid="tab-config-reasons">
            Reasons &amp; Consensus
          </TabsTrigger>
          <TabsTrigger value="display" className="text-xs" data-testid="tab-config-display">
            Display &amp; Import
          </TabsTrigger>
        </TabsList>

        {/* Tab 1: Scoring Mode & Labels */}
        <TabsContent value="scoring" className="space-y-3 pt-2">
          <div className="space-y-3 border border-border rounded-md p-3 bg-white">
            <SectionHeading>Scoring Mode</SectionHeading>
            <RadioGroup
              value={mode}
              onValueChange={(v) => handleModeChange(v as ScoringMode)}
              className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
            >
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs">
                <RadioGroupItem value="binary" id="mode-binary" data-testid="radio-mode-binary" />
                <span>Binary (match / no match / unsure)</span>
              </label>
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs">
                <RadioGroupItem value="numeric" id="mode-numeric" data-testid="radio-mode-numeric" />
                <span>Numeric (scored range)</span>
              </label>
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs">
                <RadioGroupItem
                  value="partition"
                  id="mode-partition"
                  data-testid="radio-mode-partition"
                />
                <span>Partition (split over-merges)</span>
              </label>
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs">
                <RadioGroupItem
                  value="exclusion"
                  id="mode-exclusion"
                  data-testid="radio-mode-exclusion"
                />
                <span>Exclusion (flag non-members)</span>
              </label>
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs">
                <RadioGroupItem
                  value="candidate_selection"
                  id="mode-candidate-selection"
                  data-testid="radio-mode-candidate-selection"
                />
                <span>Candidate Selection (pick top candidate)</span>
              </label>
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs">
                <RadioGroupItem
                  value="sssom_relation"
                  id="mode-sssom-relation"
                  data-testid="radio-mode-sssom-relation"
                />
                <span>SSSOM Relation (exact / close / broad)</span>
              </label>
              <label className="flex items-center gap-2 rounded border border-border px-2.5 py-2 cursor-pointer text-xs sm:col-span-2">
                <RadioGroupItem
                  value="certificate_review"
                  id="mode-certificate-review"
                  data-testid="radio-mode-certificate-review"
                />
                <span>Certificate Review (audit ResolutionCertificate verdict)</span>
              </label>
            </RadioGroup>

            {/* Mode-specific options */}
            <div className="space-y-2.5 pt-2 border-t border-border">
              {mode === "binary" ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="space-y-1">
                    <Label htmlFor="label-negative" className="text-xs">
                      Negative label
                    </Label>
                    <Input
                      id="label-negative"
                      className="h-8 text-xs"
                      value={(value.scoring as BinaryScoring).binary.labels.negative}
                      onChange={(e) =>
                        setScoring({
                          mode: "binary",
                          binary: {
                            labels: {
                              ...(value.scoring as BinaryScoring).binary.labels,
                              negative: e.target.value,
                            },
                          },
                        })
                      }
                      data-testid="input-label-negative"
                    />
                    <FieldError k="scoring.binary.labels.negative" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="label-neutral" className="text-xs">
                      Neutral label
                    </Label>
                    <Input
                      id="label-neutral"
                      className="h-8 text-xs"
                      value={(value.scoring as BinaryScoring).binary.labels.neutral}
                      onChange={(e) =>
                        setScoring({
                          mode: "binary",
                          binary: {
                            labels: {
                              ...(value.scoring as BinaryScoring).binary.labels,
                              neutral: e.target.value,
                            },
                          },
                        })
                      }
                      data-testid="input-label-neutral"
                    />
                    <FieldError k="scoring.binary.labels.neutral" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="label-positive" className="text-xs">
                      Positive label
                    </Label>
                    <Input
                      id="label-positive"
                      className="h-8 text-xs"
                      value={(value.scoring as BinaryScoring).binary.labels.positive}
                      onChange={(e) =>
                        setScoring({
                          mode: "binary",
                          binary: {
                            labels: {
                              ...(value.scoring as BinaryScoring).binary.labels,
                              positive: e.target.value,
                            },
                          },
                        })
                      }
                      data-testid="input-label-positive"
                    />
                    <FieldError k="scoring.binary.labels.positive" />
                  </div>
                </div>
              ) : mode === "numeric" ? (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2.5 max-w-xs">
                    <div className="space-y-1">
                      <Label htmlFor="numeric-min" className="text-xs">
                        Min
                      </Label>
                      <Input
                        id="numeric-min"
                        type="number"
                        className="h-8 text-xs"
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
                      <Label htmlFor="numeric-max" className="text-xs">
                        Max
                      </Label>
                      <Input
                        id="numeric-max"
                        type="number"
                        className="h-8 text-xs"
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
                  <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                    {(() => {
                      const { min, max } = (value.scoring as NumericScoring).numeric;
                      const range: number[] = [];
                      if (max >= min && max - min <= 20) {
                        for (let i = min; i <= max; i++) range.push(i);
                      }
                      return range.map((n) => (
                        <div key={n} className="flex items-center gap-2">
                          <span className="w-6 text-xs tabular-nums text-muted-foreground">{n}</span>
                          <Input
                            className="h-7 text-xs"
                            value={numericLabels[String(n)] ?? ""}
                            placeholder={`Optional label for ${n}`}
                            onChange={(e) => setNumericLabel(String(n), e.target.value)}
                            data-testid={`input-numeric-label-${n}`}
                          />
                        </div>
                      ));
                    })()}
                  </div>
                </div>
              ) : mode === "partition" ? (
                <div className="space-y-1 max-w-xs">
                  <Label htmlFor="partition-max-groups" className="text-xs">
                    Max concept groups
                  </Label>
                  <Input
                    id="partition-max-groups"
                    type="number"
                    min={2}
                    max={26}
                    className="h-8 text-xs"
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
              ) : mode === "sssom_relation" ? (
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
                  <Label htmlFor="sssom-exact-only" className="text-xs cursor-pointer">
                    Restrict predicates to exactMatch / no_match / unsure only
                  </Label>
                </div>
              ) : (
                <SectionDescription>
                  {mode === "exclusion"
                    ? "Reviewers check member variables that do not belong to the unified concept."
                    : mode === "candidate_selection"
                      ? "Reviewers choose from ranked candidates or select a structured disposition."
                      : "Reviewers audit ResolutionCertificate provenance and record a verdict."}
                </SectionDescription>
              )}

              {/* Read-only preview */}
              <div className="rounded-md border border-dashed border-border p-3 bg-[#FAFBFD] space-y-1.5">
                <p className="text-[11px] font-medium text-muted-foreground">
                  Reviewer control preview
                </p>
                <div className="pointer-events-none opacity-90" data-testid="config-preview">
                  <ScoringControls
                    scoring={value.scoring}
                    compact
                    hideCertificateCard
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
        </TabsContent>

        {/* Tab 2: Blinding, Cognitive Forcing & Calibration Warmups */}
        <TabsContent value="blinding" className="space-y-3 pt-2">
          <div className="border border-border rounded-md p-3 bg-white space-y-3">
            <SectionHeading>AI Visibility &amp; Cognitive Forcing</SectionHeading>
            <SectionDescription>
              Control whether AI reasoning, confidence, and certificates are shown immediately,
              hidden permanently, or revealed only after Stage 1 commitment.
            </SectionDescription>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {AI_VISIBILITY_VALUES.map((vis) => {
                const active = resolved.blinding.aiVisibility === vis;
                return (
                  <Button
                    key={vis}
                    type="button"
                    variant={active ? "default" : "outline"}
                    size="sm"
                    className="h-auto py-2 px-2.5 flex-col items-start text-left"
                    onClick={() => setBlinding({ aiVisibility: vis as AiVisibility })}
                    data-testid={`button-ai-visibility-${vis}`}
                  >
                    <span className="text-xs font-semibold">{humanizeIdentifier(vis)}</span>
                    <span className="text-[10px] opacity-80 font-normal">
                      {vis === "always_show"
                        ? "Show AI evidence up front"
                        : vis === "human_first_reveal"
                          ? "2-stage lock before reveal"
                          : "Never show AI evidence"}
                    </span>
                  </Button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1">
              <div>
                <Label htmlFor="randomize-candidates" className="text-xs font-medium">
                  Randomize candidate order
                </Label>
                <p className="text-[11px] text-muted-foreground">
                  Deterministic per-user shuffle to reduce rank-position bias.
                </p>
              </div>
              <Switch
                id="randomize-candidates"
                checked={resolved.blinding.randomizeCandidateOrder}
                onCheckedChange={(c) => setBlinding({ randomizeCandidateOrder: c })}
                data-testid="switch-randomize-candidates"
              />
            </div>
          </div>

          <div className="border border-border rounded-md p-3 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <SectionHeading>Calibration Warmups</SectionHeading>
                <SectionDescription>
                  Serve practice items with reference explanations before live review.
                </SectionDescription>
              </div>
              <Switch
                id="calibration-enabled"
                checked={resolved.calibration.enabled}
                onCheckedChange={(c) => setCalibration({ enabled: c })}
                data-testid="switch-calibration-enabled"
              />
            </div>

            {resolved.calibration.enabled && (
              <div className="max-w-xs space-y-1">
                <Label htmlFor="warmup-count" className="text-xs">
                  Warmup items per reviewer
                </Label>
                <Input
                  id="warmup-count"
                  type="number"
                  min={0}
                  max={20}
                  className="h-8 text-xs font-mono"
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

            <div className="space-y-1 pt-2 border-t border-border">
              <Label htmlFor="queue-strategy" className="text-xs font-medium">
                Queue Assignment Strategy
              </Label>
              <Select
                value={resolved.queueStrategy}
                onValueChange={(v) => onChange({ ...value, queueStrategy: v as QueueStrategy })}
              >
                <SelectTrigger id="queue-strategy" className="h-8 text-xs" data-testid="select-queue-strategy">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {QUEUE_STRATEGY_VALUES.map((q) => (
                    <SelectItem key={q} value={q}>
                      {humanizeIdentifier(q)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </TabsContent>

        {/* Tab 3: Reason Taxonomy & Consensus */}
        <TabsContent value="reasons" className="space-y-3 pt-2">
          <div className="border border-border rounded-md p-3 bg-white space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <SectionHeading>Override &amp; Rejection Reason Taxonomy</SectionHeading>
                <SectionDescription>
                  Structured reason codes attached to reviewer overrides and rejections.
                </SectionDescription>
              </div>
              <Switch
                id="reason-taxonomy-enabled"
                checked={resolved.reasonTaxonomy.enabled}
                onCheckedChange={(c) =>
                  setReasonTaxonomy({
                    enabled: c,
                    codes:
                      reasonCodes.length > 0 ? reasonCodes : DEFAULT_BIOMAPPER_REASON_CODES,
                  })
                }
                data-testid="switch-reason-taxonomy-enabled"
              />
            </div>

            {resolved.reasonTaxonomy.enabled && (
              <>
                <div className="flex items-center justify-between border-t border-border pt-2">
                  <Label htmlFor="require-reason-on-reject" className="text-xs">
                    Require at least one reason code on rejection / override
                  </Label>
                  <Switch
                    id="require-reason-on-reject"
                    checked={resolved.reasonTaxonomy.requireReasonOnReject}
                    onCheckedChange={(c) => setReasonTaxonomy({ requireReasonOnReject: c })}
                    data-testid="switch-require-reason-on-reject"
                  />
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {reasonCodes.map((rc) => (
                    <Badge
                      key={rc.code}
                      variant="secondary"
                      className="text-[11px] gap-1 font-normal py-0.5"
                    >
                      <span>{rc.label}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setReasonTaxonomy({
                            codes: reasonCodes.filter((c) => c.code !== rc.code),
                          })
                        }
                        aria-label={`Remove ${rc.label}`}
                        className="opacity-60 hover:opacity-100"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </Badge>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                  <Input
                    className="h-8 text-xs font-mono sm:col-span-4"
                    placeholder="code_key"
                    value={newReasonCode}
                    onChange={(e) => setNewReasonCode(e.target.value)}
                  />
                  <Input
                    className="h-8 text-xs sm:col-span-6"
                    placeholder="Human-readable reason label"
                    value={newReasonLabel}
                    onChange={(e) => setNewReasonLabel(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs sm:col-span-2"
                    onClick={handleAddReasonCode}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </>
            )}
          </div>

          <div className="border border-border rounded-md p-3 bg-white space-y-3">
            <SectionHeading>Consensus &amp; Reliability Method</SectionHeading>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor="consensus-method" className="text-xs">
                  Method
                </Label>
                <Select
                  value={resolved.consensus.method}
                  onValueChange={(v) => setConsensus({ method: v as ConsensusMethod })}
                >
                  <SelectTrigger id="consensus-method" className="h-8 text-xs" data-testid="select-consensus-method">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CONSENSUS_METHOD_VALUES.map((m) => (
                      <SelectItem key={m} value={m}>
                        {humanizeIdentifier(m)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="min-votes" className="text-xs">
                  Min votes
                </Label>
                <Input
                  id="min-votes"
                  type="number"
                  min={1}
                  className="h-8 text-xs font-mono"
                  value={value.consensus.minVotes}
                  onChange={(e) => setConsensus({ minVotes: parseInt(e.target.value, 10) || 1 })}
                  data-testid="input-min-votes"
                />
                <FieldError k="consensus.minVotes" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="confirm-pct" className="text-xs">
                  Confirm %
                </Label>
                <Input
                  id="confirm-pct"
                  type="number"
                  min={0}
                  max={100}
                  className="h-8 text-xs font-mono"
                  value={value.consensus.confirmPct}
                  onChange={(e) => setConsensus({ confirmPct: Number(e.target.value) })}
                  data-testid="input-confirm-pct"
                />
                <FieldError k="consensus.confirmPct" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reject-pct" className="text-xs">
                  Reject %
                </Label>
                <Input
                  id="reject-pct"
                  type="number"
                  min={0}
                  max={100}
                  className="h-8 text-xs font-mono"
                  value={value.consensus.rejectPct}
                  onChange={(e) => setConsensus({ rejectPct: Number(e.target.value) })}
                  data-testid="input-reject-pct"
                />
                <FieldError k="consensus.rejectPct" />
              </div>
            </div>

            {mode === "numeric" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <div className="space-y-1">
                  <Label htmlFor="numeric-confirm" className="text-xs">
                    Numeric confirm threshold (mean &gt;=)
                  </Label>
                  <Input
                    id="numeric-confirm"
                    type="number"
                    step="any"
                    className="h-8 text-xs font-mono"
                    value={value.consensus.numericConfirmThreshold ?? ""}
                    onChange={(e) =>
                      setConsensus({
                        numericConfirmThreshold:
                          e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    data-testid="input-numeric-confirm"
                  />
                  <FieldError k="consensus.numericConfirmThreshold" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="numeric-reject" className="text-xs">
                    Numeric reject threshold (mean &lt;=)
                  </Label>
                  <Input
                    id="numeric-reject"
                    type="number"
                    step="any"
                    className="h-8 text-xs font-mono"
                    value={value.consensus.numericRejectThreshold ?? ""}
                    onChange={(e) =>
                      setConsensus({
                        numericRejectThreshold:
                          e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    data-testid="input-numeric-reject"
                  />
                  <FieldError k="consensus.numericRejectThreshold" />
                </div>
              </div>
            )}
          </div>
        </TabsContent>

        {/* Tab 4: Display, Import & Save Template */}
        <TabsContent value="display" className="space-y-3 pt-2">
          <div className="border border-border rounded-md p-3 bg-white space-y-2.5">
            <SectionHeading>Display Options</SectionHeading>
            <div className="flex items-center justify-between">
              <Label htmlFor="show-external-links" className="text-xs">
                Show external links
              </Label>
              <Switch
                id="show-external-links"
                checked={value.display.showExternalLinks}
                onCheckedChange={(c) => setDisplay({ showExternalLinks: c })}
                data-testid="switch-show-external-links"
              />
            </div>
            {value.display.showExternalLinks && (
              <div className="space-y-1">
                <Label htmlFor="link-template" className="text-xs">
                  Link template
                </Label>
                <Input
                  id="link-template"
                  className="h-8 text-xs font-mono"
                  value={value.display.linkTemplate ?? ""}
                  placeholder="https://example.org/{targetId}"
                  onChange={(e) => setDisplay({ linkTemplate: e.target.value || undefined })}
                  data-testid="input-link-template"
                />
                <FieldError k="display.linkTemplate" />
              </div>
            )}
            <div className="flex items-center justify-between">
              <Label htmlFor="show-alternatives" className="text-xs">
                Show alternative match input
              </Label>
              <Switch
                id="show-alternatives"
                checked={value.display.showAlternatives}
                onCheckedChange={(c) => setDisplay({ showAlternatives: c })}
                data-testid="switch-show-alternatives"
              />
            </div>
            <div className="flex items-center justify-between">
              <Label htmlFor="show-metadata-panel" className="text-xs">
                Show entity metadata panel
              </Label>
              <Switch
                id="show-metadata-panel"
                checked={value.display.showMetadataPanel}
                onCheckedChange={(c) => setDisplay({ showMetadataPanel: c })}
                data-testid="switch-show-metadata-panel"
              />
            </div>
          </div>

          <div className="border border-border rounded-md p-3 bg-white space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <SectionHeading>Drop Same-Source Pairs on Import</SectionHeading>
                <SectionDescription>
                  Skip pairs whose source and target IDs share a configured prefix.
                </SectionDescription>
              </div>
              <Switch
                id="source-prefix-filter"
                checked={value.import.sourcePrefixFilter}
                onCheckedChange={(c) => setImport({ sourcePrefixFilter: c })}
                data-testid="switch-source-prefix-filter"
              />
            </div>
            {value.import.sourcePrefixFilter && (
              <div className="space-y-1.5">
                {prefixes.map((p, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <Input
                      className="h-8 text-xs font-mono"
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
                      className="h-8 w-8"
                      onClick={() =>
                        setImport({ sourcePrefixes: prefixes.filter((_, i) => i !== idx) })
                      }
                      data-testid={`button-remove-prefix-${idx}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => setImport({ sourcePrefixes: [...prefixes, ""] })}
                  data-testid="button-add-prefix"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add prefix
                </Button>
                <FieldError k="import.sourcePrefixes" />
              </div>
            )}
          </div>

          {/* Save current config as reusable template */}
          <div className="border border-border rounded-md p-3 bg-[#FAFBFD] space-y-2">
            <SectionHeading>Save Current Settings as Reusable Template</SectionHeading>
            <div className="flex items-center gap-2">
              <Input
                className="h-8 text-xs bg-white"
                placeholder="Template name (e.g., BioMapper Strict Reveal)"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                data-testid="input-save-campaign-template-name"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs gap-1.5 shrink-0"
                disabled={!templateName.trim() || saveTemplateMutation.isPending}
                onClick={() => saveTemplateMutation.mutate()}
                data-testid="button-save-campaign-template"
              >
                {saveTemplateMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Save className="w-3.5 h-3.5" />
                )}
                Save Preset
              </Button>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
