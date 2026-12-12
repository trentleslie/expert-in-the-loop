import { useParams, Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ArrowLeft,
  Download,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Scale,
  GitCompare,
  ShieldCheck,
  Activity,
  Eye,
  Target,
} from "lucide-react";
import type { AdjudicationQueueResponse, VerificationReportBundle } from "@shared/statsTypes";
import { EVIDENCE_TIER_META, EVIDENCE_TIER_ORDER } from "@/lib/evidenceTiers";
import {
  formatMetricWithCI,
  formatPercent,
  getAiVisibilityLabel,
  getScoringModeLabel,
} from "@/lib/competitionCedar";
import { SampleSizePlannerCard } from "@/components/competition/SampleSizePlannerCard";

const EXPORT_FORMATS = [
  { key: "csv", label: "CSV" },
  { key: "tsv", label: "TSV" },
  { key: "json", label: "JSON" },
  { key: "sssom", label: "SSSOM TSV" },
  { key: "html", label: "HTML" },
  { key: "md", label: "Markdown" },
] as const;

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

  const { data: adjudications } = useQuery<AdjudicationQueueResponse>({
    queryKey: [`/api/campaigns/${campaignId}/adjudications`],
    enabled: !!campaignId && !!report,
  });

  if (isLoading) {
    return (
      <div className="p-6 max-w-7xl mx-auto space-y-4">
        <Skeleton className="h-9 w-80" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <Skeleton className="h-28" />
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
      <div className="p-6 max-w-3xl mx-auto">
        <Card className="border-card-border">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
            <h2 className="text-lg font-semibold">Report Unavailable</h2>
            <p className="text-sm text-muted-foreground">
              {(error as Error)?.message || "You do not have permission to view this campaign report or it does not exist."}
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

  const alphaFmt = formatMetricWithCI(
    stats.krippendorffAlpha.value,
    stats.krippendorffAlpha.ci95,
  );
  const gwetFmt = formatMetricWithCI(stats.gwetAC.value, stats.gwetAC.ci95);

  const dsMeanConfidence =
    stats.dawidSkene.itemPosteriors.length > 0
      ? stats.dawidSkene.itemPosteriors.reduce((s, p) => s + p.confidence, 0) /
        stats.dawidSkene.itemPosteriors.length
      : null;

  const sentinelTotals = stats.sentinelSummary.reduce(
    (acc, r) => ({
      total: acc.total + r.totalSentinels,
      correct: acc.correct + r.correctSentinels,
    }),
    { total: 0, correct: 0 },
  );
  const aggregateSentinelAccuracy =
    sentinelTotals.total > 0 ? sentinelTotals.correct / sentinelTotals.total : null;

  const disputedCount = adjudications?.disputedItems.length ?? campaign.disputedItems;
  const chainCount = adjudications?.transitiveChains.length ?? 0;

  const tierTotal = EVIDENCE_TIER_ORDER.reduce(
    (sum, t) => sum + (campaign.evidenceTiers[t] ?? 0),
    0,
  );

  return (
    <div className="min-h-screen bg-background">
      <div className="p-5 sm:p-6 max-w-7xl mx-auto space-y-6">
        {/* Scorecard Header + Adjudication/Chain Badges */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2 h-7">
                <Link href={`/campaigns/${campaignId}/results`}>
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Results
                </Link>
              </Button>
              <Badge variant="outline" className="text-xs">
                {getScoringModeLabel(campaign.scoringMode)}
              </Badge>
              <Badge variant="secondary" className="text-xs">
                {campaign.consensusMethod === "dawid_skene" ? "Dawid-Skene" : "Threshold"}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {getAiVisibilityLabel(
                  campaign.aiVisibility as "always_show" | "blind_ai" | "human_first_reveal",
                )}
              </Badge>
            </div>
            <h1 className="text-2xl font-semibold text-foreground" data-testid="heading-report-title">
              Verification Report: {campaign.name}
            </h1>
            <p className="text-xs text-muted-foreground">
              GRRAS &amp; DECIDE-AI verification scorecard generated{" "}
              {new Date(report.generatedAt).toLocaleString()} | {campaign.reviewedItems}/{campaign.totalItems} items reviewed by {stats.raterCount} rater(s) ({stats.voteCount} votes)
            </p>
          </div>

          {/* Integrated Adjudication & Chain Status Links */}
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              asChild
              variant={disputedCount > 0 ? "default" : "outline"}
              size="sm"
              className="gap-1.5"
              data-testid="link-report-adjudicate"
            >
              <Link href={`/campaigns/${campaignId}/adjudicate`}>
                <Scale className="w-3.5 h-3.5" />
                <span>Disputed: {disputedCount}</span>
              </Link>
            </Button>
            <Button
              asChild
              variant={chainCount > 0 ? "destructive" : "outline"}
              size="sm"
              className="gap-1.5"
              data-testid="link-report-chains"
            >
              <Link href={`/campaigns/${campaignId}/adjudicate`}>
                <GitCompare className="w-3.5 h-3.5" />
                <span>Chain Flags: {chainCount}</span>
              </Link>
            </Button>
          </div>
        </div>

        {/* Top 6-Format Export Action Bar */}
        <div
          className="rounded-lg border border-border bg-card px-4 py-3 flex items-center justify-between gap-3 flex-wrap"
          data-testid="report-export-bar"
        >
          <div className="flex items-center gap-2 text-xs font-medium text-foreground">
            <Download className="w-4 h-4 text-primary" />
            <span>Export Verified Outputs (6 Formats):</span>
          </div>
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

        {/* Headline Verification KPIs Scorecard (Above the Fold) */}
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4"
          data-testid="report-kpi-scorecard"
        >
          {/* 1. Krippendorff Alpha */}
          <Card className="border-card-border">
            <CardHeader className="pb-1.5 pt-4 px-4">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-primary" />
                Krippendorff Alpha
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums" data-testid="kpi-alpha">
                {alphaFmt.primary}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 text-xs text-muted-foreground space-y-0.5">
              <p className="font-mono text-[11px]">
                {alphaFmt.range ?? (stats.krippendorffAlpha.note || "Insufficient overlap")}
              </p>
            </CardContent>
          </Card>

          {/* 2. Gwet AC1/AC2 */}
          <Card className="border-card-border">
            <CardHeader className="pb-1.5 pt-4 px-4">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-primary" />
                Gwet {stats.gwetAC.coefficient}
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums" data-testid="kpi-gwet">
                {gwetFmt.primary}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 text-xs text-muted-foreground space-y-0.5">
              <p className="font-mono text-[11px]">
                {gwetFmt.range ?? (stats.gwetAC.note || "Chance-corrected")}
              </p>
            </CardContent>
          </Card>

          {/* 3. Dawid-Skene Certainty */}
          <Card className="border-card-border">
            <CardHeader className="pb-1.5 pt-4 px-4">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                Dawid-Skene Certainty
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums" data-testid="kpi-dawid-skene">
                {formatPercent(dsMeanConfidence)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 text-xs text-muted-foreground">
              {stats.dawidSkene.converged
                ? `Converged (${stats.dawidSkene.iterations} iter, ${stats.dawidSkene.raters.length} raters)`
                : stats.dawidSkene.note || "Awaiting multi-rater overlap"}
            </CardContent>
          </Card>

          {/* 4. Anchoring Rate */}
          <Card className="border-card-border">
            <CardHeader className="pb-1.5 pt-4 px-4">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-primary" />
                Anchoring Shift Rate
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums" data-testid="kpi-anchoring">
                {formatPercent(stats.anchoring.shiftRate)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 text-xs text-muted-foreground">
              {stats.anchoring.changedCount} / {stats.anchoring.revealCount} reveals changed
              {stats.anchoring.towardAiRate != null
                ? ` (${formatPercent(stats.anchoring.towardAiRate)} toward AI)`
                : ""}
            </CardContent>
          </Card>

          {/* 5. Sentinel Accuracy */}
          <Card className="border-card-border">
            <CardHeader className="pb-1.5 pt-4 px-4">
              <CardDescription className="text-xs font-medium flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-primary" />
                Sentinel Accuracy
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums" data-testid="kpi-sentinel">
                {formatPercent(aggregateSentinelAccuracy)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 text-xs text-muted-foreground">
              {sentinelTotals.total > 0
                ? `${sentinelTotals.correct} / ${sentinelTotals.total} hidden checks passed`
                : "No sentinel votes recorded"}
            </CardContent>
          </Card>
        </div>

        {/* Evidence Tier Distribution + Study Plan Check */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="border-card-border lg:col-span-2">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Evidence Tier Distribution</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                {tierTotal > 0 &&
                  EVIDENCE_TIER_ORDER.map((t) => {
                    const count = campaign.evidenceTiers[t] ?? 0;
                    if (count === 0) return null;
                    return (
                      <div
                        key={t}
                        style={{
                          width: `${(count / tierTotal) * 100}%`,
                          backgroundColor: EVIDENCE_TIER_META[t].barColor,
                        }}
                        title={`${EVIDENCE_TIER_META[t].label}: ${count}`}
                      />
                    );
                  })}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {EVIDENCE_TIER_ORDER.map((t) => (
                  <div
                    key={t}
                    className="flex items-center justify-between rounded-md border border-border px-2.5 py-1.5"
                  >
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: EVIDENCE_TIER_META[t].barColor }}
                      />
                      {EVIDENCE_TIER_META[t].label}
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {campaign.evidenceTiers[t] ?? 0}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card className="border-card-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold">Specific Agreement &amp; Plan</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-md border border-border p-2.5">
                  <p className="text-muted-foreground">Positive Specific</p>
                  <p className="text-lg font-mono font-semibold tabular-nums mt-0.5">
                    {stats.specificAgreement.positive != null
                      ? stats.specificAgreement.positive.toFixed(3)
                      : "N/A"}
                  </p>
                </div>
                <div className="rounded-md border border-border p-2.5">
                  <p className="text-muted-foreground">Negative Specific</p>
                  <p className="text-lg font-mono font-semibold tabular-nums mt-0.5">
                    {stats.specificAgreement.negative != null
                      ? stats.specificAgreement.negative.toFixed(3)
                      : "N/A"}
                  </p>
                </div>
              </div>
              {studyPlanCheck ? (
                <div className="rounded-md border border-border bg-muted/30 p-2.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-foreground">Study Plan Target</span>
                    <Badge variant={studyPlanCheck.targetMet ? "default" : "secondary"}>
                      {studyPlanCheck.targetMet ? "Met" : "In Progress"}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    Raters: {studyPlanCheck.observedRaters} / {studyPlanCheck.targetRaters ?? "unset"} | Items: {studyPlanCheck.observedItems} / {studyPlanCheck.targetItems ?? "unset"}
                  </p>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  Use the Rotondi-Donner planner below to size target raters and items.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Below the Fold: Detailed Statistical Verification Tables */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Dawid-Skene Rater Diagnostics & Sentinel Table */}
          <Card className="border-card-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Rater Diagnostics &amp; Sentinel Checks</CardTitle>
              <CardDescription className="text-xs">
                Per-rater Dawid-Skene latent accuracy and hidden gold-standard sentinel performance
              </CardDescription>
            </CardHeader>
            <CardContent>
              {stats.dawidSkene.raters.length === 0 && stats.sentinelSummary.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4">
                  No rater diagnostics available yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Reviewer</TableHead>
                      <TableHead className="text-right">Votes</TableHead>
                      <TableHead className="text-right">DS Accuracy</TableHead>
                      <TableHead className="text-right">Sentinels</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(stats.dawidSkene.raters.length > 0
                      ? stats.dawidSkene.raters
                      : stats.sentinelSummary.map((s) => ({
                          userId: s.userId,
                          displayName: s.displayName,
                          email: s.email,
                          voteCount: s.totalSentinels,
                          accuracy: null,
                        }))
                    ).map((r) => {
                      const sent = stats.sentinelSummary.find((s) => s.userId === r.userId);
                      return (
                        <TableRow key={r.userId}>
                          <TableCell className="text-xs font-medium">
                            {r.displayName || r.email || r.userId}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {r.voteCount}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {formatPercent(r.accuracy)}
                          </TableCell>
                          <TableCell className="text-right font-mono text-xs tabular-nums">
                            {sent && sent.totalSentinels > 0
                              ? `${sent.correctSentinels}/${sent.totalSentinels} (${formatPercent(sent.accuracy)})`
                              : "-"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          {/* AI Confidence Calibration & Reason Breakdown */}
          <Card className="border-card-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-base">AI Calibration &amp; Override Reasons</CardTitle>
              <CardDescription className="text-xs">
                AI confidence strata compared against expert consensus, plus structured override frequencies
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {stats.aiVsExpert.length > 0 ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>AI Confidence Band</TableHead>
                      <TableHead className="text-right">Items</TableHead>
                      <TableHead className="text-right">Agreed</TableHead>
                      <TableHead className="text-right">Rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.aiVsExpert.map((b) => (
                      <TableRow key={b.bucket}>
                        <TableCell className="font-mono text-xs">{b.bucket}</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {b.totalItems}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {b.agreedCount}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {formatPercent(b.agreementRate)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-xs text-muted-foreground">
                  No AI confidence calibration bands available yet.
                </p>
              )}

              {stats.reasonBreakdown.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <p className="text-xs font-semibold text-foreground">Override Reason Breakdown</p>
                  <div className="space-y-1.5">
                    {stats.reasonBreakdown.map((rc) => (
                      <div
                        key={rc.code}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <span className="text-muted-foreground truncate">{rc.label}</span>
                        <span className="font-mono tabular-nums text-foreground shrink-0">
                          {rc.count} ({Math.round(rc.pct)}%)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Interactive Rotondi-Donner Sample-Size Planner */}
        <SampleSizePlannerCard defaultRaters={Math.max(2, stats.raterCount || 3)} />

        {/* GRRAS & DECIDE-AI Verification Checklist */}
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">GRRAS &amp; DECIDE-AI Verification Checklist</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Framework</TableHead>
                  <TableHead>Criterion</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {checklist.map((entry) => (
                  <TableRow key={`${entry.section}-${entry.item}`}>
                    <TableCell className="font-medium text-xs">{entry.section}</TableCell>
                    <TableCell className="text-sm">{entry.item}</TableCell>
                    <TableCell>
                      <Badge
                        variant={
                          entry.status === "met"
                            ? "default"
                            : entry.status === "partial"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {entry.status.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{entry.detail}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
