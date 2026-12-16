import { useState } from "react";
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
import { useToast } from "@/hooks/use-toast";
import { SampleSizePlanner } from "@/components/competition/SampleSizePlanner";
import {
  extractFilenameFromDisposition,
  formatApiError,
  formatMetricWithCI,
  formatPercent,
  summarizeVerificationScorecard,
} from "@/lib/competitionHelpers";
import { EVIDENCE_TIER_META, EVIDENCE_TIER_ORDER } from "@/lib/evidenceTiers";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Printer,
  Scale,
  ShieldCheck,
} from "lucide-react";
import { resolveCampaignConfig } from "@shared/campaignConfig";
import type { Campaign } from "@shared/schema";
import type { VerificationReportBundle } from "@shared/statsTypes";

function ScorecardTile({
  label,
  value,
  subtext,
  accent = "navy",
  testId,
}: {
  label: string;
  value: string;
  subtext: string;
  accent?: "navy" | "teal" | "green" | "crimson";
  testId?: string;
}) {
  const accentBorder =
    accent === "green"
      ? "border-t-[#005B33]"
      : accent === "teal"
        ? "border-t-[#3AC2CB]"
        : accent === "crimson"
          ? "border-t-[#E21C52]"
          : "border-t-[#113682]";

  return (
    <Card className={`border-border bg-white border-t-2 ${accentBorder}`} data-testid={testId}>
      <CardHeader className="pb-1.5 pt-4 px-4">
        <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
          {label}
        </CardDescription>
        <CardTitle className="text-2xl font-mono font-semibold tabular-nums text-[#0B152D]">
          {value}
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4 pt-0 text-xs text-muted-foreground leading-snug">
        {subtext}
      </CardContent>
    </Card>
  );
}

export default function ReportPage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const { toast } = useToast();
  const [exportingFormat, setExportingFormat] = useState<string | null>(null);

  const {
    data: report,
    isLoading,
    error,
  } = useQuery<VerificationReportBundle>({
    queryKey: [`/api/campaigns/${campaignId}/report`],
    enabled: !!campaignId,
  });

  const { data: campaignRecord } = useQuery<Campaign>({
    queryKey: [`/api/campaigns/${campaignId}`],
    enabled: !!campaignId,
  });

  const handleExport = async (format: "html" | "md" | "sssom" | "csv" | "tsv" | "json") => {
    if (!campaignId) return;
    setExportingFormat(format);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/export?format=${format}`, {
        credentials: "include",
      });
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`${res.status}: ${text || res.statusText}`);
      }
      const fallbackExt = format === "sssom" ? "sssom.tsv" : format;
      const fallbackName = `campaign-${campaignId}-report.${fallbackExt}`;
      const filename = extractFilenameFromDisposition(
        res.headers.get("Content-Disposition"),
        fallbackName,
      );
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: "Export failed",
        description: formatApiError(err, `Could not export ${format.toUpperCase()} report.`),
        variant: "destructive",
      });
    } finally {
      setExportingFormat(null);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#FAFBFD] p-6">
        <div className="max-w-6xl mx-auto space-y-5">
          <Skeleton className="h-10 w-80" />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="min-h-screen bg-[#FAFBFD] p-6 flex items-center justify-center">
        <Card className="max-w-md w-full border-border bg-white">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-[#E21C52] mx-auto" />
            <h2 className="text-lg font-semibold text-[#0B152D]">Report Unavailable</h2>
            <p className="text-sm text-muted-foreground">
              {formatApiError(
                error,
                "You do not have permission to view this campaign report or it does not exist.",
              )}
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
  const alpha = formatMetricWithCI(stats.krippendorffAlpha.value, stats.krippendorffAlpha.ci95);
  const gwet = formatMetricWithCI(stats.gwetAC.value, stats.gwetAC.ci95);
  const summary = summarizeVerificationScorecard(stats);

  const tierTotal = EVIDENCE_TIER_ORDER.reduce(
    (sum, t) => sum + (campaign.evidenceTiers?.[t] ?? 0),
    0,
  );

  const sentinelByUser = new Map(stats.sentinelSummary.map((s) => [s.userId, s]));

  return (
    <div className="min-h-screen bg-[#FAFBFD] print:bg-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Top Scorecard Header + One-Click 6-Format Export Action Bar */}
        <header className="rounded-lg border border-border bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap print:hidden">
                <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2 h-7 text-xs">
                  <Link href={`/campaigns/${campaignId}/results`}>
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Results
                  </Link>
                </Button>
                <Badge variant="outline" className="font-mono text-xs text-[#113682] border-[#113682]/30">
                  {campaign.scoringMode}
                </Badge>
                <Badge variant="secondary" className="font-mono text-xs bg-[#F4F6FA] text-[#0B152D]">
                  {campaign.consensusMethod}
                </Badge>
                <Badge variant="outline" className="font-mono text-xs">
                  {campaign.aiVisibility}
                </Badge>
              </div>
              <h1 className="text-xl sm:text-2xl font-semibold text-[#0B152D]" data-testid="text-report-title">
                GRRAS Statistical Verification Scorecard: {campaign.name}
              </h1>
              <p className="text-xs text-muted-foreground">
                GRRAS and DECIDE-AI verification summary | Generated {new Date(report.generatedAt).toLocaleString()} |{" "}
                {stats.raterCount} raters, {stats.voteCount} active votes across {campaign.totalItems} items
              </p>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 print:hidden"
              onClick={() => window.print()}
              data-testid="button-print-report"
            >
              <Printer className="w-4 h-4" />
              Print Scorecard
            </Button>
          </div>

          {/* One-Click 6-Format Export Action Bar */}
          <div
            className="flex flex-wrap items-center gap-2 pt-3 border-t border-border print:hidden"
            data-testid="report-export-bar"
          >
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mr-1">
              Exports:
            </span>
            <Button
              type="button"
              size="sm"
              className="gap-1.5 bg-[#113682] hover:bg-[#0d2b69] text-white"
              onClick={() => handleExport("html")}
              disabled={exportingFormat !== null}
              data-testid="export-html"
            >
              {exportingFormat === "html" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileText className="w-3.5 h-3.5" />
              )}
              HTML Report
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 border-[#113682]/30 text-[#113682]"
              onClick={() => handleExport("md")}
              disabled={exportingFormat !== null}
              data-testid="export-md"
            >
              {exportingFormat === "md" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              Markdown
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5 border-[#113682]/30 text-[#113682]"
              onClick={() => handleExport("sssom")}
              disabled={exportingFormat !== null}
              data-testid="export-sssom"
            >
              {exportingFormat === "sssom" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              )}
              SSSOM TSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => handleExport("csv")}
              disabled={exportingFormat !== null}
              data-testid="export-csv"
            >
              {exportingFormat === "csv" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              CSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => handleExport("tsv")}
              disabled={exportingFormat !== null}
              data-testid="export-tsv"
            >
              {exportingFormat === "tsv" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              TSV
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => handleExport("json")}
              disabled={exportingFormat !== null}
              data-testid="export-json"
            >
              {exportingFormat === "json" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileCode2 className="w-3.5 h-3.5" />
              )}
              JSON
            </Button>
          </div>
        </header>

        {/* Above-the-Fold Headline Verification Metrics Grid */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" data-testid="report-headline-metrics">
          <ScorecardTile
            label="Krippendorff's Alpha"
            value={alpha.primary}
            subtext={alpha.interval ?? stats.krippendorffAlpha.note ?? "1,000-resample item-cluster bootstrap"}
            accent="navy"
            testId="metric-krippendorff-alpha"
          />
          <ScorecardTile
            label={`Gwet's ${stats.gwetAC.coefficient}`}
            value={gwet.primary}
            subtext={gwet.interval ?? stats.gwetAC.note ?? "Chance-corrected agreement resilient to prevalence skew"}
            accent="teal"
            testId="metric-gwet-ac"
          />
          <ScorecardTile
            label="Dawid-Skene Certainty"
            value={formatPercent(summary.meanPosteriorConfidence)}
            subtext={
              summary.posteriorItemCount > 0
                ? `Mean latent truth posterior across ${summary.posteriorItemCount} items (${stats.dawidSkene.converged ? "EM converged" : "EM pending"})`
                : stats.dawidSkene.note ?? "Awaiting multi-rater overlap"
            }
            accent="green"
            testId="metric-dawid-skene"
          />
          <ScorecardTile
            label="Cognitive Anchoring Rate"
            value={formatPercent(stats.anchoring.shiftRate)}
            subtext={
              stats.anchoring.revealCount > 0
                ? `${stats.anchoring.changedCount}/${stats.anchoring.revealCount} reveals revised; toward AI: ${formatPercent(stats.anchoring.towardAiRate)}`
                : "No Stage 1 to Stage 2 reveals recorded yet"
            }
            accent="navy"
            testId="metric-anchoring"
          />
          <ScorecardTile
            label="Hidden Sentinel Accuracy"
            value={formatPercent(summary.sentinelAccuracy)}
            subtext={
              summary.sentinelTotal > 0
                ? `${summary.sentinelCorrect}/${summary.sentinelTotal} gold-standard sentinel checks correct across ${stats.sentinelSummary.length} rater(s)`
                : "No hidden sentinel checks recorded yet"
            }
            accent="green"
            testId="metric-sentinel-accuracy"
          />
          <Card className="border-border bg-white border-t-2 border-t-[#113682]" data-testid="metric-completion">
            <CardHeader className="pb-1.5 pt-4 px-4">
              <CardDescription className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Reviewed Items &amp; Tiers
              </CardDescription>
              <CardTitle className="text-2xl font-mono font-semibold tabular-nums text-[#0B152D]">
                {campaign.reviewedItems} / {campaign.totalItems}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 pt-1 space-y-2">
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-muted">
                {tierTotal > 0 &&
                  EVIDENCE_TIER_ORDER.map((t) => {
                    const count = campaign.evidenceTiers?.[t] ?? 0;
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
              <p className="text-xs text-muted-foreground">
                {campaign.disputedItems} disputed, {campaign.deprecatedItems} deprecated
              </p>
            </CardContent>
          </Card>
        </section>

        {/* Prominent Adjudication Callout */}
        <Card
          className={`border-border bg-white ${
            campaign.disputedItems > 0 ? "border-l-4 border-l-[#E21C52]" : "border-l-4 border-l-[#113682]"
          } print:hidden`}
          data-testid="callout-adjudicate"
        >
          <CardContent className="py-4 px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-md bg-[#F4F6FA] shrink-0">
                <Scale className="w-5 h-5 text-[#113682]" />
              </div>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-[#0B152D]">
                  Adjudication &amp; Transitive Chain Workbench
                  {campaign.disputedItems > 0 && (
                    <Badge className="ml-2 bg-[#E21C52] text-white font-mono text-xs">
                      {campaign.disputedItems} disputed
                    </Badge>
                  )}
                </p>
                <p className="text-xs text-muted-foreground">
                  Resolve disputed items, inspect A-B / B-C / A-C non-transitive triangles, or deprecate stale pairs without mutating raw reviewer votes.
                </p>
              </div>
            </div>
            <Button asChild size="sm" className="gap-1.5 bg-[#113682] hover:bg-[#0d2b69] text-white shrink-0" data-testid="link-adjudicate">
              <Link href={`/campaigns/${campaignId}/adjudicate`}>
                Open Adjudication Workbench
                <ArrowRight className="w-4 h-4" />
              </Link>
            </Button>
          </CardContent>
        </Card>

        {/* Detailed Statistical Verification Tables */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Specific Agreement & AI Calibration */}
          <Card className="border-border bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-[#0B152D]">
                Specific Agreement &amp; AI Calibration
              </CardTitle>
              <CardDescription className="text-xs">
                Conditional positive/negative agreement plus AI confidence bucket calibration against expert consensus.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-md border border-border bg-[#FAFBFD] p-3">
                  <p className="text-xs text-muted-foreground">Positive Specific Agreement</p>
                  <p className="text-xl font-mono font-semibold tabular-nums text-[#005B33]" data-testid="metric-specific-pos">
                    {formatPercent(stats.specificAgreement.positive)}
                  </p>
                </div>
                <div className="rounded-md border border-border bg-[#FAFBFD] p-3">
                  <p className="text-xs text-muted-foreground">Negative Specific Agreement</p>
                  <p className="text-xl font-mono font-semibold tabular-nums text-[#113682]" data-testid="metric-specific-neg">
                    {formatPercent(stats.specificAgreement.negative)}
                  </p>
                </div>
              </div>

              {stats.aiVsExpert.length > 0 && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>AI Confidence Bucket</TableHead>
                      <TableHead className="text-right">Items</TableHead>
                      <TableHead className="text-right">Agreed</TableHead>
                      <TableHead className="text-right">Rate</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.aiVsExpert.map((b) => (
                      <TableRow key={b.bucket}>
                        <TableCell className="font-mono text-xs">{b.bucket}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-xs">{b.totalItems}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-xs">{b.agreedCount}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums text-xs">
                          {formatPercent(b.agreementRate)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}

              {stats.reasonBreakdown.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Override / Rejection Reason Breakdown
                  </p>
                  <div className="space-y-1.5">
                    {stats.reasonBreakdown.map((rc) => (
                      <div key={rc.code} className="flex items-center justify-between text-xs">
                        <span className="text-[#0B152D]">{rc.label}</span>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {rc.count} ({Number.isFinite(rc.pct) ? `${rc.pct.toFixed(1)}%` : "N/A"})
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Rater Reliability & Sentinel Diagnostics */}
          <Card className="border-border bg-white">
            <CardHeader className="pb-3">
              <CardTitle className="text-base font-semibold text-[#0B152D]">
                Rater Reliability &amp; Sentinel Diagnostics
              </CardTitle>
              <CardDescription className="text-xs">
                Dawid-Skene estimated rater accuracy, sensitivity, specificity, and hidden gold-standard sentinel accuracy.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {stats.dawidSkene.raters.length === 0 && stats.sentinelSummary.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  No rater diagnostic records available yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Rater</TableHead>
                      <TableHead className="text-right">Votes</TableHead>
                      <TableHead className="text-right">DS Acc</TableHead>
                      <TableHead className="text-right">Sens / Spec</TableHead>
                      <TableHead className="text-right">Sentinels</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.dawidSkene.raters.map((r) => {
                      const sent = sentinelByUser.get(r.userId);
                      return (
                        <TableRow key={r.userId}>
                          <TableCell className="text-xs font-medium text-[#0B152D]">
                            {r.displayName || r.email || r.userId}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-xs">
                            {r.voteCount}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-xs">
                            {formatPercent(r.accuracy)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-xs">
                            {formatPercent(r.sensitivity, 0)} / {formatPercent(r.specificity, 0)}
                          </TableCell>
                          <TableCell className="text-right font-mono tabular-nums text-xs">
                            {sent && sent.totalSentinels > 0
                              ? `${sent.correctSentinels}/${sent.totalSentinels} (${formatPercent(sent.accuracy, 0)})`
                              : "-"}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                    {(() => {
                      const dsRaterIds = new Set(stats.dawidSkene.raters.map((r) => r.userId));
                      return stats.sentinelSummary
                        .filter((s) => !dsRaterIds.has(s.userId))
                        .map((s) => (
                          <TableRow key={s.userId}>
                            <TableCell className="text-xs font-medium text-[#0B152D]">
                              {s.displayName || s.email || s.userId}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-xs">-</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-xs">-</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-xs">-</TableCell>
                            <TableCell className="text-right font-mono tabular-nums text-xs">
                              {s.totalSentinels > 0
                                ? `${s.correctSentinels}/${s.totalSentinels} (${formatPercent(s.accuracy, 0)})`
                                : "-"}
                            </TableCell>
                          </TableRow>
                        ));
                    })()}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Rotondi-Donner Sample-Size Planning */}
        {(() => {
          const persistedPlan = campaignRecord?.config
            ? resolveCampaignConfig(campaignRecord.config).studyPlan
            : undefined;
          return (
            <SampleSizePlanner
              initialValues={{
                targetRaters:
                  persistedPlan?.targetRaters ??
                  studyPlanCheck?.targetRaters ??
                  Math.max(2, stats.raterCount || 3),
                expectedAgreement: persistedPlan?.expectedAgreement,
                expectedPrevalence: persistedPlan?.expectedPrevalence,
                desiredCiWidth: persistedPlan?.desiredCiWidth,
              }}
              observedItems={studyPlanCheck?.observedItems ?? campaign.reviewedItems}
              observedRaters={studyPlanCheck?.observedRaters ?? stats.raterCount}
            />
          );
        })()}

        {/* GRRAS & DECIDE-AI Verification Checklist */}
        <Card className="border-border bg-white">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#113682]" />
              <CardTitle className="text-base font-semibold text-[#0B152D]">
                GRRAS &amp; DECIDE-AI Compliance Checklist
              </CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-28">Framework</TableHead>
                  <TableHead className="w-56">Criterion</TableHead>
                  <TableHead className="w-28">Status</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {checklist.map((entry) => (
                  <TableRow key={`${entry.section}-${entry.item}`}>
                    <TableCell className="font-mono text-xs font-semibold text-[#113682]">
                      {entry.section}
                    </TableCell>
                    <TableCell className="text-sm font-medium text-[#0B152D]">
                      {entry.item}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`text-xs ${
                          entry.status === "met"
                            ? "bg-[#005B33]/10 text-[#005B33] border-[#005B33]/30"
                            : entry.status === "partial"
                              ? "bg-[#3AC2CB]/15 text-[#0B152D] border-[#3AC2CB]/40"
                              : "bg-[#F4F6FA] text-muted-foreground border-border"
                        }`}
                      >
                        {entry.status === "met" && <CheckCircle2 className="w-3 h-3 mr-1" />}
                        {entry.status.replace("_", " ")}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {entry.detail}
                    </TableCell>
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
