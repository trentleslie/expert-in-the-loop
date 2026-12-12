import { Link } from "wouter";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Button } from "@/components/ui/button";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  History,
  Keyboard,
  Layers,
  Lock,
  Sparkles,
  Zap,
} from "lucide-react";
import type { Pair } from "@shared/schema";
import type { ResolvedCampaignConfig } from "@shared/campaignConfig";
import {
  formatTokenLabel,
  getAiVisibilityLabel,
  getItemShapeLabel,
  getScoringModeLabel,
} from "@/lib/competitionCedar";

export function TriageQueueRail({
  config,
  activePair,
  isWarmup,
  warmupRemaining,
  needsReveal,
  aiRevealed,
  campaignProgress,
  sessionStats,
}: {
  config: ResolvedCampaignConfig;
  activePair: Pair | null;
  isWarmup: boolean;
  warmupRemaining: number;
  needsReveal: boolean;
  aiRevealed: boolean;
  campaignProgress: { reviewed: number; total: number };
  sessionStats: { reviewCount: number; streak: number };
}) {
  const total = Math.max(campaignProgress.total, 0);
  const reviewed = Math.min(campaignProgress.reviewed, total);
  const consensusPct = total > 0 ? Math.round((reviewed / total) * 100) : 0;
  const remainingLive = Math.max(0, total - reviewed);
  const warmupTarget = config.calibration.enabled ? config.calibration.warmupCount : 0;
  const warmupDone = Math.max(0, warmupTarget - warmupRemaining);

  return (
    <aside
      className="space-y-4"
      aria-label="Triage queue rail"
      data-testid="cedar-triage-rail"
    >
      {/* Calibration Warmup Track */}
      {(config.calibration.enabled || isWarmup || warmupRemaining > 0) && (
        <Card
          className={`border-card-border ${
            isWarmup ? "border-l-4 border-l-primary bg-primary/[0.03]" : ""
          }`}
          data-testid="rail-calibration-card"
        >
          <CardHeader className="pb-2 pt-3.5 px-4">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-primary" />
                Calibration Track
              </span>
              <Badge
                variant={isWarmup ? "default" : "secondary"}
                className="text-[10px] font-mono tabular-nums"
              >
                {warmupRemaining > 0 ? `${warmupRemaining} left` : "Cleared"}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-3.5 space-y-2">
            {warmupTarget > 0 && (
              <Progress
                value={Math.min(100, Math.round((warmupDone / warmupTarget) * 100))}
                className="h-1.5"
              />
            )}
            <p className="text-xs text-muted-foreground leading-snug">
              {isWarmup
                ? "Active warmup item. Feedback appears immediately; excluded from stakeholder exports."
                : warmupRemaining > 0
                  ? `${warmupRemaining} calibration warmup item(s) remaining before full live queue.`
                  : "Calibration warmups cleared. Now scoring live campaign items."}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Personal Queue vs Campaign Consensus */}
      <Card className="border-card-border" data-testid="rail-progress-card">
        <CardHeader className="pb-2 pt-3.5 px-4">
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Queue & Consensus
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-4 space-y-3.5">
          {/* Reviewer Session */}
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-md border border-border bg-muted/30 p-2.5">
              <div className="text-[11px] text-muted-foreground">Your Session</div>
              <div
                className="text-lg font-semibold font-mono tabular-nums text-foreground flex items-center gap-1.5 mt-0.5"
                data-testid="text-session-reviews"
              >
                <CheckCircle2 className="w-4 h-4 text-primary" />
                {sessionStats.reviewCount}
              </div>
            </div>
            <div className="rounded-md border border-border bg-muted/30 p-2.5">
              <div className="text-[11px] text-muted-foreground">Streak</div>
              <div
                className="text-lg font-semibold font-mono tabular-nums text-foreground flex items-center gap-1.5 mt-0.5"
                data-testid="text-session-streak"
              >
                <Zap className="w-4 h-4 text-amber-500" />
                {sessionStats.streak}
              </div>
            </div>
          </div>

          {/* Campaign Consensus */}
          <div className="space-y-1.5 pt-1 border-t border-border">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground font-medium">Campaign Consensus</span>
              <span
                className="font-mono tabular-nums font-medium text-foreground"
                data-testid="text-progress-percent"
              >
                {consensusPct}%
              </span>
            </div>
            <Progress value={consensusPct} className="h-2" />
            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
              <span data-testid="text-progress">
                {reviewed} / {total} decided
              </span>
              <span className="font-mono tabular-nums">{remainingLive} open</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Active Item Triage Context */}
      <Card className="border-card-border" data-testid="rail-context-card">
        <CardHeader className="pb-2 pt-3.5 px-4">
          <CardTitle className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5" />
            Triage Context
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3.5 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Scoring Mode</span>
            <Badge variant="outline" className="text-[11px] font-medium">
              {getScoringModeLabel(config.scoring.mode)}
            </Badge>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">AI Blinding</span>
            <Badge variant="secondary" className="text-[11px] inline-flex items-center gap-1">
              {needsReveal ? (
                <Lock className="w-3 h-3" />
              ) : aiRevealed ? (
                <Eye className="w-3 h-3" />
              ) : (
                <EyeOff className="w-3 h-3" />
              )}
              {getAiVisibilityLabel(config.blinding.aiVisibility)}
            </Badge>
          </div>
          {activePair && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Item Shape</span>
                <span className="font-medium text-foreground">
                  {getItemShapeLabel(activePair.itemShape)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Provenance</span>
                <span className="font-mono text-[11px] text-foreground">
                  {formatTokenLabel(activePair.resolutionLayer || "unspecified")}
                </span>
              </div>
            </>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Queue Order</span>
            <span className="text-foreground">
              {formatTokenLabel(config.queueStrategy)}
            </span>
          </div>
          {config.reasonTaxonomy.enabled && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Reason Policy</span>
              <span className="text-foreground font-medium">
                {config.reasonTaxonomy.requireReasonOnReject
                  ? "Required on reject"
                  : "Optional"}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Keyboard Legend */}
      <Card className="border-card-border">
        <CardContent className="p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Keyboard className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Shortcuts</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[11px] text-muted-foreground">
            {config.scoring.mode === "binary" && (
              <>
                <div className="flex items-center gap-1.5">
                  <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono text-[10px]">Left</kbd>
                  <span className="truncate">{config.scoring.binary.labels.negative}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono text-[10px]">Right</kbd>
                  <span className="truncate">{config.scoring.binary.labels.positive}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono text-[10px]">U</kbd>
                  <span className="truncate">{config.scoring.binary.labels.neutral}</span>
                </div>
              </>
            )}
            {config.scoring.mode === "numeric" && (
              <div className="col-span-2 flex items-center gap-1.5">
                <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono text-[10px]">
                  {Math.max(config.scoring.numeric.min, 1)}-{Math.min(config.scoring.numeric.max, 9)}
                </kbd>
                <span>Score value</span>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono text-[10px]">Down</kbd>
              <span>Skip item</span>
            </div>
            <div className="flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 bg-muted rounded font-mono text-[10px]">E</kbd>
              <span>Toggle drawer</span>
            </div>
          </div>
          <div className="pt-2 border-t border-border">
            <Button asChild variant="ghost" size="sm" className="w-full justify-start h-7 px-2 text-xs gap-1.5">
              <Link href="/vote-history">
                <History className="w-3.5 h-3.5" />
                My Vote History
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </aside>
  );
}
