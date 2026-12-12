import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { CampaignConfigEditor } from "@/components/CampaignConfigEditor";
import {
  CEDAR_CAMPAIGN_PRESETS,
  cloneCampaignConfig,
  getScoringModeLabel,
  type CedarCampaignPreset,
} from "@/lib/competitionCedar";
import {
  campaignConfigSchema,
  DEFAULT_CAMPAIGN_CONFIG,
  type CampaignConfig,
} from "@shared/campaignConfig";
import type { Campaign, CampaignTemplate } from "@shared/schema";
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Layers,
  Loader2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Split,
  X,
} from "lucide-react";

function presetIcon(id: CedarCampaignPreset["id"]) {
  switch (id) {
    case "certificate_audit":
      return ShieldCheck;
    case "cohort_harmonization":
      return Layers;
    case "overmerge_partition":
      return Split;
  }
}

export function PresetLauncherPanel({ onCreated }: { onCreated: () => void }) {
  const { toast } = useToast();
  const [, navigate] = useLocation();

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const [showAdvancedConfig, setShowAdvancedConfig] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [campaignType, setCampaignType] = useState("custom");
  const [instructions, setInstructions] = useState("");
  const [config, setConfig] = useState<CampaignConfig>(DEFAULT_CAMPAIGN_CONFIG);

  const { data: serverTemplates = [] } = useQuery<CampaignTemplate[]>({
    queryKey: ["/api/campaign-templates"],
  });

  const launchPreset = (preset: CedarCampaignPreset) => {
    setSelectedPresetId(preset.id);
    setName(preset.title);
    setDescription(preset.subtitle);
    setCampaignType(preset.campaignType);
    setInstructions(preset.defaultInstructions);
    setConfig(cloneCampaignConfig(preset.config));
    setDrawerExpanded(true);
    setShowAdvancedConfig(true);
  };

  const launchServerTemplate = (tpl: CampaignTemplate) => {
    setSelectedPresetId(`tpl:${tpl.id}`);
    setName(tpl.name);
    setDescription(tpl.description ?? "");
    setCampaignType(tpl.config.scoring.mode);
    setInstructions("");
    setConfig(cloneCampaignConfig(tpl.config));
    setDrawerExpanded(true);
    setShowAdvancedConfig(true);
  };

  const createMutation = useMutation({
    mutationFn: async (opts: { redirectUpload: boolean }) => {
      const res = await apiRequest("POST", "/api/campaigns", {
        name: name.trim(),
        description: description.trim() || undefined,
        campaignType: campaignType.trim() || "custom",
        instructions: instructions.trim() || undefined,
        config,
      });
      const created = (await res.json()) as Campaign;
      return { created, redirectUpload: opts.redirectUpload };
    },
    onSuccess: ({ created, redirectUpload }) => {
      toast({
        title: "Campaign launched",
        description: `"${created.name}" created with preset verification settings.`,
      });
      setDrawerExpanded(false);
      setSelectedPresetId(null);
      setName("");
      setDescription("");
      setInstructions("");
      onCreated();
      if (redirectUpload && created?.id) {
        navigate(`/admin/campaigns/${created.id}/upload`);
      }
    },
    onError: (err: Error) => {
      toast({
        title: "Failed to create campaign",
        description: err?.message || "Please verify the campaign name and settings.",
        variant: "destructive",
      });
    },
  });

  const configValid = campaignConfigSchema.safeParse(config).success;
  const canCreate = name.trim().length > 0 && campaignType.trim().length > 0 && configValid;

  return (
    <section className="space-y-4" data-testid="cedar-preset-launcher">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary" />
            One-Click Preset Launchers
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Select a validated workflow preset to pre-populate scoring, blinding, reason taxonomy, and calibration defaults.
          </p>
        </div>
        {serverTemplates.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-muted-foreground">Saved templates:</span>
            {serverTemplates.slice(0, 4).map((tpl) => (
              <Button
                key={tpl.id}
                type="button"
                variant={selectedPresetId === `tpl:${tpl.id}` ? "default" : "outline"}
                size="sm"
                className="h-7 text-xs"
                onClick={() => launchServerTemplate(tpl)}
                data-testid={`button-server-template-${tpl.id}`}
              >
                {tpl.name}
              </Button>
            ))}
          </div>
        )}
      </div>

      {/* 3 Primary Preset Launcher Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {CEDAR_CAMPAIGN_PRESETS.map((preset) => {
          const Icon = presetIcon(preset.id);
          const isSelected = selectedPresetId === preset.id && drawerExpanded;
          return (
            <Card
              key={preset.id}
              className={`border-card-border transition-colors cursor-pointer ${
                isSelected ? "border-primary ring-1 ring-primary/30 bg-primary/[0.02]" : "hover:border-primary/40"
              }`}
              onClick={() => launchPreset(preset)}
              data-testid={`card-preset-${preset.id}`}
            >
              <CardHeader className="pb-2.5 pt-4 px-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="p-2 rounded-md bg-primary/10 text-primary shrink-0">
                    <Icon className="w-4 h-4" />
                  </div>
                  <Badge variant="outline" className="text-[11px] font-mono">
                    {getScoringModeLabel(preset.config.scoring.mode)}
                  </Badge>
                </div>
                <CardTitle className="text-sm font-semibold text-foreground pt-2">
                  {preset.title}
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  {preset.subtitle}
                </CardDescription>
              </CardHeader>
              <CardContent className="px-4 pb-4 space-y-3">
                <div className="flex flex-wrap gap-1">
                  {preset.badges.map((b) => (
                    <Badge key={b} variant="secondary" className="text-[10px] font-normal">
                      {b}
                    </Badge>
                  ))}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "outline"}
                  className="w-full gap-1.5"
                  onClick={(e) => {
                    e.stopPropagation();
                    launchPreset(preset);
                  }}
                  data-testid={`button-launch-preset-${preset.id}`}
                >
                  <span>{isSelected ? "Customizing Preset" : "Use This Preset"}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Inline Customization Drawer */}
      {drawerExpanded && (
        <Card className="border-primary/40 bg-card" data-testid="preset-customization-drawer">
          <CardHeader className="pb-3 flex flex-row items-start justify-between gap-4">
            <div>
              <CardTitle className="text-base font-semibold flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-primary" />
                Customize &amp; Launch Campaign
              </CardTitle>
              <CardDescription className="text-xs mt-0.5">
                Preset defaults are loaded below. Adjust any scoring, blinding, reason taxonomy, or calibration knob before creating.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setDrawerExpanded(false)}
              aria-label="Close customization drawer"
            >
              <X className="w-4 h-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="preset-campaign-name">Campaign Name</Label>
                <Input
                  id="preset-campaign-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter campaign title..."
                  maxLength={100}
                  data-testid="input-preset-campaign-name"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="preset-campaign-type">Campaign Type</Label>
                <Input
                  id="preset-campaign-type"
                  value={campaignType}
                  onChange={(e) => setCampaignType(e.target.value)}
                  placeholder="e.g., certificate_audit"
                  maxLength={50}
                  data-testid="input-preset-campaign-type"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="preset-campaign-desc">Description (Optional)</Label>
                <Textarea
                  id="preset-campaign-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={2}
                  className="resize-none"
                  data-testid="input-preset-campaign-description"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="preset-campaign-instructions">Reviewer Instructions (Optional)</Label>
                <Textarea
                  id="preset-campaign-instructions"
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  rows={2}
                  className="resize-none"
                  data-testid="input-preset-campaign-instructions"
                />
              </div>
            </div>

            <div className="border border-border rounded-md">
              <button
                type="button"
                className="w-full flex items-center justify-between px-3.5 py-2.5 text-sm font-medium text-foreground"
                onClick={() => setShowAdvancedConfig((s) => !s)}
                data-testid="button-toggle-preset-config"
              >
                <span>Scoring, Blinding, Reason Taxonomy &amp; Calibration Settings</span>
                {showAdvancedConfig ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </button>
              {showAdvancedConfig && (
                <div className="px-3.5 pb-3.5 pt-1">
                  <CampaignConfigEditor value={config} onChange={setConfig} />
                </div>
              )}
            </div>

            <Separator />

            <div className="flex items-center justify-end gap-2 flex-wrap">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDrawerExpanded(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!canCreate || createMutation.isPending}
                onClick={() => createMutation.mutate({ redirectUpload: false })}
                data-testid="button-preset-create-only"
              >
                {createMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Create Campaign
              </Button>
              <Button
                type="button"
                disabled={!canCreate || createMutation.isPending}
                onClick={() => createMutation.mutate({ redirectUpload: true })}
                data-testid="button-preset-create-and-upload"
                className="gap-1.5"
              >
                {createMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Create &amp; Upload Items</span>
                <ArrowRight className="w-4 h-4" />
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
