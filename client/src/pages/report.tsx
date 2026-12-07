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
import { ArrowLeft, Download, AlertTriangle, CheckCircle2, FileText } from "lucide-react";
import type { VerificationReportBundle } from "@shared/statsTypes";

function formatMetric(value: number | null, ci95: [number, number] | null): string {
  if (value === null) return "N/A";
  const base = value.toFixed(3);
  if (!ci95) return base;
  return `${base} (${ci95[0].toFixed(3)} to ${ci95[1].toFixed(3)})`;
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

  if (isLoading) {
    return (
      <div className="p-6 max-w-6xl mx-auto space-y-4">
        <Skeleton className="h-8 w-72" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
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

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="gap-1.5 -ml-2">
              <Link href={`/campaigns/${campaignId}/results`}>
                <ArrowLeft className="w-4 h-4" />
                Results
              </Link>
            </Button>
            <Badge variant="outline">{campaign.scoringMode}</Badge>
            <Badge variant="secondary">{campaign.consensusMethod}</Badge>
          </div>
          <h1 className="text-2xl font-semibold text-foreground">
            Verification Report: {campaign.name}
          </h1>
          <p className="text-sm text-muted-foreground">
            GRRAS and DECIDE-AI statistical summary generated {new Date(report.generatedAt).toLocaleString()}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href={`/api/campaigns/${campaignId}/export?format=sssom`} download>
              <Download className="w-4 h-4" />
              SSSOM TSV
            </a>
          </Button>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href={`/api/campaigns/${campaignId}/export?format=html`} download>
              <FileText className="w-4 h-4" />
              HTML Report
            </a>
          </Button>
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href={`/api/campaigns/${campaignId}/export?format=md`} download>
              <Download className="w-4 h-4" />
              Markdown
            </a>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardDescription>Items Reviewed</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {campaign.reviewedItems} / {campaign.totalItems}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {campaign.disputedItems} disputed, {campaign.deprecatedItems} deprecated
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardDescription>Reviewers & Votes</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {stats.raterCount} / {stats.voteCount}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Specific agreement: pos {stats.specificAgreement.positive?.toFixed(2) ?? "N/A"}, neg {stats.specificAgreement.negative?.toFixed(2) ?? "N/A"}
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardDescription>Krippendorff Alpha (95% CI)</CardDescription>
            <CardTitle className="text-lg font-mono tabular-nums">
              {formatMetric(stats.krippendorffAlpha.value, stats.krippendorffAlpha.ci95)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {stats.krippendorffAlpha.note ?? "1,000-resample item-cluster bootstrap"}
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardDescription>Gwet {stats.gwetAC.coefficient} (95% CI)</CardDescription>
            <CardTitle className="text-lg font-mono tabular-nums">
              {formatMetric(stats.gwetAC.value, stats.gwetAC.ci95)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Anchoring shift: {stats.anchoring.changedCount}/{stats.anchoring.revealCount} reveals
          </CardContent>
        </Card>
      </div>

      {studyPlanCheck && (
        <Card className="border-card-border">
          <CardContent className="py-4 flex items-center gap-3 text-sm">
            <CheckCircle2
              className={`w-5 h-5 shrink-0 ${
                studyPlanCheck.targetMet ? "text-success" : "text-warning"
              }`}
            />
            <span>
              Study plan check: {studyPlanCheck.observedRaters} observed raters (target{" "}
              {studyPlanCheck.targetRaters ?? "unset"}) and {studyPlanCheck.observedItems} items (target{" "}
              {studyPlanCheck.targetItems ?? "unset"}). Status:{" "}
              <strong>{studyPlanCheck.targetMet ? "Met" : "Pending"}</strong>.
            </span>
          </CardContent>
        </Card>
      )}

      <Card className="border-card-border">
        <CardHeader>
          <CardTitle className="text-base">GRRAS & DECIDE-AI Verification Checklist</CardTitle>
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
                  <TableCell className="font-medium">{entry.section}</TableCell>
                  <TableCell>{entry.item}</TableCell>
                  <TableCell>
                    <Badge variant={entry.status === "met" ? "default" : "outline"}>
                      {entry.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{entry.detail}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
