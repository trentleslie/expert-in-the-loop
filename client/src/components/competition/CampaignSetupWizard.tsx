import { useState, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { CampaignConfigEditor } from "@/components/CampaignConfigEditor";
import { SampleSizePlanner, type StudyPlanValues } from "@/components/competition/SampleSizePlanner";
import { canDirectUploadTabular } from "@/lib/competitionHelpers";
import {
  DEFAULT_CAMPAIGN_CONFIG,
  campaignConfigSchema,
  resolveCampaignConfig,
  type CampaignConfig,
} from "@shared/campaignConfig";
import { normalizeBiomapperPayload } from "@shared/biomapperIngest";
import type { CampaignTemplate } from "@shared/schema";
import type { SampleSizeResponse } from "@shared/statsTypes";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  FileUp,
  Layers,
  Loader2,
  Plus,
  Rocket,
  Sparkles,
  X,
} from "lucide-react";

type WizardStep = 1 | 2 | 3 | 4;

type StagedUploadSummary = {
  file: File;
  format: string;
  itemCount: number;
  unmappedCount: number;
  warmupCount: number;
  sentinelCount: number;
  sampleItems: { sourceText: string; targetText: string | null; itemShape: string }[];
};

const STEPS: { id: WizardStep; title: string }[] = [
  { id: 1, title: "Template & Details" },
  { id: 2, title: "Upload Items" },
  { id: 3, title: "Scoring & Blinding" },
  { id: 4, title: "Sample Size & Launch" },
];

function parseDelimitedPreview(text: string): { columns: string[]; rowCount: number; samples: { sourceText: string; targetText: string | null; itemShape: string }[] } {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return { columns: [], rowCount: 0, samples: [] };
  const firstLine = lines[0];
  const delim = (firstLine.match(/\t/g) || []).length > (firstLine.match(/,/g) || []).length ? "\t" : ",";
  const columns = firstLine.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""));
  const srcIdx = columns.findIndex((c) =>
    ["source_text", "sourcetext", "a_name", "left_name", "name"].includes(c.toLowerCase()),
  );
  const tgtIdx = columns.findIndex((c) =>
    ["target_text", "targettext", "b_name", "right_name"].includes(c.toLowerCase()),
  );
  const samples = lines.slice(1, 4).map((line) => {
    const parts = line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""));
    const src = srcIdx >= 0 ? parts[srcIdx] || parts[0] || "Item" : parts[0] || "Item";
    const tgt = tgtIdx >= 0 && parts[tgtIdx] ? parts[tgtIdx] : null;
    return {
      sourceText: src,
      targetText: tgt,
      itemShape: tgt ? "pair" : "unmapped",
    };
  });
  return { columns, rowCount: Math.max(0, lines.length - 1), samples };
}

export function CampaignSetupWizard({
  onSuccess,
  triggerLabel = "New Campaign Wizard",
  defaultOpen = false,
}: {
  onSuccess: () => void;
  triggerLabel?: string;
  defaultOpen?: boolean;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(defaultOpen);
  const [step, setStep] = useState<WizardStep>(1);

  // Step 1 state
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("custom");
  const [name, setName] = useState("");
  const [campaignType, setCampaignType] = useState("biomapper_review");
  const [description, setDescription] = useState("");
  const [instructions, setInstructions] = useState("");

  // Step 2 state
  const [stagedUpload, setStagedUpload] = useState<StagedUploadSummary | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Step 3 state
  const [config, setConfig] = useState<CampaignConfig>(DEFAULT_CAMPAIGN_CONFIG);

  // Step 4 state
  const [sampleSizeResult, setSampleSizeResult] = useState<SampleSizeResponse | null>(null);

  const { data: templates = [], isLoading: templatesLoading } = useQuery<CampaignTemplate[]>({
    queryKey: ["/api/campaign-templates"],
    enabled: open,
  });

  const resetWizard = () => {
    setStep(1);
    setSelectedTemplateId("custom");
    setName("");
    setCampaignType("biomapper_review");
    setDescription("");
    setInstructions("");
    setStagedUpload(null);
    setUploadError(null);
    setConfig(DEFAULT_CAMPAIGN_CONFIG);
    setSampleSizeResult(null);
  };

  const applyTemplate = (template: CampaignTemplate | null) => {
    if (!template) {
      setSelectedTemplateId("custom");
      setConfig(DEFAULT_CAMPAIGN_CONFIG);
      return;
    }
    setSelectedTemplateId(template.id);
    const resolved = resolveCampaignConfig(template.config);
    setConfig(resolved);
    if (!campaignType.trim() || campaignType === "biomapper_review") {
      setCampaignType(resolved.scoring.mode);
    }
  };

  const handleFileSelected = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setStagedUpload(null);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const text = String(e.target?.result ?? "");
      const trimmed = text.trim();
      const isJson =
        file.name.toLowerCase().endsWith(".json") ||
        trimmed.startsWith("{") ||
        trimmed.startsWith("[");

      if (isJson) {
        try {
          const parsed = JSON.parse(text) as unknown;
          const normalized = normalizeBiomapperPayload(parsed, {
            campaignId: "preview",
            defaultPairType: campaignType || "custom",
          });
          if (normalized.pairs.length === 0) {
            setUploadError("No valid items found in this JSON file.");
            setStagedUpload(null);
            return;
          }
          setStagedUpload({
            file,
            format: normalized.format,
            itemCount: normalized.pairs.length,
            unmappedCount: normalized.pairs.filter((p) => !p.targetId).length,
            warmupCount: normalized.pairs.filter((p) => p.isWarmup).length,
            sentinelCount: normalized.pairs.filter((p) => p.isSentinel).length,
            sampleItems: normalized.pairs.slice(0, 3).map((p) => ({
              sourceText: p.sourceText,
              targetText: p.targetText ?? null,
              itemShape: String(p.itemShape ?? "pair"),
            })),
          });
        } catch (err) {
          setUploadError(err instanceof Error ? err.message : "Invalid JSON file.");
          setStagedUpload(null);
        }
        return;
      }

      const preview = parseDelimitedPreview(text);
      if (preview.rowCount === 0) {
        setUploadError("No data rows found in this tabular file.");
        setStagedUpload(null);
        return;
      }
      const schema = canDirectUploadTabular(preview.columns);
      setStagedUpload({
        file,
        format: schema.detectedSchema,
        itemCount: preview.rowCount,
        unmappedCount: preview.samples.filter((s) => !s.targetText).length,
        warmupCount: 0,
        sentinelCount: 0,
        sampleItems: preview.samples,
      });
    };
    reader.readAsText(file);
  };

  const launchMutation = useMutation({
    mutationFn: async ({ activate }: { activate: boolean }) => {
      const parsedCfg = campaignConfigSchema.safeParse(config);
      if (!parsedCfg.success) {
        throw new Error(parsedCfg.error.issues[0]?.message || "Invalid campaign configuration.");
      }

      const createRes = await apiRequest("POST", "/api/campaigns", {
        name: name.trim(),
        description: description.trim() || undefined,
        campaignType: campaignType.trim(),
        instructions: instructions.trim() || undefined,
        config: parsedCfg.data,
      });
      const created = (await createRes.json()) as { id: string; name: string };

      let uploadedCount = 0;
      if (stagedUpload) {
        const formData = new FormData();
        formData.append("file", stagedUpload.file);
        const uploadRes = await fetch(`/api/campaigns/${created.id}/pairs`, {
          method: "POST",
          body: formData,
          credentials: "include",
        });
        if (!uploadRes.ok) {
          const errText = await uploadRes.text();
          throw new Error(`Campaign created, but upload failed: ${errText}`);
        }
        const uploadData = (await uploadRes.json()) as { count?: number };
        uploadedCount = uploadData.count ?? stagedUpload.itemCount;
      }

      if (activate) {
        await apiRequest("PATCH", `/api/campaigns/${created.id}`, { status: "active" });
      }

      return { created, uploadedCount, activate };
    },
    onSuccess: ({ created, uploadedCount, activate }) => {
      toast({
        title: activate ? "Campaign launched" : "Campaign created as draft",
        description:
          uploadedCount > 0
            ? `"${created.name}" is ready with ${uploadedCount} imported items.`
            : `"${created.name}" created. You can upload items at any time.`,
      });
      setOpen(false);
      resetWizard();
      onSuccess();
    },
    onError: (err: Error) => {
      toast({
        title: "Setup failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  const handlePlanChange = (values: StudyPlanValues, res: SampleSizeResponse | null) => {
    setSampleSizeResult(res);
    setConfig((prev) => ({
      ...prev,
      studyPlan: values,
    }));
  };

  const step1Valid = name.trim().length > 0 && campaignType.trim().length > 0;
  const configValid = campaignConfigSchema.safeParse(config).success;
  const resolvedCfg = resolveCampaignConfig(config);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) resetWizard();
      }}
    >
      <DialogTrigger asChild>
        <Button
          className="gap-2 bg-[#113682] hover:bg-[#0d2b69] text-white"
          data-testid="button-create-campaign"
        >
          <Plus className="w-4 h-4" />
          {triggerLabel}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold text-[#0B152D]">
            Guided Campaign Setup Wizard
          </DialogTitle>
          <DialogDescription>
            Configure a verification campaign in 4 focused steps: preset template, item upload, cognitive forcing, and sample-size target.
          </DialogDescription>
        </DialogHeader>

        {/* Linear 4-step stepper */}
        <div className="grid grid-cols-4 gap-2 py-2 border-y border-border" data-testid="wizard-stepper">
          {STEPS.map((s) => {
            const done = step > s.id;
            const current = step === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  if (s.id < step || (s.id > 1 && step1Valid)) {
                    setStep(s.id);
                  }
                }}
                className={`flex items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors ${
                  current
                    ? "bg-[#113682] text-white"
                    : done
                      ? "bg-[#005B33]/10 text-[#005B33]"
                      : "bg-[#F4F6FA] text-muted-foreground"
                }`}
                data-testid={`wizard-step-tab-${s.id}`}
              >
                <span
                  className={`w-5 h-5 rounded-full flex items-center justify-center text-xs font-mono font-semibold shrink-0 ${
                    current
                      ? "bg-white text-[#113682]"
                      : done
                        ? "bg-[#005B33] text-white"
                        : "bg-white text-muted-foreground border border-border"
                  }`}
                >
                  {done ? <Check className="w-3 h-3" /> : s.id}
                </span>
                <span className="text-xs font-medium truncate">{s.title}</span>
              </button>
            );
          })}
        </div>

        {/* Step 1: Template & Details */}
        {step === 1 && (
          <div className="space-y-5 py-2" data-testid="wizard-step-1">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Preset Template
                </Label>
                <span className="text-xs text-muted-foreground">
                  Applies scoring, blinding, reason taxonomy, and calibration defaults
                </span>
              </div>
              {templatesLoading ? (
                <div className="text-xs text-muted-foreground py-2">Loading preset templates...</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => applyTemplate(null)}
                    className={`rounded-lg border p-3 text-left transition-colors ${
                      selectedTemplateId === "custom"
                        ? "border-[#113682] bg-[#113682]/5"
                        : "border-border bg-white hover:bg-[#FAFBFD]"
                    }`}
                    data-testid="template-card-custom"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[#0B152D]">Blank / Custom</span>
                      <Badge variant="outline" className="text-[10px] font-mono">binary</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      Start from default binary match validation and customize every setting.
                    </p>
                  </button>
                  {templates.map((tpl) => {
                    const tplCfg = resolveCampaignConfig(tpl.config);
                    const isSelected = selectedTemplateId === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className={`rounded-lg border p-3 text-left transition-colors ${
                          isSelected
                            ? "border-[#113682] bg-[#113682]/5"
                            : "border-border bg-white hover:bg-[#FAFBFD]"
                        }`}
                        data-testid={`template-card-${tpl.id}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#0B152D] truncate">
                            {tpl.name}
                          </span>
                          <Badge variant="outline" className="text-[10px] font-mono shrink-0">
                            {tplCfg.scoring.mode}
                          </Badge>
                        </div>
                        {tpl.description && (
                          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                            {tpl.description}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1 mt-2">
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F4F6FA] text-[#113682]">
                            {tplCfg.blinding.aiVisibility}
                          </span>
                          {tplCfg.reasonTaxonomy.enabled && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#F4F6FA] text-[#0B152D]">
                              reasons{tplCfg.reasonTaxonomy.requireReasonOnReject ? " (req)" : ""}
                            </span>
                          )}
                          {tplCfg.calibration.enabled && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#3AC2CB]/15 text-[#0B152D]">
                              warmup ({tplCfg.calibration.warmupCount})
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="wizard-campaign-name">Campaign Name *</Label>
                <Input
                  id="wizard-campaign-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Metabolite Resolution Audit Q4"
                  data-testid="input-campaign-name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wizard-campaign-type">Campaign Type *</Label>
                <Input
                  id="wizard-campaign-type"
                  value={campaignType}
                  onChange={(e) => setCampaignType(e.target.value)}
                  placeholder="e.g., entity_resolution, cohort_harmonization"
                  data-testid="input-campaign-type"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wizard-campaign-desc">Description (optional)</Label>
              <Textarea
                id="wizard-campaign-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                placeholder="Brief summary of the verification goal..."
                className="resize-none"
                data-testid="input-campaign-description"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wizard-campaign-instructions">Reviewer Instructions (optional)</Label>
              <Textarea
                id="wizard-campaign-instructions"
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                rows={2}
                placeholder="Concise domain rules displayed in the reviewer Guide drawer..."
                className="resize-none"
                data-testid="input-campaign-instructions"
              />
            </div>
          </div>
        )}

        {/* Step 2: Upload Items */}
        {step === 2 && (
          <div className="space-y-4 py-2" data-testid="wizard-step-2">
            <p className="text-sm text-muted-foreground">
              Attach a <code className="font-mono text-xs">.json</code>,{" "}
              <code className="font-mono text-xs">.csv</code>, or{" "}
              <code className="font-mono text-xs">.tsv</code> file now (BioMapper entity, certificate, harmonize_cohorts, and harmonize_many schemas auto-detect), or skip and upload later.
            </p>
            <div
              className={`border-2 border-dashed rounded-lg p-8 text-center cursor-pointer transition-colors ${
                stagedUpload
                  ? "border-[#005B33]/50 bg-[#005B33]/5"
                  : "border-border bg-[#FAFBFD] hover:border-[#113682]/50"
              }`}
              onClick={() => fileInputRef.current?.click()}
              data-testid="wizard-upload-dropzone"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.csv,.tsv"
                className="hidden"
                onChange={(e) => handleFileSelected(e.target.files?.[0] ?? null)}
                data-testid="wizard-input-file"
              />
              <FileUp className="w-8 h-8 text-[#113682] mx-auto mb-2" />
              {stagedUpload ? (
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-[#0B152D]">{stagedUpload.file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Detected schema: <span className="font-mono text-[#113682]">{stagedUpload.format}</span> ({stagedUpload.itemCount} items)
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  <p className="text-sm font-medium text-[#0B152D]">
                    Click to attach a JSON, CSV, or TSV bundle
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Optional during setup. You can also upload additional bundles later.
                  </p>
                </div>
              )}
            </div>

            {uploadError && (
              <p className="text-xs text-[#E21C52] font-medium">{uploadError}</p>
            )}

            {stagedUpload && (
              <Card className="border-border bg-[#FAFBFD]">
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge className="bg-[#113682] text-white font-mono text-xs">
                        {stagedUpload.format}
                      </Badge>
                      <Badge variant="outline" className="bg-white font-mono text-xs">
                        {stagedUpload.itemCount} items
                      </Badge>
                      {stagedUpload.unmappedCount > 0 && (
                        <Badge variant="outline" className="bg-white font-mono text-xs">
                          {stagedUpload.unmappedCount} unmapped
                        </Badge>
                      )}
                      {stagedUpload.warmupCount > 0 && (
                        <Badge variant="outline" className="bg-white font-mono text-xs">
                          {stagedUpload.warmupCount} warmups
                        </Badge>
                      )}
                      {stagedUpload.sentinelCount > 0 && (
                        <Badge variant="outline" className="bg-white font-mono text-xs">
                          {stagedUpload.sentinelCount} sentinels
                        </Badge>
                      )}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setStagedUpload(null)}
                      className="h-7 text-xs gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      Clear
                    </Button>
                  </div>
                  <div className="space-y-1.5">
                    <p className="text-xs font-medium text-muted-foreground">Sample preview:</p>
                    {stagedUpload.sampleItems.map((s, idx) => (
                      <div
                        key={idx}
                        className="rounded border border-border bg-white px-3 py-1.5 text-xs flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-[#0B152D]">
                          {s.sourceText}
                          {s.targetText ? ` -> ${s.targetText}` : " (one-sided)"}
                        </span>
                        <Badge variant="secondary" className="text-[10px] font-mono shrink-0">
                          {s.itemShape}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Step 3: Scoring, Blinding & Calibration */}
        {step === 3 && (
          <div className="py-2" data-testid="wizard-step-3">
            <CampaignConfigEditor value={config} onChange={setConfig} />
          </div>
        )}

        {/* Step 4: Sample Size & Launch */}
        {step === 4 && (
          <div className="space-y-4 py-2" data-testid="wizard-step-4">
            <SampleSizePlanner
              initialValues={config.studyPlan}
              onPlanChange={handlePlanChange}
              compact
            />

            <Card className="border-border bg-[#FAFBFD]">
              <CardContent className="p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#0B152D]">
                  <Sparkles className="w-4 h-4 text-[#113682]" />
                  Launch Summary
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Campaign</dt>
                    <dd className="font-medium text-[#0B152D]">{name || "(unnamed)"}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Scoring Mode</dt>
                    <dd className="font-mono text-[#113682]">{resolvedCfg.scoring.mode}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Cognitive Forcing</dt>
                    <dd className="font-mono text-[#0B152D]">{resolvedCfg.blinding.aiVisibility}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Reason Taxonomy</dt>
                    <dd className="text-[#0B152D]">
                      {resolvedCfg.reasonTaxonomy.enabled
                        ? resolvedCfg.reasonTaxonomy.requireReasonOnReject
                          ? "Enabled (required on reject)"
                          : "Enabled (optional)"
                        : "Disabled"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Calibration Warmups</dt>
                    <dd className="text-[#0B152D]">
                      {resolvedCfg.calibration.enabled
                        ? `Enabled (${resolvedCfg.calibration.warmupCount} items)`
                        : "Disabled"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Staged Upload / Target</dt>
                    <dd className="font-mono text-[#0B152D]">
                      {stagedUpload ? `${stagedUpload.itemCount} staged` : "Upload later"}
                      {sampleSizeResult ? ` / ${sampleSizeResult.requiredItems} target items` : ""}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Wizard Footer Navigation */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-border">
          <div>
            {step > 1 ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((s) => (s - 1) as WizardStep)}
                className="gap-1.5"
                data-testid="wizard-button-back"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </Button>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {step < 4 ? (
              <Button
                type="button"
                onClick={() => setStep((s) => (s + 1) as WizardStep)}
                disabled={(step === 1 && !step1Valid) || (step === 3 && !configValid)}
                className="gap-1.5 bg-[#113682] hover:bg-[#0d2b69] text-white"
                data-testid="wizard-button-next"
              >
                {step === 2 && !stagedUpload ? "Skip Upload" : "Next Step"}
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!step1Valid || !configValid || launchMutation.isPending}
                  onClick={() => launchMutation.mutate({ activate: false })}
                  className="gap-1.5"
                  data-testid="button-create-draft"
                >
                  {launchMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Layers className="w-4 h-4" />
                  )}
                  Create Draft
                </Button>
                <Button
                  type="button"
                  disabled={!step1Valid || !configValid || launchMutation.isPending}
                  onClick={() => launchMutation.mutate({ activate: true })}
                  className="gap-1.5 bg-[#005B33] hover:bg-[#004a29] text-white"
                  data-testid="button-submit-campaign"
                >
                  {launchMutation.isPending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Rocket className="w-4 h-4" />
                  )}
                  Launch Active Campaign
                </Button>
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
