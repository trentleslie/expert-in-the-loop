import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { useToast } from "@/hooks/use-toast";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { formatApiError, readJsonOrThrow } from "@/lib/competitionHelpers";
import { getArchivedSectionCollapsed, setArchivedSectionCollapsed } from "@/lib/adminPreferences";
import {
  Plus,
  MoreVertical,
  Upload,
  Download,
  Play,
  Pause,
  Archive,
  Loader2,
  Search,
  Settings,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  Link2,
  Users,
  FileBarChart2,
  Scale,
  RotateCcw,
} from "lucide-react";
import type { Campaign, CampaignWithStats } from "@shared/schema";
import { MembersDialog } from "@/components/MembersDialog";
import { CampaignConfigEditor } from "@/components/CampaignConfigEditor";
import { CampaignSetupWizard } from "@/components/competition/CampaignSetupWizard";
import { DEFAULT_CAMPAIGN_CONFIG, campaignConfigSchema, type CampaignConfig } from "@shared/campaignConfig";

type ConfigSaveResult = { recomputed: number; recomputeStatus: string };

function EditConfigDialog({
  campaign,
  open,
  onOpenChange,
  onUpdate,
}: {
  campaign: CampaignWithStats;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate: () => void;
}) {
  const { toast } = useToast();
  const [config, setConfig] = useState<CampaignConfig>(DEFAULT_CAMPAIGN_CONFIG);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Editable campaign details (name/description/instructions). Saved via their
  // own PATCH, decoupled from the config save + recompute flow below.
  // Initialized from the list-row prop (available at mount) so the dialog never
  // flashes a "name required" error before the detail fetch seeds it.
  const [name, setName] = useState(campaign.name ?? "");
  const [description, setDescription] = useState(campaign.description ?? "");
  const [instructions, setInstructions] = useState(campaign.instructions ?? "");

  // Load the campaign's stored config (or the default) when the dialog opens.
  // GET /api/campaigns/:id returns a base Campaign (which already carries
  // config + recomputeStatus) — no need to widen to CampaignWithStats.
  // Single-string key so the default getQueryFn fetches the DETAIL endpoint
  // (`/api/campaigns/:id`). A ["/api/campaigns", id] key would fetch the LIST
  // endpoint and drop the id, making the editor load defaults and clobber the
  // saved config on save (the #5 bug).
  // staleTime:0 so each open refetches the saved config. The global default is
  // staleTime:Infinity, and saving only invalidates the LIST prefix
  // (["/api/campaigns"] in handleRefresh), which — because this is a
  // single-string detail key — does NOT prefix-match. Without this, reopening
  // the editor after a save shows the pre-save cache (the change looks reverted
  // even though it persisted). See docs/solutions/.../getqueryfn-querykey-footgun.
  const { data: fullCampaign } = useQuery<Campaign>({
    queryKey: [`/api/campaigns/${campaign.id}`],
    enabled: open,
    staleTime: 0,
  });

  // Seed config + editable details from the freshly-fetched campaign exactly
  // ONCE per open. Re-seeding on every fullCampaign change would clobber the
  // admin's in-flight edits when the post-save detail refetch lands (the
  // details save invalidates this very query key).
  const seededRef = useRef(false);
  useEffect(() => {
    if (!open) {
      seededRef.current = false; // reset so the next open re-seeds
      return;
    }
    if (seededRef.current || fullCampaign === undefined) return;
    const parsed = campaignConfigSchema.safeParse(fullCampaign.config);
    setConfig(parsed.success ? parsed.data : DEFAULT_CAMPAIGN_CONFIG);
    setName(fullCampaign.name ?? "");
    setDescription(fullCampaign.description ?? "");
    setInstructions(fullCampaign.instructions ?? "");
    seededRef.current = true;
  }, [open, fullCampaign]);

  // A stale 'running' loaded from the server means a prior recompute was
  // interrupted (crash) — surface a retry affordance.
  const staleRunning = campaign.recomputeStatus === "running" || fullCampaign?.recomputeStatus === "running";
  const lastFailed = campaign.recomputeStatus === "failed" || fullCampaign?.recomputeStatus === "failed";

  const hasVotes = campaign.reviewedPairs > 0;
  const configValid = campaignConfigSchema.safeParse(config).success;

  const saveMutation = useMutation({
    mutationFn: async (cfg: CampaignConfig) => {
      const r = await apiRequest("PUT", `/api/campaigns/${campaign.id}/config`, { config: cfg });
      return readJsonOrThrow<ConfigSaveResult>(r);
    },
    onSuccess: (result) => {
      setConfirmOpen(false);
      if (result.recomputeStatus === "failed") {
        toast({ title: "Recompute failed", description: "Config saved, but evidence recompute failed. Retry from the menu.", variant: "destructive" });
      } else if (result.recomputeStatus === "done") {
        toast({ title: "Config saved", description: `Recomputed ${result.recomputed} pairs.` });
      } else {
        toast({ title: "Config saved" });
      }
      onOpenChange(false);
      onUpdate();
    },
    onError: (err: unknown) => {
      setConfirmOpen(false);
      toast({
        title: "Error",
        description: formatApiError(err, "Failed to save campaign config."),
        variant: "destructive",
      });
    },
  });

  const trimmedName = name.trim();
  const nameValid = trimmedName.length > 0 && trimmedName.length <= 255;

  const detailsMutation = useMutation({
    mutationFn: () =>
      apiRequest("PATCH", `/api/campaigns/${campaign.id}`, {
        name: trimmedName,
        description,
        instructions,
      }),
    onSuccess: () => {
      toast({ title: "Details saved" });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${campaign.id}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
      onUpdate();
    },
    onError: (err: unknown) => {
      toast({
        title: "Error",
        description: formatApiError(err, "Failed to save campaign details."),
        variant: "destructive",
      });
    },
  });

  const handleSaveDetails = () => {
    if (!nameValid) {
      toast({ title: "Name required", description: "Enter a campaign name (1–255 characters).", variant: "destructive" });
      return;
    }
    detailsMutation.mutate();
  };

  const handleSave = () => {
    if (!configValid) {
      toast({ title: "Invalid configuration", description: "Fix the highlighted fields before saving.", variant: "destructive" });
      return;
    }
    if (hasVotes) {
      // Changing config can re-tier every reviewed pair — confirm before recompute.
      setConfirmOpen(true);
    } else {
      saveMutation.mutate(config);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Configure Campaign</DialogTitle>
          <DialogDescription>{campaign.name}</DialogDescription>
        </DialogHeader>

        {staleRunning && (
          <div className="flex items-start gap-2 rounded-md border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 text-yellow-600" />
            <span>A previous recompute appears interrupted (status: running). Saving again will re-run it.</span>
          </div>
        )}
        {lastFailed && !staleRunning && (
          <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 text-destructive" />
            <span>The last recompute failed. Save again to retry.</span>
          </div>
        )}

        {/* Editable details — saved independently of the scoring/display config
            below so editing instructions never triggers an evidence recompute. */}
        <div className="space-y-4 rounded-md border border-border p-4">
          <div className="space-y-2">
            <Label htmlFor="edit-campaign-name">Campaign Name</Label>
            <Input
              id="edit-campaign-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={255}
              data-testid="input-edit-campaign-name"
            />
            {!nameValid && (
              <p className="text-xs text-destructive">A campaign name is required.</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-campaign-description">Description (Optional)</Label>
            <Textarea
              id="edit-campaign-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="resize-none"
              rows={3}
              maxLength={5000}
              data-testid="input-edit-campaign-description"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-campaign-instructions">Reviewer Instructions (Optional)</Label>
            <Textarea
              id="edit-campaign-instructions"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="resize-none"
              rows={4}
              maxLength={2000}
              data-testid="input-edit-campaign-instructions"
            />
            <p className="text-xs text-muted-foreground">
              Shown to reviewers in a panel at the top of the review page.
            </p>
          </div>
          <div className="flex justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={handleSaveDetails}
              disabled={detailsMutation.isPending || !nameValid}
              data-testid="button-save-details"
            >
              {detailsMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Save details
            </Button>
          </div>
        </div>

        <CampaignConfigEditor value={config} onChange={setConfig} />

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saveMutation.isPending || !configValid}
            data-testid="button-save-config"
          >
            {saveMutation.isPending && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            {lastFailed || staleRunning ? "Save & Retry Recompute" : "Save Config"}
          </Button>
        </DialogFooter>
      </DialogContent>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Recompute evidence status?</AlertDialogTitle>
            <AlertDialogDescription>
              This campaign has {campaign.reviewedPairs} reviewed of {campaign.totalPairs} pairs.
              Saving this config will recompute the evidence status for all {campaign.totalPairs} pairs
              under the new scoring and consensus settings. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saveMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                saveMutation.mutate(config);
              }}
              disabled={saveMutation.isPending}
              data-testid="button-confirm-recompute"
            >
              {saveMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Recomputing…
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 mr-2" />
                  Save &amp; recompute
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

function CampaignCard({
  campaign,
  onUpdate,
}: {
  campaign: CampaignWithStats;
  onUpdate: (campaignId?: string) => void;
}) {
  const { toast } = useToast();
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [pendingStatusAction, setPendingStatusAction] = useState<"archived" | "completed" | null>(null);

  const handleCopyLink = async () => {
    const url = `${window.location.origin}/campaigns/${campaign.id}/join`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: "Share link copied", description: url });
    } catch {
      toast({ title: "Couldn't copy link", description: url, variant: "destructive" });
    }
  };
  const progress = campaign.totalPairs > 0
    ? Math.round((campaign.reviewedPairs / campaign.totalPairs) * 100) 
    : 0;

  const getStatusColor = (status: string) => {
    switch (status) {
      case "active": return "bg-success-bg text-success border-success-border";
      case "draft": return "bg-warning-bg text-warning border-warning-border";
      case "completed": return "bg-info-bg text-info border-info-border";
      case "archived": return "bg-neutral-100 text-neutral-600 border-neutral-200";
      default: return "";
    }
  };

  const updateStatusMutation = useMutation({
    mutationFn: (status: string) =>
      apiRequest("PATCH", `/api/campaigns/${campaign.id}`, { status }),
    onSuccess: () => {
      setPendingStatusAction(null);
      toast({ title: "Campaign updated" });
      onUpdate(campaign.id);
    },
    onError: (err: unknown) => {
      setPendingStatusAction(null);
      toast({
        title: "Error",
        description: formatApiError(err, "Failed to update campaign."),
        variant: "destructive",
      });
    },
  });

  const handleExport = async () => {
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/export`, {
        credentials: "include",
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`${response.status}: ${text || response.statusText}`);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${campaign.name.replace(/\s+/g, "_")}_export.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: "Export failed",
        description: formatApiError(err, "Could not export campaign results."),
        variant: "destructive",
      });
    }
  };

  return (
    <Card className="border-card-border">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <CardTitle className="text-base font-medium truncate">
              {campaign.name}
            </CardTitle>
            {campaign.description && (
              <CardDescription className="mt-1 line-clamp-2">
                {campaign.description}
              </CardDescription>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className={getStatusColor(campaign.status)}>
              {campaign.status}
            </Badge>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Campaign actions for ${campaign.name}`}
                  data-testid={`button-campaign-menu-${campaign.id}`}
                >
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onClick={() => setConfigDialogOpen(true)}
                  data-testid={`button-configure-${campaign.id}`}
                >
                  <Settings className="w-4 h-4 mr-2" />
                  Configure
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={handleCopyLink}
                  data-testid={`button-copy-link-${campaign.id}`}
                >
                  <Link2 className="w-4 h-4 mr-2" />
                  Copy share link
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setMembersOpen(true)}
                  data-testid={`button-members-${campaign.id}`}
                >
                  <Users className="w-4 h-4 mr-2" />
                  Members
                </DropdownMenuItem>
                {campaign.status === "draft" && (
                  <DropdownMenuItem onClick={() => updateStatusMutation.mutate("active")}>
                    <Play className="w-4 h-4 mr-2" />
                    Activate
                  </DropdownMenuItem>
                )}
                {campaign.status === "active" && (
                  <DropdownMenuItem onClick={() => setPendingStatusAction("completed")}>
                    <Pause className="w-4 h-4 mr-2" />
                    Mark Complete
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={handleExport}>
                  <Download className="w-4 h-4 mr-2" />
                  Export Results
                </DropdownMenuItem>
                {campaign.status === "archived" && (
                  <DropdownMenuItem
                    onClick={() => updateStatusMutation.mutate("active")}
                    data-testid={`button-unarchive-${campaign.id}`}
                  >
                    <Play className="w-4 h-4 mr-2" />
                    Restore Campaign
                  </DropdownMenuItem>
                )}
                {campaign.status !== "archived" && (
                  <DropdownMenuItem
                    onClick={() => setPendingStatusAction("archived")}
                    className="text-destructive"
                  >
                    <Archive className="w-4 h-4 mr-2" />
                    Archive
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Progress</span>
            <span className="font-mono text-xs">
              {campaign.reviewedPairs} / {campaign.totalPairs} pairs
            </span>
          </div>
          <Progress value={progress} className="h-2" />
        </div>

        <div className="flex items-center gap-2 pt-2 flex-wrap">
          {campaign.status === "archived" ? (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 border-[#005B33]/40 text-[#005B33] hover:bg-[#005B33]/5"
              onClick={() => updateStatusMutation.mutate("active")}
              disabled={updateStatusMutation.isPending}
              data-testid={`button-restore-card-${campaign.id}`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore to Active
            </Button>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              asChild
              data-testid={`button-upload-pairs-${campaign.id}`}
            >
              <Link href={`/admin/campaigns/${campaign.id}/upload`}>
                <Upload className="w-3.5 h-3.5" />
                Upload
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            asChild
            data-testid={`button-browse-${campaign.id}`}
          >
            <Link href={`/campaigns/${campaign.id}/results`}>
              <Search className="w-3.5 h-3.5" />
              Results
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5 border-[#113682]/30 text-[#113682]"
            asChild
            data-testid={`button-report-${campaign.id}`}
          >
            <Link href={`/campaigns/${campaign.id}/report`}>
              <FileBarChart2 className="w-3.5 h-3.5" />
              Report
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            asChild
            data-testid={`button-adjudicate-${campaign.id}`}
          >
            <Link href={`/campaigns/${campaign.id}/adjudicate`}>
              <Scale className="w-3.5 h-3.5" />
              Adjudicate
            </Link>
          </Button>
        </div>
      </CardContent>
      <EditConfigDialog
        campaign={campaign}
        open={configDialogOpen}
        onOpenChange={setConfigDialogOpen}
        onUpdate={() => onUpdate(campaign.id)}
      />
      <MembersDialog
        campaign={campaign}
        open={membersOpen}
        onOpenChange={setMembersOpen}
      />
      <AlertDialog
        open={pendingStatusAction !== null}
        onOpenChange={(open) => {
          if (!open) setPendingStatusAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingStatusAction === "archived"
                ? `Archive "${campaign.name}"?`
                : `Mark "${campaign.name}" complete?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingStatusAction === "archived"
                ? "Archiving immediately locks reviewers out of submitting new votes and editing existing votes in this campaign. You can restore it to active at any time."
                : "Marking this campaign complete pauses active reviewing on the reviewer home page. Existing votes, reports, and exports remain accessible."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateStatusMutation.isPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (pendingStatusAction) {
                  updateStatusMutation.mutate(pendingStatusAction);
                }
              }}
              disabled={updateStatusMutation.isPending}
              className={
                pendingStatusAction === "archived"
                  ? "bg-[#E21C52] hover:bg-[#c81848] text-white"
                  : ""
              }
              data-testid={`button-confirm-status-${pendingStatusAction ?? "action"}-${campaign.id}`}
            >
              {updateStatusMutation.isPending && (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              )}
              {pendingStatusAction === "archived" ? "Archive Campaign" : "Mark Complete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

export default function AdminCampaigns() {
  const queryClient = useQueryClient();
  const { data: campaigns, isLoading } = useQuery<CampaignWithStats[]>({
    queryKey: ["/api/campaigns"],
  });

  const handleRefresh = (campaignId?: string) => {
    queryClient.invalidateQueries({ queryKey: ["/api/campaigns"] });
    queryClient.invalidateQueries({ queryKey: ["/api/users/me/votes"] });
    queryClient.invalidateQueries({ queryKey: ["/api/users/me/stats"] });
    if (campaignId) {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}`] });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/report`] });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/adjudications`] });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/next-pair`] });
    }
  };

  // Archived section is collapsed by default to declutter; the choice persists
  // per-browser (localStorage).
  const [archivedCollapsed, setArchivedCollapsed] = useState(() => getArchivedSectionCollapsed());
  const handleArchivedOpenChange = (open: boolean) => {
    setArchivedCollapsed(!open);
    setArchivedSectionCollapsed(!open);
  };

  const groupedCampaigns = {
    active: campaigns?.filter(c => c.status === "active") || [],
    draft: campaigns?.filter(c => c.status === "draft") || [],
    completed: campaigns?.filter(c => c.status === "completed") || [],
    archived: campaigns?.filter(c => c.status === "archived") || [],
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto p-6 space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-semibold text-foreground">Campaign Management</h1>
            <p className="text-muted-foreground">
              Create, manage, and monitor validation campaigns
            </p>
          </div>
          <CampaignSetupWizard onSuccess={handleRefresh} />
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
            <Skeleton className="h-48" />
          </div>
        ) : (
          <div className="space-y-8">
            {/* Active Campaigns */}
            {groupedCampaigns.active.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-green-500" />
                  Active Campaigns
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {groupedCampaigns.active.map((campaign) => (
                    <CampaignCard key={campaign.id} campaign={campaign} onUpdate={handleRefresh} />
                  ))}
                </div>
              </div>
            )}

            {/* Draft Campaigns */}
            {groupedCampaigns.draft.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-yellow-500" />
                  Draft Campaigns
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {groupedCampaigns.draft.map((campaign) => (
                    <CampaignCard key={campaign.id} campaign={campaign} onUpdate={handleRefresh} />
                  ))}
                </div>
              </div>
            )}

            {/* Completed Campaigns */}
            {groupedCampaigns.completed.length > 0 && (
              <div className="space-y-4">
                <h2 className="text-lg font-medium text-foreground flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  Completed Campaigns
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {groupedCampaigns.completed.map((campaign) => (
                    <CampaignCard key={campaign.id} campaign={campaign} onUpdate={handleRefresh} />
                  ))}
                </div>
              </div>
            )}

            {/* Archived Campaigns — collapsed by default to declutter; the
                expand/collapse choice persists per-browser. */}
            {groupedCampaigns.archived.length > 0 && (
              <Collapsible open={!archivedCollapsed} onOpenChange={handleArchivedOpenChange} className="space-y-4">
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-2 text-lg font-medium text-muted-foreground hover:text-foreground"
                    data-testid="toggle-archived-section"
                  >
                    {archivedCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
                    <span>Archived Campaigns ({groupedCampaigns.archived.length})</span>
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {groupedCampaigns.archived.map((campaign) => (
                      <CampaignCard key={campaign.id} campaign={campaign} onUpdate={handleRefresh} />
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )}

            {/* Empty state */}
            {!campaigns || campaigns.length === 0 ? (
              <Card className="border-card-border">
                <CardContent className="flex flex-col items-center py-12">
                  <div className="p-4 rounded-full bg-muted mb-4">
                    <Plus className="w-8 h-8 text-muted-foreground" />
                  </div>
                  <h3 className="text-lg font-medium text-foreground mb-2">No Campaigns Yet</h3>
                  <p className="text-sm text-muted-foreground text-center max-w-sm mb-4">
                    Create your first campaign to start collecting expert feedback on mappings.
                  </p>
                  <CampaignSetupWizard onSuccess={handleRefresh} triggerLabel="Launch Setup Wizard" />
                </CardContent>
              </Card>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
