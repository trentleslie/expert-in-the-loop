import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ClipboardList,
  ArrowRight,
  TrendingUp,
  CheckCircle2,
  BarChart3,
  MoreVertical,
  Link2,
  Users,
  FileBarChart2,
  Scale,
  Table2,
  History,
} from "lucide-react";
import { Link } from "wouter";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { deriveRoleById, sortByOwnership, type ViewerRole } from "@/lib/campaignFocus";
import { MembersDialog } from "@/components/MembersDialog";
import { resolveCampaignConfig } from "@shared/campaignConfig";
import { describeAiVisibility, describeScoringMode } from "@/lib/competitionHelpers";
import type { CampaignWithStats, UserStats } from "@shared/schema";
import {
  EVIDENCE_TIER_META,
  EVIDENCE_TIER_ORDER,
} from "@/lib/evidenceTiers";

/**
 * Segmented evidence-tier progress bar for a campaign. Falls back to a flat
 * percentage Progress when evidenceTiers is absent (older API responses / not
 * tracked). The all-unreviewed case renders an all-grey bar with a "0% reviewed"
 * summary rather than an empty bar.
 */
function EvidenceTierProgress({
  campaign,
  progress,
}: {
  campaign: CampaignWithStats;
  progress: number;
}) {
  const tiers = campaign.evidenceTiers;

  // No tier data available — fall back to the flat percentage bar.
  if (!tiers) {
    return (
      <>
        <Progress value={progress} className="h-2" />
        <p className="text-xs text-muted-foreground text-right">{progress}% complete</p>
      </>
    );
  }

  const total = EVIDENCE_TIER_ORDER.reduce((sum, t) => sum + (tiers[t] ?? 0), 0);

  return (
    <>
      <div
        className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={EVIDENCE_TIER_ORDER.map(
          (t) => `${EVIDENCE_TIER_META[t].label}: ${tiers[t] ?? 0}`,
        ).join(", ")}
        data-testid={`evidence-bar-${campaign.id}`}
      >
        {total > 0 &&
          EVIDENCE_TIER_ORDER.map((t) => {
            const count = tiers[t] ?? 0;
            if (count === 0) return null;
            return (
              <div
                key={t}
                style={{
                  width: `${(count / total) * 100}%`,
                  backgroundColor: EVIDENCE_TIER_META[t].barColor,
                }}
                title={`${EVIDENCE_TIER_META[t].label}: ${count}`}
              />
            );
          })}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {EVIDENCE_TIER_ORDER.filter((t) => (tiers[t] ?? 0) > 0).map((t) => {
          const Icon = EVIDENCE_TIER_META[t].icon;
          return (
            <span key={t} className="inline-flex items-center gap-1">
              <Icon
                className="w-3 h-3"
                style={{ color: EVIDENCE_TIER_META[t].barColor }}
              />
              {tiers[t]} {EVIDENCE_TIER_META[t].label.toLowerCase()}
            </span>
          );
        })}
        {total === 0 && <span>No pairs yet</span>}
      </div>
    </>
  );
}

function CampaignCard({
  campaign,
  role,
  canManage,
}: {
  campaign: CampaignWithStats;
  role: ViewerRole;
  // Owner affordances (Members dialog + copy link) render when the viewer owns
  // this campaign or is an admin (R6/R9). Admin is a global superset.
  canManage: boolean;
}) {
  const { toast } = useToast();
  const [membersOpen, setMembersOpen] = useState(false);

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

  const getTypeLabel = (type: string) => {
    switch (type) {
      case "questionnaire_match": return "Match Validation";
      case "loinc_mapping": return "Mapping Review";
      case "custom": return "Custom";
      default: return type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
  };

  return (
    <Card className="border-card-border hover-elevate active-elevate-2 transition-all" data-testid={`card-campaign-${campaign.id}`}>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <CardTitle className="text-base font-medium truncate" data-testid={`text-campaign-name-${campaign.id}`}>
              {campaign.name}
            </CardTitle>
            {campaign.description && (
              <CardDescription className="mt-1 line-clamp-2 text-sm">
                {campaign.description}
              </CardDescription>
            )}
          </div>
          <div className="flex items-center gap-1 flex-shrink-0">
            <Badge
              variant="outline"
              className={`text-xs ${getStatusColor(campaign.status)}`}
              data-testid={`badge-campaign-status-${campaign.id}`}
            >
              {campaign.status}
            </Badge>
            {role === "owner" && (
              <Badge variant="secondary" className="text-xs" data-testid={`badge-owner-${campaign.id}`}>
                Owner
              </Badge>
            )}
            {canManage && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    data-testid={`button-owner-menu-${campaign.id}`}
                  >
                    <MoreVertical className="w-4 h-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => setMembersOpen(true)}
                    data-testid={`button-members-${campaign.id}`}
                  >
                    <Users className="w-4 h-4 mr-2" />
                    Members
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={handleCopyLink}
                    data-testid={`button-copy-link-${campaign.id}`}
                  >
                    <Link2 className="w-4 h-4 mr-2" />
                    Copy share link
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-1.5 flex-wrap text-xs text-muted-foreground">
          <Badge variant="outline" className="text-[11px] font-normal">
            {describeScoringMode(resolveCampaignConfig(campaign.config).scoring.mode)}
          </Badge>
          {resolveCampaignConfig(campaign.config).blinding.aiVisibility !== "always_show" && (
            <Badge variant="secondary" className="text-[11px] font-normal">
              {describeAiVisibility(resolveCampaignConfig(campaign.config).blinding.aiVisibility)}
            </Badge>
          )}
          {resolveCampaignConfig(campaign.config).calibration.enabled && (
            <Badge variant="secondary" className="text-[11px] font-normal">
              Warmup
            </Badge>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Consensus Progress</span>
            <span className="font-mono text-xs tabular-nums">
              {campaign.reviewedPairs} / {campaign.totalPairs} items
            </span>
          </div>
          <EvidenceTierProgress campaign={campaign} progress={progress} />
        </div>

        <div className="space-y-2 pt-1">
          <Link href={`/review/${campaign.id}`}>
            <Button
              className="w-full gap-2"
              disabled={campaign.status !== "active"}
              data-testid={`button-review-campaign-${campaign.id}`}
            >
              Start Reviewing
              <ArrowRight className="w-4 h-4" />
            </Button>
          </Link>

          {canManage && (
            <div className="grid grid-cols-3 gap-1.5 pt-1" data-testid={`owner-links-${campaign.id}`}>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1 px-2" asChild>
                <Link href={`/campaigns/${campaign.id}/results`} data-testid={`link-home-results-${campaign.id}`}>
                  <Table2 className="w-3.5 h-3.5 shrink-0" />
                  Results
                </Link>
              </Button>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1 px-2" asChild>
                <Link href={`/campaigns/${campaign.id}/adjudicate`} data-testid={`link-home-adjudicate-${campaign.id}`}>
                  <Scale className="w-3.5 h-3.5 shrink-0" />
                  Adjudicate
                </Link>
              </Button>
              <Button variant="outline" size="sm" className="h-8 text-xs gap-1 px-2" asChild>
                <Link href={`/campaigns/${campaign.id}/report`} data-testid={`link-home-report-${campaign.id}`}>
                  <FileBarChart2 className="w-3.5 h-3.5 shrink-0" />
                  Report
                </Link>
              </Button>
            </div>
          )}
        </div>
      </CardContent>
      {canManage && (
        <MembersDialog
          campaign={campaign}
          open={membersOpen}
          onOpenChange={setMembersOpen}
        />
      )}
    </Card>
  );
}

function StatsCard({ 
  icon: Icon, 
  label, 
  value, 
  subtext,
  testId
}: { 
  icon: React.ElementType; 
  label: string; 
  value: string | number; 
  subtext?: string;
  testId?: string;
}) {
  return (
    <Card className="border-card-border" data-testid={testId}>
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-md bg-primary/10">
            <Icon className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs text-muted-foreground">{label}</p>
            <p className="text-xl font-semibold text-foreground mt-0.5" data-testid={testId ? `${testId}-value` : undefined}>{value}</p>
            {subtext && (
              <p className="text-xs text-muted-foreground mt-1">{subtext}</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function CampaignSkeleton() {
  return (
    <Card className="border-card-border">
      <CardHeader className="pb-3">
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-4 w-full mt-2" />
      </CardHeader>
      <CardContent className="space-y-4">
        <Skeleton className="h-3 w-1/3" />
        <div className="space-y-2">
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-3 w-16 ml-auto" />
        </div>
        <Skeleton className="h-9 w-full" />
      </CardContent>
    </Card>
  );
}

export default function HomePage() {
  const { user, isAdmin } = useAuth();

  const { data: campaigns, isLoading: campaignsLoading } = useQuery<CampaignWithStats[]>({
    queryKey: ["/api/campaigns"],
  });

  const { data: stats, isLoading: statsLoading } = useQuery<UserStats>({
    queryKey: ["/api/users/me/stats"],
  });

  // `GET /api/campaigns` is now the viewer's access-filtered visible set
  // (Axis-1's listCampaignsForUser), each campaign tagged with `viewerRole`.
  // The home renders a single owned-first "Your campaigns" list — no separate
  // join query, no "Browse all" section.
  // `activeCampaigns` drives the "available to review" stat only. The ownership
  // surface (below) must ALSO include non-active campaigns (draft/paused/
  // completed) the viewer owns — otherwise their only view of them vanishes and
  // the page falsely reads "No campaigns yet". Admins are implicit owners of every
  // campaign but the server leaves their `viewerRole` null, so include all of
  // their campaigns explicitly. The card renders those statuses and disables reviewing.
  const activeCampaigns = campaigns?.filter(c => c.status === "active") || [];
  const visibleCampaigns = campaigns?.filter(
    c => isAdmin || c.status === "active" || c.viewerRole === "owner"
  ) || [];
  const roleById = deriveRoleById(visibleCampaigns, isAdmin);
  const orderedCampaigns = sortByOwnership(visibleCampaigns, roleById);

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-6xl mx-auto p-6 space-y-8">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold text-foreground">
              Welcome back, {user?.displayName?.split(" ")[0] || "Reviewer"}
            </h1>
            <p className="text-muted-foreground text-sm">
              Continue reviewing active queues, revise past votes, or open owner workbenches
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <Link href="/vote-history">
                <History className="w-4 h-4" />
                Vote History
              </Link>
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <Link href="/stats">
                <BarChart3 className="w-4 h-4" />
                My Stats
              </Link>
            </Button>
          </div>
        </div>

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {statsLoading ? (
            <>
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
              <Skeleton className="h-24" />
            </>
          ) : (
            <>
              <StatsCard
                icon={CheckCircle2}
                label="Total Contributions"
                value={stats?.totalVotes || 0}
                subtext="votes submitted"
                testId="card-stat-contributions"
              />
              <StatsCard
                icon={TrendingUp}
                label="Agreement Rate"
                value={stats?.agreementRate != null ? `${Math.round(stats.agreementRate * 100)}%` : "N/A"}
                subtext="with consensus"
                testId="card-stat-agreement"
              />
              <StatsCard
                icon={BarChart3}
                label="Active Campaigns"
                value={activeCampaigns.length}
                subtext="available to review"
                testId="card-stat-campaigns"
              />
            </>
          )}
        </div>

        {/* Your campaigns — the access-filtered visible set, owned-first (R1/R2) */}
        {campaignsLoading ? (
          <div className="space-y-4">
            <h2 className="text-lg font-medium text-foreground">Your campaigns</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <CampaignSkeleton />
              <CampaignSkeleton />
              <CampaignSkeleton />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-medium text-foreground">Your campaigns</h2>
              {isAdmin && (
                <Link href="/admin/campaigns">
                  <Button variant="outline" size="sm" data-testid="link-manage-campaigns">
                    Manage Campaigns
                  </Button>
                </Link>
              )}
            </div>
            {orderedCampaigns.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {orderedCampaigns.map((campaign) => {
                  const role = roleById[campaign.id] ?? "participant";
                  return (
                    <CampaignCard
                      key={campaign.id}
                      campaign={campaign}
                      role={role}
                      canManage={role === "owner" || isAdmin}
                    />
                  );
                })}
              </div>
            ) : (
              <Card className="border-card-border" data-testid="card-no-joined-campaigns">
                <CardContent className="flex flex-col items-center justify-center py-12">
                  <div className="p-3 rounded-full bg-muted mb-4">
                    <ClipboardList className="w-6 h-6 text-muted-foreground" />
                  </div>
                  <h3 className="text-base font-medium text-foreground mb-1">
                    No campaigns yet
                  </h3>
                  <p className="text-sm text-muted-foreground text-center max-w-sm">
                    {isAdmin
                      ? "Create a campaign from Manage Campaigns, then share its link to invite reviewers."
                      : "Open a campaign link shared by an owner to join it: your campaigns will show up here."}
                  </p>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* Recent Activity */}
        {stats && stats.recentActivity && stats.recentActivity.length > 0 && (
          <div className="space-y-4">
            <h2 className="text-lg font-medium text-foreground">Your Recent Activity</h2>
            <Card className="border-card-border">
              <CardContent className="p-4">
                <div className="flex items-end gap-1 h-24">
                  {stats.recentActivity.slice(-14).map((day, i) => (
                    <div
                      key={i}
                      className="flex-1 bg-primary/20 rounded-t transition-all"
                      style={{ 
                        height: `${Math.max(4, (day.count / Math.max(...stats.recentActivity.map(d => d.count))) * 100)}%`,
                        opacity: 0.4 + (i / 14) * 0.6
                      }}
                      title={`${day.date}: ${day.count} reviews`}
                    />
                  ))}
                </div>
                <p className="text-xs text-muted-foreground mt-2 text-center">
                  Last 14 days of activity
                </p>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
