import { useState } from "react";
import { useParams, Link } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  XCircle,
  Archive,
  GitCompare,
  ShieldCheck,
  BarChart3,
  FileSpreadsheet,
  Code2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { SampleSizeCalculator } from "@/components/competition/SampleSizeCalculator";
import {
  computeDawidSkeneSummaryMetrics,
  computeSentinelOverall,
  formatMetricWithCI,
  humanizeIdentifier,
} from "@/lib/competitionHelpers";
import { EVIDENCE_TIER_META, EVIDENCE_TIER_ORDER } from "@/lib/evidenceTiers";
import type { AdjudicationStatus } from "@shared/schema";
import type {
  AdjudicationItem,
  AdjudicationQueueResponse,
  VerificationReportBundle,
} from "@shared/statsTypes";

const EXPORT_FORMATS = [
  {
    id: "csv",
    label: "CSV",
    title: "Consensus Table (CSV)",
    description: "Comma-separated summary of all non-warmup items, consensus tiers, vote counts, and reason codes.",
    icon: FileSpreadsheet,
  },
  {
    id: "tsv",
    label: "TSV",
    title: "Consensus Table (TSV)",
    description: "Tab-separated export suitable for R, pandas, and bioinformatics pipelines.",
    icon: FileSpreadsheet,
  },
  {
    id: "json",
    label: "JSON",
    title: "Structured Bundle (JSON)",
    description: "Full machine-readable items, active votes, provenance, and adjudication metadata.",
    icon: Code2,
  },
  {
    id: "sssom",
    label: "SSSOM",
    title: "SSSOM Mapping TSV",
    description:
      "Standard SSSOM TSV with SEMAPV justifications. Unmapped items emit semapv:Unmapped / sssom:NoMatch cleanly.",
    icon: ShieldCheck,
  },
  {
    id: "html",
    label: "HTML",
    title: "Stakeholder Report (HTML)",
    description: "Self-contained printable verification report with statistical metrics and GRRAS/DECIDE-AI table.",
    icon: FileText,
  },
  {
    id: "md",
    label: "MD",
    title: "Markdown Summary (MD)",
    description: "Clean Markdown report ready for GitHub PRs, wikis, or scientific appendices.",
    icon: FileText,
  },
] as const;

function formatPct(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return "N/A";
  return `${(val * 100).toFixed(1)}%`;
}

export default function ReportPage() {
  const { id: campaignId } = useParams<{ id: string }>();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selectedAdjItem, setSelectedAdjItem] = useState<AdjudicationItem | null>(null);
  const [adjDecision, setAdjDecision] = useState<AdjudicationStatus>("adjudicated_confirmed");
  const [adjReason, setAdjReason] = useState("");
  const [adjReplacedBy, setAdjReplacedBy] = useState("");

  const {
    data: report,
    isLoading,
    error,
  } = useQuery<VerificationReportBundle>({
    queryKey: [`/api/campaigns/${campaignId}/report`],
    enabled: !!campaignId,
  });

  const { data: adjudicationQueue, isLoading: adjLoading } = useQuery<AdjudicationQueueResponse>({
    queryKey: [`/api/campaigns/${campaignId}/adjudications`],
    enabled: !!campaignId && !!report,
  });

  const adjudicateMutation = useMutation({
    mutationFn: async () => {
      if (!selectedAdjItem || !campaignId) return;
      if (adjDecision === "deprecated") {
        return apiRequest(
          "POST",
          `/api/campaigns/${campaignId}/deprecate/${selectedAdjItem.pairId}`,
          {
            reason: adjReason.trim(),
            replacedByPairId: adjReplacedBy.trim() || undefined,
          },
        );
      }
      return apiRequest(
        "POST",
        `/api/campaigns/${campaignId}/adjudicate/${selectedAdjItem.pairId}`,
        {
          decision: adjDecision,
          reason: adjReason.trim(),
        },
      );
    },
    onSuccess: () => {
      toast({
        title: adjDecision === "deprecated" ? "Pair deprecated" : "Adjudication recorded",
      });
      setSelectedAdjItem(null);
      setAdjReason("");
      setAdjReplacedBy("");
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/adjudications`] });
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}/report`] });
      qc.invalidateQueries({ queryKey: ["/api/campaigns"] });
    },
    onError: (err: Error) => {
      toast({
        title: "Action failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 max-w-7xl mx-auto space-y-4">
        <Skeleton className="h-10 w-80" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <Skeleton className="h-80" />
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="p-6 max-w-3xl mx-auto">
        <Card className="border-card-border">
          <CardContent className="py-12 text-center space-y-3">
            <AlertTriangle className="w-10 h-10 text-destructive mx-auto" />
            <h2 className="text-lg font-semibold">Verification Report Unavailable</h2>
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
  const alphaDisplay = formatMetricWithCI(
    stats.krippendorffAlpha.value,
    stats.krippendorffAlpha.ci95,
  );
  const gwetDisplay = formatMetricWithCI(stats.gwetAC.value, stats.gwetAC.ci95);
  const sentinelOverall = computeSentinelOverall(stats.sentinelSummary);
  const dsMetrics = computeDawidSkeneSummaryMetrics(stats.dawidSkene);

  const totalTiers = EVIDENCE_TIER_ORDER.reduce(
    (sum, tier) => sum + (campaign.evidenceTiers?.[tier] ?? 0),
    0,
  );

  const openAdjDialog = (item: AdjudicationItem, decision: AdjudicationStatus) => {
    setSelectedAdjItem(item);
    setAdjDecision(decision);
    setAdjReason("");
    setAdjReplacedBy("");
  };

  return (
    <div className="min-h-screen bg-[#FAFBFD]">
      <div className="max-w-7xl mx-auto p-5 space-y-5">
        {/* Campaign Verification Header + Persistent 6-Format Export Action Bar */}
        <div className="bg-white border border-border rounded-lg p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <Button asChild variant="ghost" size="sm" className="h-7 px-2 gap-1 -ml-2">
                  <Link href={`/campaigns/${campaignId}/results`}>
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Results
                  </Link>
                </Button>
                <Badge variant="outline" className="text-[11px] border-[#113682]/30 text-[#113682]">
                  {humanizeIdentifier(campaign.scoringMode)}
                </Badge>
                <Badge variant="secondary" className="text-[11px]">
                  {humanizeIdentifier(campaign.consensusMethod)}
                </Badge>
                <Badge variant="outline" className="text-[11px]">
                  {humanizeIdentifier(campaign.aiVisibility)}
                </Badge>
                <Badge variant="outline" className="text-[11px] capitalize">
                  {campaign.status}
                </Badge>
              </div>
              <h1 className="text-xl font-semibold text-[#0B152D]" data-testid="heading-report-title">
                Verification Report: {campaign.name}
              </h1>
              <p className="text-xs text-muted-foreground">
                GRRAS and DECIDE-AI statistical verification generated{" "}
                {new Date(report.generatedAt).toLocaleString()}
              </p>
            </div>

            {/* Persistent 6-format export action bar */}
            <div
              className="flex flex-wrap items-center gap-1.5"
              data-testid="bar-report-exports"
              aria-label="Export campaign report"
            >
              {EXPORT_FORMATS.map((fmt) => (
                <Button
                  key={fmt.id}
                  asChild
                  variant={fmt.id === "sssom" || fmt.id === "html" ? "default" : "outline"}
                  size="sm"
                  className="h-8 px-2.5 text-xs gap-1"
                  data-testid={`button-export-${fmt.id}`}
                >
                  <a href={`/api/campaigns/${campaignId}/export?format=${fmt.id}`} download>
                    <Download className="w-3.5 h-3.5" />
                    {fmt.label}
                  </a>
                </Button>
              ))}
            </div>
          </div>
        </div>

        {/* Four-Card Executive KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <Card className="border-card-border bg-white" data-testid="kpi-krippendorff-alpha">
            <CardHeader className="p-4 pb-1.5">
              <CardDescription className="text-xs font-medium">
                Krippendorff&apos;s Alpha
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums text-[#113682]">
                {alphaDisplay.point}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3.5 pt-0 text-xs text-muted-foreground space-y-0.5">
              <p className="font-mono text-[11px] text-foreground">
                {alphaDisplay.ci ?? "CI unavailable (insufficient overlap)"}
              </p>
              <p className="truncate">
                {stats.krippendorffAlpha.note ?? "1,000-resample item-cluster bootstrap"}
              </p>
            </CardContent>
          </Card>

          <Card className="border-card-border bg-white" data-testid="kpi-gwet-ac">
            <CardHeader className="p-4 pb-1.5">
              <CardDescription className="text-xs font-medium">
                Gwet&apos;s {stats.gwetAC.coefficient}
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums text-[#113682]">
                {gwetDisplay.point}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3.5 pt-0 text-xs text-muted-foreground space-y-0.5">
              <p className="font-mono text-[11px] text-foreground">
                {gwetDisplay.ci ?? "CI unavailable"}
              </p>
              <p>
                Specific agr: pos {stats.specificAgreement.positive?.toFixed(2) ?? "N/A"}, neg{" "}
                {stats.specificAgreement.negative?.toFixed(2) ?? "N/A"}
              </p>
            </CardContent>
          </Card>

          <Card className="border-card-border bg-white" data-testid="kpi-dawid-skene-anchoring">
            <CardHeader className="p-4 pb-1.5">
              <CardDescription className="text-xs font-medium">
                Dawid-Skene Certainty / Anchoring
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums text-[#0B152D]">
                {dsMetrics.meanCertaintyPct}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3.5 pt-0 text-xs text-muted-foreground space-y-0.5">
              <p>
                Anchoring shift:{" "}
                <span className="font-mono text-foreground">
                  {stats.anchoring.changedCount}/{stats.anchoring.revealCount}
                </span>{" "}
                ({formatPct(stats.anchoring.shiftRate)})
              </p>
              <p>
                Toward AI: <span className="font-mono">{formatPct(stats.anchoring.towardAiRate)}</span>
              </p>
            </CardContent>
          </Card>

          <Card className="border-card-border bg-white" data-testid="kpi-sentinel-accuracy">
            <CardHeader className="p-4 pb-1.5">
              <CardDescription className="text-xs font-medium">
                Sentinel Accuracy &amp; Coverage
              </CardDescription>
              <CardTitle className="text-2xl font-mono tabular-nums text-[#005B33]">
                {sentinelOverall.accuracyPct}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3.5 pt-0 text-xs text-muted-foreground space-y-0.5">
              <p>
                Sentinels:{" "}
                <span className="font-mono text-foreground">
                  {sentinelOverall.correct}/{sentinelOverall.total}
                </span>{" "}
                correct
              </p>
              <p>
                Reviewed: <span className="font-mono">{campaign.reviewedItems}/{campaign.totalItems}</span>{" "}
                ({stats.raterCount} raters, {stats.voteCount} votes)
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Four-Tab Analytical Suite */}
        <Tabs defaultValue="overview" className="w-full space-y-4">
          <TabsList className="bg-white border border-border p-1 h-auto flex flex-wrap justify-start gap-1">
            <TabsTrigger value="overview" className="text-xs px-3 py-1.5" data-testid="tab-report-overview">
              Overview
            </TabsTrigger>
            <TabsTrigger value="reliability" className="text-xs px-3 py-1.5" data-testid="tab-report-reliability">
              Reliability &amp; Dawid-Skene
            </TabsTrigger>
            <TabsTrigger value="adjudication" className="text-xs px-3 py-1.5 gap-1.5" data-testid="tab-report-adjudication">
              Disputed Adjudication
              {(campaign.disputedItems > 0 || (adjudicationQueue?.transitiveChains.length ?? 0) > 0) && (
                <Badge variant="secondary" className="text-[10px] px-1.5 py-0">
                  {campaign.disputedItems + (adjudicationQueue?.transitiveChains.length ?? 0)}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="exports" className="text-xs px-3 py-1.5" data-testid="tab-report-exports">
              Exports
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: OVERVIEW */}
          <TabsContent value="overview" className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              <div className="lg:col-span-8 space-y-4">
                {/* Consensus Evidence-Tier Summary */}
                <Card className="border-card-border bg-white">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Consensus Evidence-Tier Distribution</CardTitle>
                    <CardDescription>
                      {campaign.reviewedItems} of {campaign.totalItems} items reviewed,{" "}
                      {campaign.disputedItems} disputed, {campaign.deprecatedItems} deprecated
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
                      {totalTiers > 0 &&
                        EVIDENCE_TIER_ORDER.map((tier) => {
                          const count = campaign.evidenceTiers?.[tier] ?? 0;
                          if (count === 0) return null;
                          return (
                            <div
                              key={tier}
                              style={{
                                width: `${(count / totalTiers) * 100}%`,
                                backgroundColor: EVIDENCE_TIER_META[tier].barColor,
                              }}
                              title={`${EVIDENCE_TIER_META[tier].label}: ${count}`}
                            />
                          );
                        })}
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {EVIDENCE_TIER_ORDER.map((tier) => {
                        const meta = EVIDENCE_TIER_META[tier];
                        const count = campaign.evidenceTiers?.[tier] ?? 0;
                        const Icon = meta.icon;
                        return (
                          <div
                            key={tier}
                            className="flex items-center justify-between rounded border border-border px-2.5 py-1.5 bg-[#FAFBFD]"
                          >
                            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                              <Icon className="w-3.5 h-3.5" style={{ color: meta.barColor }} />
                              {meta.label}
                            </span>
                            <span className="font-mono font-semibold tabular-nums">{count}</span>
                          </div>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>

                {/* GRRAS & DECIDE-AI Readiness Checklist */}
                <Card className="border-card-border bg-white">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">
                      GRRAS &amp; DECIDE-AI Verification Readiness
                    </CardTitle>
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
                            <TableCell className="text-xs font-medium">{entry.item}</TableCell>
                            <TableCell>
                              <Badge
                                variant={entry.status === "met" ? "default" : "outline"}
                                className="text-[11px]"
                              >
                                {entry.status}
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

              {/* Right Column: Study Plan Check + Live Rotondi-Donner Calculator */}
              <div className="lg:col-span-4 space-y-4">
                {studyPlanCheck && (
                  <Card className="border-card-border bg-white">
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm flex items-center gap-2">
                        <CheckCircle2
                          className={`w-4 h-4 ${
                            studyPlanCheck.targetMet ? "text-[#005B33]" : "text-amber-600"
                          }`}
                        />
                        Study Plan Target: {studyPlanCheck.targetMet ? "Met" : "In Progress"}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="text-xs space-y-1.5">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Observed raters</span>
                        <span className="font-mono">
                          {studyPlanCheck.observedRaters} / {studyPlanCheck.targetRaters ?? "unset"}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Observed items</span>
                        <span className="font-mono">
                          {studyPlanCheck.observedItems} / {studyPlanCheck.targetItems ?? "unset"}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                )}

                <SampleSizeCalculator
                  initialValues={
                    studyPlanCheck
                      ? { targetRaters: studyPlanCheck.targetRaters ?? Math.max(2, stats.raterCount) }
                      : { targetRaters: Math.max(2, stats.raterCount) }
                  }
                />
              </div>
            </div>
          </TabsContent>

          {/* TAB 2: RELIABILITY & DAWID-SKENE */}
          <TabsContent value="reliability" className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Statistical Verification Summary */}
              <Card className="border-card-border bg-white">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-[#113682]" />
                    Inter-Rater Reliability &amp; Anchoring
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Metric</TableHead>
                        <TableHead className="text-right">Estimate</TableHead>
                        <TableHead>Notes</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody className="text-xs">
                      <TableRow>
                        <TableCell className="font-medium">Krippendorff&apos;s alpha</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {alphaDisplay.point}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {alphaDisplay.ci ?? stats.krippendorffAlpha.note ?? "N/A"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-medium">Gwet&apos;s {stats.gwetAC.coefficient}</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {gwetDisplay.point}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {gwetDisplay.ci ?? stats.gwetAC.note ?? "N/A"}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-medium">Specific Agreement (Pos / Neg)</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {stats.specificAgreement.positive?.toFixed(3) ?? "N/A"} /{" "}
                          {stats.specificAgreement.negative?.toFixed(3) ?? "N/A"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          Dice-style conditional agreement
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-medium">Dawid-Skene EM</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {stats.dawidSkene.converged ? "Converged" : "Not converged"} (
                          {stats.dawidSkene.iterations} iter)
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {dsMetrics.highCertaintyCount}/{dsMetrics.totalItems} items &gt;= 85%
                          posterior
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell className="font-medium">Cognitive-Forcing Anchoring</TableCell>
                        <TableCell className="text-right font-mono tabular-nums">
                          {stats.anchoring.changedCount}/{stats.anchoring.revealCount} (
                          {formatPct(stats.anchoring.shiftRate)})
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          Shifted toward AI: {formatPct(stats.anchoring.towardAiRate)}
                        </TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>

              {/* Dawid-Skene Rater Diagnostics */}
              <Card className="border-card-border bg-white">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Dawid-Skene Rater Diagnostics</CardTitle>
                  <CardDescription>
                    Estimated latent-truth accuracy, sensitivity, and specificity per reviewer
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {stats.dawidSkene.raters.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {stats.dawidSkene.note || "Not enough overlapping votes for Dawid-Skene estimation."}
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Reviewer</TableHead>
                          <TableHead className="text-right">Votes</TableHead>
                          <TableHead className="text-right">Accuracy</TableHead>
                          <TableHead className="text-right">Sens.</TableHead>
                          <TableHead className="text-right">Spec.</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="text-xs">
                        {stats.dawidSkene.raters.map((r) => (
                          <TableRow key={r.userId}>
                            <TableCell className="font-medium">
                              {r.displayName || r.email || r.userId}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {r.voteCount}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {formatPct(r.accuracy)}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {formatPct(r.sensitivity)}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {formatPct(r.specificity)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              {/* Sentinel Accuracy by Rater */}
              <Card className="border-card-border bg-white">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Hidden Sentinel Performance</CardTitle>
                  <CardDescription>
                    Per-reviewer accuracy against hidden gold-standard sentinels
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {stats.sentinelSummary.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No hidden sentinel votes recorded yet.
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Reviewer</TableHead>
                          <TableHead className="text-right">Correct / Total</TableHead>
                          <TableHead className="text-right">Accuracy</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="text-xs">
                        {stats.sentinelSummary.map((s) => (
                          <TableRow key={s.userId}>
                            <TableCell className="font-medium">
                              {s.displayName || s.email || s.userId}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {s.correctSentinels} / {s.totalSentinels}
                            </TableCell>
                            <TableCell className="text-right font-mono tabular-nums">
                              {formatPct(s.accuracy)}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              {/* Override Reason Breakdown & AI Calibration */}
              <Card className="border-card-border bg-white">
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Override Reason Codes &amp; AI Calibration</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <h4 className="text-xs font-semibold text-muted-foreground uppercase mb-2">
                      Reason Code Frequency
                    </h4>
                    {stats.reasonBreakdown.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No reason codes recorded yet.</p>
                    ) : (
                      <div className="space-y-1.5">
                        {stats.reasonBreakdown.map((rc) => (
                          <div key={rc.code} className="flex items-center justify-between text-xs">
                            <span className="truncate">{rc.label}</span>
                            <span className="font-mono tabular-nums text-muted-foreground">
                              {rc.count} ({rc.pct.toFixed(0)}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {stats.aiVsExpert.length > 0 && (
                    <div className="pt-2 border-t border-border">
                      <h4 className="text-xs font-semibold text-muted-foreground uppercase mb-2">
                        AI Confidence vs Expert Consensus
                      </h4>
                      <div className="space-y-1.5">
                        {stats.aiVsExpert.map((b) => (
                          <div key={b.bucket} className="flex items-center justify-between text-xs">
                            <span className="font-mono">{b.bucket}</span>
                            <span className="font-mono tabular-nums">
                              {b.agreedCount}/{b.totalItems} ({formatPct(b.agreementRate)})
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* TAB 3: DISPUTED ADJUDICATION */}
          <TabsContent value="adjudication" className="space-y-4">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-base font-semibold text-[#0B152D]">
                  Inline Disputed Triage &amp; Non-Transitive Chains
                </h2>
                <p className="text-xs text-muted-foreground">
                  Resolve disputed items or deprecate pairs directly here, or open the full adjudication workbench.
                </p>
              </div>
              <Button asChild size="sm" className="gap-1.5" data-testid="link-report-adjudicate">
                <Link href={`/campaigns/${campaignId}/adjudicate`}>
                  <Scale className="w-4 h-4" />
                  Open Dedicated Adjudication Workbench
                </Link>
              </Button>
            </div>

            {adjLoading ? (
              <Skeleton className="h-48" />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <Card className="lg:col-span-7 border-card-border bg-white">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm">
                      Disputed Queue ({adjudicationQueue?.disputedItems.length ?? 0})
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {!adjudicationQueue || adjudicationQueue.disputedItems.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No unresolved disputed items in this campaign.
                      </p>
                    ) : (
                      adjudicationQueue.disputedItems.map((item) => (
                        <div
                          key={item.pairId}
                          className="rounded-md border border-border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="text-xs font-medium text-foreground">
                              {item.sourceText}
                              {item.targetText ? ` -> ${item.targetText}` : " (Unmapped)"}
                            </p>
                            <p className="text-[11px] text-muted-foreground font-mono">
                              Votes ({item.voteSummary.totalVotes}):{" "}
                              {Object.entries(item.voteSummary.voteCounts)
                                .map(([k, v]) => `${k}=${v}`)
                                .join(", ")}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => openAdjDialog(item, "adjudicated_confirmed")}
                            >
                              <CheckCircle2 className="w-3 h-3 text-[#005B33]" />
                              Confirm
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => openAdjDialog(item, "adjudicated_rejected")}
                            >
                              <XCircle className="w-3 h-3 text-[#E21C52]" />
                              Reject
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-xs gap-1"
                              onClick={() => openAdjDialog(item, "deprecated")}
                            >
                              <Archive className="w-3 h-3" />
                              Deprecate
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-5 border-card-border bg-white">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-1.5">
                      <GitCompare className="w-4 h-4 text-[#113682]" />
                      Non-Transitive Chains ({adjudicationQueue?.transitiveChains.length ?? 0})
                    </CardTitle>
                    <CardDescription className="text-xs">
                      Confirmed A-B and B-C pairs where A-C is unconfirmed or rejected
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {!adjudicationQueue || adjudicationQueue.transitiveChains.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        No non-transitive triangles detected.
                      </p>
                    ) : (
                      adjudicationQueue.transitiveChains.map((flag) => (
                        <div
                          key={`${flag.a}-${flag.b}-${flag.c}`}
                          className="rounded border border-amber-500/30 bg-amber-50/40 p-2.5 text-xs space-y-1"
                        >
                          <p className="font-medium text-foreground">
                            {flag.aText || flag.a} &lt;-&gt; {flag.bText || flag.b} &lt;-&gt;{" "}
                            {flag.cText || flag.c}
                          </p>
                          <Badge variant="outline" className="text-[10px] bg-white">
                            A-C status: {flag.edgeACStatus}
                          </Badge>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>
              </div>
            )}
          </TabsContent>

          {/* TAB 4: EXPORTS */}
          <TabsContent value="exports" className="space-y-4">
            <Card className="border-card-border bg-white">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  6-Format Verification &amp; Mapping Exports
                </CardTitle>
                <CardDescription>
                  All exports exclude calibration warmups, preserve immutable audit trails, and
                  emit SSSOM-compliant semapv:Unmapped / sssom:NoMatch rows for unmapped items.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {EXPORT_FORMATS.map((fmt) => {
                    const Icon = fmt.icon;
                    return (
                      <div
                        key={fmt.id}
                        className="rounded-lg border border-border bg-[#FAFBFD] p-4 flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#0B152D]">
                              <Icon className="w-4 h-4 text-[#113682]" />
                              {fmt.title}
                            </span>
                            <Badge variant="outline" className="text-[10px] font-mono bg-white">
                              .{fmt.id}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground leading-relaxed">
                            {fmt.description}
                          </p>
                        </div>
                        <Button asChild size="sm" variant="outline" className="w-full gap-1.5 bg-white">
                          <a href={`/api/campaigns/${campaignId}/export?format=${fmt.id}`} download>
                            <Download className="w-3.5 h-3.5" />
                            Download {fmt.label}
                          </a>
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </div>

      {/* Inline Adjudication / Deprecation Dialog */}
      <Dialog open={!!selectedAdjItem} onOpenChange={(o) => !o && setSelectedAdjItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {adjDecision === "deprecated" ? "Deprecate Pair" : "Record Adjudication Decision"}
            </DialogTitle>
            <DialogDescription>
              Decision: <strong>{humanizeIdentifier(adjDecision)}</strong>. Raw reviewer votes
              remain unchanged in the audit log.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="report-adj-reason">Justification</Label>
              <Textarea
                id="report-adj-reason"
                placeholder="Explain why this consensus override or deprecation applies..."
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                rows={3}
              />
            </div>
            {adjDecision === "deprecated" && (
              <div className="space-y-1.5">
                <Label htmlFor="report-adj-replacement">Replacement Pair ID (optional)</Label>
                <Input
                  id="report-adj-replacement"
                  value={adjReplacedBy}
                  onChange={(e) => setAdjReplacedBy(e.target.value)}
                  placeholder="Optional UUID of replacement pair in this campaign"
                  className="font-mono text-xs"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedAdjItem(null)}>
              Cancel
            </Button>
            <Button
              disabled={adjReason.trim() === "" || adjudicateMutation.isPending}
              onClick={() => adjudicateMutation.mutate()}
            >
              Confirm Decision
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
