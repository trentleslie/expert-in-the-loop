import { useState, useMemo } from "react";
import { useParams, Link } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiRequest } from "@/lib/queryClient";
import { EVIDENCE_TIER_META, EVIDENCE_TIER_ORDER } from "@/lib/evidenceTiers";
import {
  describeAiVisibility,
  describeScoringMode,
  formatMetricWithCI,
  formatPercent,
} from "@/lib/competitionHelpers";
import {
  ArrowLeft,
  Download,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Scale,
  Calculator,
  Loader2,
  ShieldCheck,
  Clock,
  MinusCircle,
} from "lucide-react";
import type { SampleSizeResponse, VerificationReportBundle } from "@shared/statsTypes";

const EXPORT_FORMATS = [
  { key: "csv", label: "CSV" },
  { key: "tsv", label: "TSV" },
  { key: "json", label: "JSON" },
  { key: "sssom", label: "SSSOM TSV" },
  { key: "html", label: "HTML" },
  { key: "md", label: "Markdown" },
] as const;

function ChecklistStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "met":
      return (
        <Badge variant="outline" className="gap-1 bg-success-bg text-success border-success-border">
          <CheckCircle2 className="w-3 h-3" />
          Met
        </Badge>
      );
    case "partial":
      return (
        <Badge variant="outline" className="gap-1 bg-warning-bg text-warning border-warning-border">
          <Clock className="w-3 h-3" />
          Partial
        </Badge>
      );
    case "missing":
      return (
        <Badge variant="outline" className="gap-1 bg-danger-bg text-danger border-danger-border">
          <AlertTriangle className="w-3 h-3" />
          Missing
        </Badge>
      );
    default:
      return (
        <Badge variant="outline" className="gap-1 bg-neutral-100 text-neutral-600 border-neutral-200">
          <MinusCircle className="w-3 h-3" />
          N/A
        </Badge>
      );
  }
}

export default function ReportPage() {
  const { id: campaignId } = useParams<{ id: string }>();

  const {
    data: report,
    isLoading,
    error,
  } = useQuery<VerificationReportBundle>({
    queryKey: [`/api/campaigns/${campaignId}/report`],
    enabled: !!campaignId,
  });

  // Interactive Rotondi-Donner sample-size planner state
  const [targetRaters, setTargetRaters] = useState("3");
  const [expectedAgreement, setExpectedAgreement] = useState("0.80");
  const [expectedPrevalence, setExpectedPrevalence] = useState("0.50");
  const [desiredCiWidth, setDesiredCiWidth] = useState("0.15");
  const [sampleSizeResult, setSampleSizeResult] = useState<SampleSizeResponse | null>(null);
  const [sampleSizeError, setSampleSizeError] = useState<string | null>(null);

  const sampleSizeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/stats/sample-size", {
        targetRaters: Number(targetRaters),
        expectedAgreement: Number(expectedAgreement),
        expectedPrevalence: Number(expectedPrevalence),
        desiredCiWidth: Number(desiredCiWidth),
      });
      return (await res.json()) as SampleSizeResponse;
    },
    onSuccess: (data) => {
      setSampleSizeError(null);
      setSampleSizeResult(data);
    },
    onError: (err: Error) => {
      setSampleSizeResult(null);
      setSampleSizeError(err.message || "Invalid sample-size parameters.");
    },
  });

  const sentinelAggregate = useMemo(() => {
    const list = report?.stats.sentinelSummary ?? [];
    const total = list.reduce((sum, r) => sum + r.totalSentinels, 0);
    const correct = list.reduce((sum, r) => sum + r.correctSentinels, 0);
    return {
      total,
      correct,
      rate: total > 0 ? correct / total : null,
    };
  }, [report?.stats.sentinelSummary]);

  const meanPosteriorCertainty = useMemo(() => {
    const posteriors = report?.stats.dawidSkene.itemPosteriors ?? [];
    if (posteriors.length === 0) return null;
    const sum = posteriors.reduce((acc, item) => acc + item.confidence, 0);
    return sum / posteriors.length;
  }, [report?.stats.dawidSkene.itemPosteriors]);

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <Card className="border-card-border">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
            <h2 className="text-lg font-semibold">Report Unavailable</h2>
            <p className="text-sm text-muted-foreground">
              {(error as Error)?.message ||
                "You do not have permission to view this campaign report or it does not exist."}
            </p>
            <Button asChild variant="outline">
              <Link href="/">Return Home</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const { campaign, stats, checklist, studyPlanCheck } = report;
  const alphaDisplay = formatMetricWithCI(stats.krippendorffAlpha.value, stats.krippendorffAlpha.ci95);
  const gwetDisplay = formatMetricWithCI(stats.gwetAC.value, stats.gwetAC.ci95);
  const totalTierItems = EVIDENCE_TIER_ORDER.reduce(
    (sum, tier) => sum + (campaign.evidenceTiers[tier] ?? 0),
    0,
  );
  const metCount = checklist.filter((c) => c.status === "met").length;

  return (
    <div className="space-y-6">
      {/* ABOVE THE FOLD 1: Executive Verification Banner */}
      <div
        className="rounded-lg border border-border bg-card p-5 space-y-4"
        data-testid="banner-executive-verification"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2 h-8">
                <Link href={`/campaigns/${campaignId}/results`}>
                  <ArrowLeft className="w-4 h-4" />
                  Results
                </Link>
              </Button>
              <Badge variant="outline" className="text-xs">
                {describeScoringMode(campaign.scoringMode)}
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {campaign.consensusMethod === "dawid_skene" ? "Dawid-Skene EM" : "Threshold Consensus"}
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {describeAiVisibility(campaign.aiVisibility)}
              </Badge>
              {studyPlanCheck && (
                <Badge
                  variant="outline"
                  className={
                    studyPlanCheck.targetMet
                      ? "bg-success-bg text-success border-success-border text-xs"
                      : "bg-warning-bg text-warning border-warning-border text-xs"
                  }
                >
                  Study Plan: {studyPlanCheck.targetMet ? "Target Met" : "In Progress"}
                </Badge>
              )}
            </div>
            <h1 className="text-2xl font-semibold text-foreground tracking-tight">
              Verification Report: {campaign.name}
            </h1>
            <p className="text-xs text-muted-foreground">
              GRRAS & DECIDE-AI statistical verification bundle generated{" "}
              {new Date(report.generatedAt).toLocaleString()} ({metCount}/{checklist.length} criteria met)
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button asChild variant="outline" size="sm" className="gap-1.5" data-testid="link-report-adjudicate">
              <Link href={`/campaigns/${campaignId}/adjudicate`}>
                <Scale className="w-4 h-4" />
                Adjudication
                {campaign.disputedItems > 0 && (
                  <Badge variant="destructive" className="ml-1 text-[10px] px-1.5 py-0">
                    {campaign.disputedItems}
                  </Badge>
                )}
              </Link>
            </Button>
          </div>
        </div>

        {/* ABOVE THE FOLD 2: 6-Format Export Action Bar */}
        <div
          className="flex items-center justify-between gap-3 flex-wrap pt-3 border-t border-border"
          data-testid="bar-export-formats"
        >
          <span className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
            <Download className="w-3.5 h-3.5" />
            Export decision-ready bundle (6 formats):
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {EXPORT_FORMATS.map((fmt) => (
              <Button
                key={fmt.key}
                asChild
                variant={fmt.key === "sssom" || fmt.key === "html" ? "default" : "outline"}
                size="sm"
                className="h-8 gap-1.5 text-xs"
                data-testid={`button-export-${fmt.key}`}
              >
                <a href={`/api/campaigns/${campaignId}/export?format=${fmt.key}`} download>
                  {fmt.key === "html" || fmt.key === "md" ? (
                    <FileText className="w-3.5 h-3.5" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  {fmt.label}
                </a>
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* ABOVE THE FOLD 3: 4 Headline KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" data-testid="grid-report-kpis">
        <Card className="border-card-border">
          <CardHeader className="pb-1.5 pt-4 px-4">
            <CardDescription className="text-xs font-medium">Items Reviewed & Consensus</CardDescription>
            <CardTitle className="text-2xl font-semibold tabular-nums" data-testid="kpi-items-reviewed">
              {campaign.reviewedItems} / {campaign.totalItems}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 text-xs text-muted-foreground space-y-1">
            <p className="tabular-nums">
              <strong className="text-success">{campaign.evidenceTiers.expert_confirmed ?? 0}</strong> confirmed,{" "}
              <strong className="text-destructive">{campaign.evidenceTiers.expert_rejected ?? 0}</strong> rejected
            </p>
            <p className="tabular-nums">
              {campaign.disputedItems} disputed, {campaign.deprecatedItems} deprecated
            </p>
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-1.5 pt-4 px-4">
            <CardDescription className="text-xs font-medium">Krippendorff&apos;s Alpha</CardDescription>
            <CardTitle className="text-2xl font-mono font-semibold tabular-nums" data-testid="kpi-krippendorff-alpha">
              {alphaDisplay.headline}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 text-xs text-muted-foreground space-y-1">
            <p className="font-mono tabular-nums text-foreground">
              {alphaDisplay.ciLabel ?? "CI unavailable (insufficient overlap)"}
            </p>
            <p>{stats.krippendorffAlpha.note ?? "1,000-resample item-cluster bootstrap"}</p>
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-1.5 pt-4 px-4">
            <CardDescription className="text-xs font-medium">
              Gwet&apos;s {stats.gwetAC.coefficient}
            </CardDescription>
            <CardTitle className="text-2xl font-mono font-semibold tabular-nums" data-testid="kpi-gwet-ac">
              {gwetDisplay.headline}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 text-xs text-muted-foreground space-y-1">
            <p className="font-mono tabular-nums text-foreground">
              {gwetDisplay.ciLabel ?? "CI unavailable"}
            </p>
            <p className="tabular-nums">
              {stats.raterCount} raters, {stats.voteCount} active votes
            </p>
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-1.5 pt-4 px-4">
            <CardDescription className="text-xs font-medium">
              Dawid-Skene / Sentinels / Anchoring
            </CardDescription>
            <CardTitle className="text-2xl font-mono font-semibold tabular-nums" data-testid="kpi-ds-certainty">
              {meanPosteriorCertainty != null ? formatPercent(meanPosteriorCertainty, 1) : "N/A"}
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 text-xs text-muted-foreground space-y-1">
            <p className="tabular-nums">
              Sentinels:{" "}
              <strong className="text-foreground">
                {sentinelAggregate.total > 0
                  ? `${formatPercent(sentinelAggregate.rate, 0)} (${sentinelAggregate.correct}/${sentinelAggregate.total})`
                  : "None graded"}
              </strong>
            </p>
            <p className="tabular-nums">
              Anchoring shifts:{" "}
              <strong className="text-foreground">
                {stats.anchoring.changedCount}/{stats.anchoring.revealCount}
              </strong>{" "}
              ({formatPercent(stats.anchoring.shiftRate, 0)})
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Evidence Tier Breakdown */}
      <Card className="border-card-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Evidence Tier Distribution</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
            {totalTierItems > 0 &&
              EVIDENCE_TIER_ORDER.map((tier) => {
                const count = campaign.evidenceTiers[tier] ?? 0;
                if (count === 0) return null;
                return (
                  <div
                    key={tier}
                    style={{
                      width: `${(count / totalTierItems) * 100}%`,
                      backgroundColor: EVIDENCE_TIER_META[tier].barColor,
                    }}
                    title={`${EVIDENCE_TIER_META[tier].label}: ${count}`}
                  />
                );
              })}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
            {EVIDENCE_TIER_ORDER.map((tier) => {
              const meta = EVIDENCE_TIER_META[tier];
              const count = campaign.evidenceTiers[tier] ?? 0;
              return (
                <div key={tier} className="flex items-center gap-1.5 tabular-nums">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: meta.barColor }}
                  />
                  <span className="text-muted-foreground">{meta.label}:</span>
                  <strong className="text-foreground">{count}</strong>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* BELOW THE FOLD: Statistical Verification Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Specific Agreement & Cognitive-Forcing Anchoring */}
        <Card className="border-card-border">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Specific Agreement & Cognitive Forcing</CardTitle>
            <CardDescription>
              Conditional agreement rates and Stage 1 to Stage 2 AI anchoring diagnostics
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-md border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Positive Specific Agreement</p>
                <p className="text-xl font-mono font-semibold tabular-nums mt-0.5" data-testid="stat-specific-pos">
                  {formatPercent(stats.specificAgreement.positive, 1)}
                </p>
              </div>
              <div className="rounded-md border border-border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Negative Specific Agreement</p>
                <p className="text-xl font-mono font-semibold tabular-nums mt-0.5" data-testid="stat-specific-neg">
                  {formatPercent(stats.specificAgreement.negative, 1)}
                </p>
              </div>
            </div>

            <div className="rounded-md border border-border p-3 space-y-2 text-xs">
              <p className="font-semibold text-foreground">Human-First Reveal Anchoring Breakdown</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                <div>
                  <span className="text-muted-foreground block">Reveals</span>
                  <strong className="text-sm font-mono">{stats.anchoring.revealCount}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Changed</span>
                  <strong className="text-sm font-mono">{stats.anchoring.changedCount}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Shift Rate</span>
                  <strong className="text-sm font-mono">{formatPercent(stats.anchoring.shiftRate, 1)}</strong>
                </div>
                <div>
                  <span className="text-muted-foreground block">Toward AI</span>
                  <strong className="text-sm font-mono">{formatPercent(stats.anchoring.towardAiRate, 1)}</strong>
                </div>
              </div>
            </div>

            {stats.reasonBreakdown.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">Override Reason Code Breakdown</p>
                <div className="space-y-1.5">
                  {stats.reasonBreakdown.map((rc) => (
                    <div key={rc.code} className="flex items-center justify-between text-xs gap-2">
                      <span className="truncate text-foreground">{rc.label}</span>
                      <span className="font-mono tabular-nums text-muted-foreground shrink-0">
                        {rc.count} ({rc.pct.toFixed(0)}%)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Interactive Rotondi-Donner Sample-Size Planner */}
        <Card className="border-card-border" data-testid="card-sample-size-planner">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Calculator className="w-4 h-4 text-primary" />
              Rotondi-Donner Sample-Size Planner
            </CardTitle>
            <CardDescription>
              Estimate required items and total reviews to hit a target inter-rater reliability CI width
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ss-raters" className="text-xs">Target Raters (k)</Label>
                <Input
                  id="ss-raters"
                  type="number"
                  min={2}
                  max={50}
                  value={targetRaters}
                  onChange={(e) => setTargetRaters(e.target.value)}
                  data-testid="input-ss-raters"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ss-agreement" className="text-xs">Expected Agreement (0.01-0.99)</Label>
                <Input
                  id="ss-agreement"
                  type="number"
                  step="0.01"
                  min={0.01}
                  max={0.99}
                  value={expectedAgreement}
                  onChange={(e) => setExpectedAgreement(e.target.value)}
                  data-testid="input-ss-agreement"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ss-prevalence" className="text-xs">Expected Prevalence (0.01-0.99)</Label>
                <Input
                  id="ss-prevalence"
                  type="number"
                  step="0.01"
                  min={0.01}
                  max={0.99}
                  value={expectedPrevalence}
                  onChange={(e) => setExpectedPrevalence(e.target.value)}
                  data-testid="input-ss-prevalence"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ss-ci-width" className="text-xs">Desired 95% CI Width (0.02-0.80)</Label>
                <Input
                  id="ss-ci-width"
                  type="number"
                  step="0.01"
                  min={0.02}
                  max={0.8}
                  value={desiredCiWidth}
                  onChange={(e) => setDesiredCiWidth(e.target.value)}
                  data-testid="input-ss-ci-width"
                />
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              className="w-full gap-2"
              onClick={() => sampleSizeMutation.mutate()}
              disabled={sampleSizeMutation.isPending}
              data-testid="button-compute-sample-size"
            >
              {sampleSizeMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Calculator className="w-4 h-4" />
              )}
              Calculate Required Sample Size
            </Button>

            {sampleSizeError && (
              <p className="text-xs text-destructive" role="alert">
                {sampleSizeError}
              </p>
            )}

            {sampleSizeResult && (
              <div
                className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-1.5"
                data-testid="result-sample-size"
              >
                <div className="grid grid-cols-2 gap-3 tabular-nums">
                  <div>
                    <span className="text-xs text-muted-foreground block">Required Items</span>
                    <strong className="text-xl font-mono text-foreground">
                      {sampleSizeResult.requiredItems}
                    </strong>
                  </div>
                  <div>
                    <span className="text-xs text-muted-foreground block">Total Reviews</span>
                    <strong className="text-xl font-mono text-foreground">
                      {sampleSizeResult.totalReviews}
                    </strong>
                  </div>
                </div>
                {sampleSizeResult.notes && (
                  <p className="text-xs text-muted-foreground">{sampleSizeResult.notes}</p>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Dawid-Skene Rater Diagnostics & Hidden Sentinel Accuracy */}
      {(stats.dawidSkene.raters.length > 0 || stats.sentinelSummary.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="border-card-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Dawid-Skene Rater Diagnostics</CardTitle>
              <CardDescription>
                {stats.dawidSkene.converged
                  ? `Converged in ${stats.dawidSkene.iterations} EM iterations`
                  : stats.dawidSkene.note ?? "Insufficient multi-rater overlap for EM convergence"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {stats.dawidSkene.raters.length === 0 ? (
                <p className="text-sm text-muted-foreground">No rater diagnostics available yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reviewer</TableHead>
                      <TableHead className="text-right">Votes</TableHead>
                      <TableHead className="text-right">Accuracy</TableHead>
                      <TableHead className="text-right">Sens / Spec</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.dawidSkene.raters.map((r) => (
                      <TableRow key={r.userId}>
                        <TableCell className="text-xs font-medium">
                          {r.displayName || r.email || r.userId}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {r.voteCount}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {formatPercent(r.accuracy, 0)}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {formatPercent(r.sensitivity, 0)} / {formatPercent(r.specificity, 0)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card className="border-card-border">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" />
                Hidden Sentinel Accuracy & AI Calibration
              </CardTitle>
              <CardDescription>
                Per-reviewer accuracy on hidden gold-standard checks and AI confidence calibration
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {stats.sentinelSummary.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reviewer</TableHead>
                      <TableHead className="text-right">Correct</TableHead>
                      <TableHead className="text-right">Accuracy</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.sentinelSummary.map((s) => (
                      <TableRow key={s.userId}>
                        <TableCell className="text-xs font-medium">
                          {s.displayName || s.email || s.userId}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {s.correctSentinels} / {s.totalSentinels}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {formatPercent(s.accuracy, 0)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No hidden sentinel items have been scored in this campaign yet.
                </p>
              )}

              {stats.aiVsExpert.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-border">
                  <p className="text-xs font-semibold text-foreground">
                    AI Confidence Calibration vs Expert Consensus
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {stats.aiVsExpert.map((b) => (
                      <div key={b.bucket} className="rounded border border-border bg-muted/30 p-2 text-xs">
                        <p className="font-mono text-muted-foreground">{b.bucket}</p>
                        <p className="font-mono font-semibold text-foreground tabular-nums">
                          {formatPercent(b.agreementRate, 0)}{" "}
                          <span className="font-normal text-muted-foreground">
                            ({b.agreedCount}/{b.totalItems})
                          </span>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* GRRAS & DECIDE-AI Verification Checklist */}
      <Card className="border-card-border">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">GRRAS & DECIDE-AI Compliance Checklist</CardTitle>
          <CardDescription>
            Automated reporting readiness audit across reliability and AI decision-support guidelines
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-28">Framework</TableHead>
                <TableHead>Criterion</TableHead>
                <TableHead className="w-32">Status</TableHead>
                <TableHead>Detail</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {checklist.map((entry) => (
                <TableRow key={`${entry.section}-${entry.item}`}>
                  <TableCell className="font-medium text-xs">{entry.section}</TableCell>
                  <TableCell className="text-sm font-medium">{entry.item}</TableCell>
                  <TableCell>
                    <ChecklistStatusBadge status={entry.status} />
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{entry.detail}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
