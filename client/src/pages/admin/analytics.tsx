import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { Link } from "wouter";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
  BarChart3,
  Users,
  AlertTriangle,
  SkipForward,
  TrendingUp,
  Clock,
  CheckCircle,
  XCircle,
  AlertCircle,
  MessageSquare,
} from "lucide-react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  ScatterChart,
  Scatter,
  Cell,
  XAxis,
  YAxis,
  ZAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  ReferenceLine,
  ReferenceArea,
} from "recharts";
import type { CampaignWithStats } from "@shared/schema";
import type { CampaignConfig, EvidenceStatus } from "@shared/campaignConfig";
import {
  EVIDENCE_TIER_META,
  EVIDENCE_TIER_ORDER,
} from "@/lib/evidenceTiers";

type CampaignSummary = {
  id: string;
  name: string;
  status: string;
  totalPairs: number;
  reviewedPairs: number;
  completionPercent: number;
  totalVotes: number;
  uniqueReviewers: number;
  avgVotesPerPair: number;
  alpha: number | null;
  disagreementCount: number;
  daysSinceLastActivity: number | null;
};

type VoteDistribution = {
  binaryVotes: number;
  numericVotes: number;
  partitionVotes: number;
  exclusionVotes: number;
  matchVotes: number;
  noMatchVotes: number;
  unsureVotes: number;
  coherentVotes: number;
  overMergeVotes: number;
  numericScoreDistribution: { score: number; count: number }[];
  numericStats: { mean: number; median: number; stdDev: number } | null;
  votesByDay: {
    date: string;
    binary: number;
    numeric: number;
    partition: number;
    exclusion: number;
  }[];
};

type ReviewerStat = {
  userId: string;
  email: string;
  displayName: string | null;
  totalVotes: number;
  activityLast7Days: number[];
  agreementRate: number | null;
  positiveRate: number | null;
  avgTimeSeconds: number | null;
  skipCount: number;
  flags: string[];
};

type DisagreementData = {
  pairs: {
    pair: {
      id: string;
      sourceText: string | null;
      targetText: string | null;
      sourceId: string | null;
      targetId: string | null;
      llmConfidence: number | null;
    };
    voteCount: number;
    positiveVotes: number;
    negativeVotes: number;
    positiveRate: number;
    numericScores: number[];
    numericMean: number | null;
    numericStdDev: number | null;
    reviewerNotes: {
      note: string;
      scoreBinary: "match" | "no_match" | "unsure" | null;
      scoreNumeric: number | null;
    }[];
  }[];
  byConfidence: {
    bucket: string;
    totalPairs: number;
    disagreementCount: number;
    disagreementRate: number;
  }[];
};

type SkipAnalysis = {
  totalSkips: number;
  uniquePairsSkipped: number;
  skipRate: number;
  mostSkippedPairs: {
    pair: {
      id: string;
      sourceText: string | null;
      targetText: string | null;
    };
    skipCount: number;
    voteCount: number;
  }[];
  skipsByReviewer: {
    userId: string;
    email: string;
    skipCount: number;
    skipRate: number;
  }[];
};

type VotesOverTime = {
  date: string;
  count: number;
  cumulative: number;
}[];

const MODE_SERIES = [
  { key: "binary", field: "binaryVotes", name: "Binary", color: "hsl(var(--chart-1))" },
  { key: "numeric", field: "numericVotes", name: "Numeric", color: "hsl(var(--chart-2))" },
  { key: "partition", field: "partitionVotes", name: "Partition", color: "hsl(var(--chart-4))" },
  { key: "exclusion", field: "exclusionVotes", name: "Exclusion", color: "hsl(var(--chart-5))" },
] as const;

function CampaignCard({
  campaign,
  onViewDetails,
}: {
  campaign: CampaignSummary;
  onViewDetails?: () => void;
}) {
  const statusColor = campaign.status === "active" ? "default" : campaign.status === "completed" ? "secondary" : "outline";
  
  return (
    <Card className="border-card-border hover-elevate">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <CardTitle className="text-base font-medium truncate">{campaign.name}</CardTitle>
          <Badge variant={statusColor} data-testid={`badge-status-${campaign.id}`}>
            {campaign.status}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div>
          <div className="flex justify-between text-sm mb-1">
            <span className="text-muted-foreground">Progress</span>
            <span className="font-medium">{campaign.completionPercent}%</span>
          </div>
          <Progress value={campaign.completionPercent} className="h-2" />
          <div className="text-xs text-muted-foreground mt-1">
            {campaign.reviewedPairs} of {campaign.totalPairs} pairs reviewed
          </div>
        </div>
        
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div>
            <span className="text-muted-foreground">Votes:</span>{" "}
            <span className="font-medium">{campaign.totalVotes.toLocaleString()}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Reviewers:</span>{" "}
            <span className="font-medium">{campaign.uniqueReviewers}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Avg votes/pair:</span>{" "}
            <span className="font-medium">{campaign.avgVotesPerPair}</span>
          </div>
          <div>
            <span className="text-muted-foreground">Alpha:</span>{" "}
            <span className="font-medium">
              {campaign.alpha !== null ? campaign.alpha.toFixed(2) : "N/A"}
            </span>
          </div>
        </div>
        
        {campaign.disagreementCount > 0 && (
          <div className="flex items-center gap-1 text-sm text-warning">
            <AlertTriangle className="w-4 h-4" />
            {campaign.disagreementCount} high-disagreement pairs
          </div>
        )}
        
        {campaign.daysSinceLastActivity !== null && campaign.daysSinceLastActivity > 0 && (
          <div className="text-xs text-muted-foreground">
            Last activity: {campaign.daysSinceLastActivity} days ago
          </div>
        )}

        {onViewDetails && (
          <Button
            variant="outline"
            size="sm"
            className="w-full mt-1"
            onClick={onViewDetails}
            data-testid={`button-view-details-${campaign.id}`}
          >
            <TrendingUp className="w-4 h-4 mr-2" />
            View Details
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function VoteDistributionSection({
  data,
  config,
}: {
  data: VoteDistribution;
  config: CampaignConfig | null | undefined;
}) {
  const binaryLabels =
    config?.scoring.mode === "binary" ? config.scoring.binary.labels : null;

  const activeModeSeries = MODE_SERIES.filter((m) => (data[m.field] || 0) > 0);
  const visibleModeSeries =
    activeModeSeries.length > 0 ? activeModeSeries : MODE_SERIES.slice(0, 2);
  const modeData = visibleModeSeries.map((m) => ({
    name: m.name,
    value: data[m.field] || 0,
    color: m.color,
  }));

  const showCoherenceCard =
    (data.binaryVotes || 0) === 0 &&
    ((data.partitionVotes || 0) > 0 || (data.exclusionVotes || 0) > 0);
  const outcomeTitle = showCoherenceCard
    ? "Concept Coherence Distribution"
    : "Binary Vote Distribution";
  const outcomeData = showCoherenceCard
    ? [
        {
          name: "One concept",
          value: data.coherentVotes || 0,
          color: "hsl(var(--primary))",
          kind: "positive" as const,
        },
        {
          name: "Over-merge",
          value: data.overMergeVotes || 0,
          color: "hsl(var(--destructive))",
          kind: "negative" as const,
        },
      ]
    : [
        {
          name: binaryLabels?.positive ?? "Match",
          value: data.matchVotes || 0,
          color: "hsl(var(--primary))",
          kind: "positive" as const,
        },
        {
          name: binaryLabels?.negative ?? "No Match",
          value: data.noMatchVotes || 0,
          color: "hsl(var(--destructive))",
          kind: "negative" as const,
        },
        ...((data.unsureVotes || 0) > 0
          ? [
              {
                name: binaryLabels?.neutral ?? "Unsure",
                value: data.unsureVotes,
                color: "hsl(var(--muted-foreground))",
                kind: "neutral" as const,
              },
            ]
          : []),
      ];

  // Numeric scale labels come from the campaign config (config.scoring.numeric.labels,
  // keyed by score value). Fall back gracefully to the bare score when unlabeled.
  const numericLabels =
    config?.scoring.mode === "numeric" ? config.scoring.numeric.labels : undefined;
  const numericData = (data.numericScoreDistribution || []).map((d) => {
    const lbl = numericLabels?.[String(d.score)];
    return {
      ...d,
      label: lbl ? `${d.score} (${lbl})` : `${d.score}`,
    };
  });

  return (
    <div className="space-y-6">
      <div className="grid md:grid-cols-2 gap-6">
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Scoring Mode Usage</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={modeData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="value"
                  label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                >
                  {modeData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex flex-wrap justify-center gap-4 text-sm">
              {modeData.map((entry) => (
                <div key={entry.name} className="flex items-center gap-2">
                  <div className="w-3 h-3 rounded" style={{ backgroundColor: entry.color }} />
                  {entry.name}: {entry.value.toLocaleString()}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">{outcomeTitle}</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie
                  data={outcomeData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={2}
                  dataKey="value"
                  label={({ name, percent }) => `${name}: ${(percent * 100).toFixed(0)}%`}
                >
                  {outcomeData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex flex-wrap justify-center gap-4 text-sm">
              {outcomeData.map((entry) => (
                <div key={entry.name} className="flex items-center gap-2">
                  {entry.kind === "positive" ? (
                    <CheckCircle className="w-4 h-4 text-primary" />
                  ) : entry.kind === "negative" ? (
                    <XCircle className="w-4 h-4 text-destructive" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-muted-foreground" />
                  )}
                  {entry.name}: {entry.value.toLocaleString()}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {(data.numericVotes || 0) > 0 && (
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Numeric Score Distribution</CardTitle>
            {data.numericStats && (
              <div className="text-xs text-muted-foreground">
                Mean: {data.numericStats.mean} | Median: {data.numericStats.median} | Std Dev: {data.numericStats.stdDev}
              </div>
            )}
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={numericData}>
                <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {(data.votesByDay?.length || 0) > 1 && (
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Vote Activity by Day</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={data.votesByDay}>
                <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                {visibleModeSeries.map((mode) => (
                  <Bar
                    key={mode.key}
                    dataKey={mode.key}
                    name={mode.name}
                    fill={mode.color}
                    stackId="a"
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/**
 * Evidence-tier distribution across a campaign's pairs. ALWAYS renders all five
 * tiers (showing 0 for empty ones) so "no disputed pairs yet" is visually
 * distinguishable from "tiers not tracked". Each segment is labeled with both a
 * color (from EVIDENCE_TIER_META) and the tier name; tiers with 0 pairs are
 * muted but still present in the legend.
 */
function EvidenceTierSection({
  tiers,
}: {
  tiers: Record<EvidenceStatus, number> | undefined;
}) {
  const total = EVIDENCE_TIER_ORDER.reduce(
    (sum, t) => sum + (tiers?.[t] ?? 0),
    0,
  );

  // One row, one stacked Bar per tier — keeps all five tiers in the legend.
  const chartRow: Record<string, number | string> = { name: "Pairs" };
  EVIDENCE_TIER_ORDER.forEach((t) => {
    chartRow[t] = tiers?.[t] ?? 0;
  });

  return (
    <Card className="border-card-border">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium">
          Evidence Tier Distribution
        </CardTitle>
        <div className="text-xs text-muted-foreground">
          {tiers
            ? `${total} pair${total === 1 ? "" : "s"} across all evidence tiers`
            : "Evidence tiers not available for this campaign"}
        </div>
      </CardHeader>
      <CardContent>
        <ResponsiveContainer width="100%" height={120}>
          <BarChart data={[chartRow]} layout="vertical" stackOffset="expand">
            <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
            {/* stackOffset="expand" normalizes the stack to fractions summing to
                1, so the axis domain must be [0,1] — a [0,total] domain shrinks
                the full-width bar to total⁻¹ of the card. */}
            <XAxis type="number" hide domain={[0, 1]} />
            <YAxis type="category" dataKey="name" hide />
            <Tooltip
              formatter={(value: number, name: string) => [
                value,
                EVIDENCE_TIER_META[name as EvidenceStatus]?.label ?? name,
              ]}
            />
            {EVIDENCE_TIER_ORDER.map((t) => (
              <Bar
                key={t}
                dataKey={t}
                name={EVIDENCE_TIER_META[t].label}
                stackId="tiers"
                fill={EVIDENCE_TIER_META[t].barColor}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
        {/* Always-present legend: all five tiers, muted when 0. */}
        <div className="flex flex-wrap justify-center gap-4 text-sm mt-2">
          {EVIDENCE_TIER_ORDER.map((t) => {
            const count = tiers?.[t] ?? 0;
            const meta = EVIDENCE_TIER_META[t];
            const Icon = meta.icon;
            return (
              <div
                key={t}
                className={`flex items-center gap-1.5 ${
                  count === 0 ? "opacity-50" : ""
                }`}
                data-testid={`legend-tier-${t}`}
              >
                <span
                  className="w-3 h-3 rounded"
                  style={{ backgroundColor: meta.barColor }}
                />
                <Icon className="w-3.5 h-3.5" />
                <span>
                  {meta.label}: {count}
                </span>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

function ReviewerStatsSection({ data }: { data: ReviewerStat[] }) {
  const scatterData = data
    .filter(r => r.agreementRate !== null && r.positiveRate !== null)
    .map(r => ({
      name: r.displayName || r.email.split('@')[0],
      x: r.positiveRate!,
      y: r.agreementRate!,
      votes: r.totalVotes,
      hasFlag: (r.flags || []).length > 0,
    }));

  return (
    <div className="space-y-6">
      <Card className="border-card-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Reviewer Statistics</CardTitle>
          <div className="text-xs text-muted-foreground">
            Flags: Low agreement (&lt;75%) | Extreme bias (&gt;85% or &lt;35%) | High skip rate
          </div>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reviewer</TableHead>
                  <TableHead className="text-right">Votes</TableHead>
                  <TableHead className="text-center">Activity (7d)</TableHead>
                  <TableHead className="text-right">Agreement</TableHead>
                  <TableHead className="text-right">Pos Rate</TableHead>
                  <TableHead className="text-right">Skips</TableHead>
                  <TableHead>Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((reviewer) => (
                  <TableRow key={reviewer.userId}>
                    <TableCell>
                      <div className="max-w-40 truncate" title={reviewer.email}>
                        {reviewer.displayName || reviewer.email}
                      </div>
                    </TableCell>
                    <TableCell className="text-right font-medium">{reviewer.totalVotes}</TableCell>
                    <TableCell className="text-center">
                      <div className="flex justify-center gap-0.5">
                        {(reviewer.activityLast7Days || []).map((count, i) => (
                          <div
                            key={i}
                            className="w-2 bg-primary rounded-sm"
                            style={{
                              height: `${Math.min(Math.max(count * 2, 4), 24)}px`,
                              opacity: count > 0 ? 0.3 + (count / Math.max(...(reviewer.activityLast7Days || [1]))) * 0.7 : 0.1,
                            }}
                          />
                        ))}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      {reviewer.agreementRate !== null ? `${reviewer.agreementRate}%` : "—"}
                    </TableCell>
                    <TableCell className="text-right">{reviewer.positiveRate !== null ? `${reviewer.positiveRate}%` : "—"}</TableCell>
                    <TableCell className="text-right">{reviewer.skipCount}</TableCell>
                    <TableCell>
                      <div className="flex gap-1 flex-wrap">
                        {(reviewer.flags || []).map((flag) => (
                          <Badge key={flag} variant="outline" className="text-xs">
                            {flag === "low_agreement" && <AlertCircle className="w-3 h-3 mr-1" />}
                            {flag.replace(/_/g, " ")}
                          </Badge>
                        ))}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {scatterData.length >= 2 && (
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Agreement vs. Positive Rate</CardTitle>
            <div className="text-xs text-muted-foreground">
              Ideal zone: 60-80% positive rate + &gt;80% agreement (shaded)
            </div>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={300}>
              <ScatterChart margin={{ top: 20, right: 20, bottom: 20, left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                <XAxis 
                  type="number" 
                  dataKey="x" 
                  name="Positive Rate" 
                  domain={[0, 100]} 
                  tickFormatter={(v) => `${v}%`}
                  label={{ value: 'Positive Rate', position: 'bottom', offset: 0 }}
                />
                <YAxis 
                  type="number" 
                  dataKey="y" 
                  name="Agreement" 
                  domain={[50, 100]} 
                  tickFormatter={(v) => `${v}%`}
                  label={{ value: 'Agreement', angle: -90, position: 'left', offset: 10 }}
                />
                <ZAxis type="number" dataKey="votes" range={[50, 400]} name="Votes" />
                <ReferenceArea x1={60} x2={80} y1={80} y2={100} fill="hsl(var(--primary))" fillOpacity={0.1} />
                <ReferenceLine y={75} stroke="hsl(var(--destructive))" strokeDasharray="5 5" label={{ value: '75%', position: 'right' }} />
                <Tooltip 
                  content={({ payload }) => {
                    if (!payload || payload.length === 0) return null;
                    const data = payload[0].payload;
                    return (
                      <div className="bg-popover border rounded-md p-2 text-sm shadow-md">
                        <div className="font-medium">{data.name}</div>
                        <div>Agreement: {data.y}%</div>
                        <div>Positive Rate: {data.x}%</div>
                        <div>Votes: {data.votes}</div>
                      </div>
                    );
                  }}
                />
                <Scatter 
                  data={scatterData} 
                  fill="hsl(var(--primary))"
                >
                  {scatterData.map((entry, index) => (
                    <Cell 
                      key={`cell-${index}`} 
                      fill={entry.hasFlag ? "hsl(var(--destructive))" : "hsl(var(--primary))"}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function DisagreementSection({ data }: { data: DisagreementData }) {
  return (
    <div className="space-y-6">
      <Card className="border-card-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">Disagreement by LLM Confidence</CardTitle>
        </CardHeader>
        <CardContent>
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={data.byConfidence} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
              <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
              <YAxis type="category" dataKey="bucket" width={60} tick={{ fontSize: 12 }} />
              <Tooltip formatter={(value: number) => `${value}%`} />
              <Bar dataKey="disagreementRate" name="Disagreement Rate" fill="hsl(var(--destructive))" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
          <div className="text-xs text-muted-foreground text-center mt-2">
            Lower LLM confidence tends to correlate with higher human disagreement
          </div>
        </CardContent>
      </Card>
      
      <Card className="border-card-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            Disputed Pairs ({data.pairs.length} pairs flagged as disputed)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {data.pairs.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              No high-disagreement pairs found
            </div>
          ) : (
            <div className="space-y-4 max-h-96 overflow-y-auto">
              {data.pairs.slice(0, 10).map((item, i) => (
                <div key={item.pair.id} className="p-3 border rounded-md space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium">#{i + 1}</span>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">
                        LLM: {item.pair.llmConfidence?.toFixed(2) || "N/A"}
                      </span>
                      <Badge variant="outline">{item.positiveRate}% agreement</Badge>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-2 text-sm">
                    <div className="p-2 bg-muted/50 rounded">
                      <div className="text-xs text-muted-foreground mb-1">{item.pair.sourceId}</div>
                      <div className="line-clamp-2">{item.pair.sourceText}</div>
                    </div>
                    <div className="p-2 bg-muted/50 rounded">
                      <div className="text-xs text-muted-foreground mb-1">{item.pair.targetId}</div>
                      <div className="line-clamp-2">{item.pair.targetText}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    <span className="flex items-center gap-1">
                      <CheckCircle className="w-4 h-4 text-primary" />
                      {item.positiveVotes}
                    </span>
                    <span className="flex items-center gap-1">
                      <XCircle className="w-4 h-4 text-destructive" />
                      {item.negativeVotes}
                    </span>
                    {item.numericMean !== null && (
                      <span className="text-muted-foreground">
                        Numeric avg: {item.numericMean} (±{item.numericStdDev})
                      </span>
                    )}
                  </div>
                  {item.reviewerNotes.length > 0 && (
                    <div className="space-y-1.5 border-t pt-2">
                      <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                        <MessageSquare className="w-3.5 h-3.5" />
                        Reviewer notes ({item.reviewerNotes.length})
                      </div>
                      {item.reviewerNotes.map((rn, j) => (
                        <div key={j} className="flex items-start gap-2 text-sm" data-testid={`reviewer-note-${item.pair.id}-${j}`}>
                          {rn.scoreBinary === "match" ? (
                            <CheckCircle className="w-3.5 h-3.5 text-primary mt-0.5 shrink-0" />
                          ) : rn.scoreBinary === "no_match" ? (
                            <XCircle className="w-3.5 h-3.5 text-destructive mt-0.5 shrink-0" />
                          ) : rn.scoreNumeric !== null ? (
                            <Badge variant="outline" className="text-xs shrink-0">{rn.scoreNumeric}</Badge>
                          ) : (
                            <AlertCircle className="w-3.5 h-3.5 text-muted-foreground mt-0.5 shrink-0" />
                          )}
                          <span className="whitespace-pre-wrap break-words">{rn.note}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SkipAnalysisSection({ data }: { data: SkipAnalysis }) {
  const skipRateDistribution = (data.skipsByReviewer || []).map(r => ({
    name: r.email.split('@')[0],
    rate: r.skipRate,
    count: r.skipCount,
  })).sort((a, b) => b.rate - a.rate);

  return (
    <div className="space-y-6">
      <div className="grid md:grid-cols-3 gap-4">
        <Card className="border-card-border">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold">{data.totalSkips}</div>
            <div className="text-sm text-muted-foreground">Total Skips</div>
          </CardContent>
        </Card>
        <Card className="border-card-border">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold">{data.uniquePairsSkipped}</div>
            <div className="text-sm text-muted-foreground">Unique Pairs Skipped</div>
          </CardContent>
        </Card>
        <Card className="border-card-border">
          <CardContent className="pt-4">
            <div className="text-2xl font-bold">{data.skipRate}%</div>
            <div className="text-sm text-muted-foreground">Overall Skip Rate</div>
          </CardContent>
        </Card>
      </div>

      {skipRateDistribution.length > 0 && (
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Skip Rate by Reviewer</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={skipRateDistribution.slice(0, 10)} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                <XAxis type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                <YAxis type="category" dataKey="name" width={80} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(value: number) => `${value}%`} />
                <Bar dataKey="rate" name="Skip Rate" fill="hsl(var(--muted-foreground))" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {(data.skipsByReviewer?.length || 0) > 0 && (
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Skips by Reviewer</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Reviewer</TableHead>
                  <TableHead className="text-right">Skips</TableHead>
                  <TableHead className="text-right">Skip Rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.skipsByReviewer!.slice(0, 10).map((item) => (
                  <TableRow key={item.userId}>
                    <TableCell className="max-w-48 truncate">{item.email}</TableCell>
                    <TableCell className="text-right font-medium">{item.skipCount}</TableCell>
                    <TableCell className="text-right">{item.skipRate}%</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
      
      {(data.mostSkippedPairs?.length || 0) > 0 && (
        <Card className="border-card-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">Most Skipped Pairs</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead className="text-right">Skips</TableHead>
                  <TableHead className="text-right">Votes</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.mostSkippedPairs.slice(0, 10).map((item) => (
                  <TableRow key={item.pair.id}>
                    <TableCell className="max-w-40 truncate">{item.pair.sourceText}</TableCell>
                    <TableCell className="max-w-40 truncate">{item.pair.targetText}</TableCell>
                    <TableCell className="text-right font-medium">{item.skipCount}</TableCell>
                    <TableCell className="text-right">{item.voteCount}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function AnalyticsDashboard() {
  const [selectedCampaign, setSelectedCampaign] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState("overview");
  const { isAdmin } = useAuth();
  
  const { data: campaigns, isLoading: campaignsLoading } = useQuery<CampaignSummary[]>({
    queryKey: ["/api/analytics/campaigns"],
  });

  // Full campaign records carry the per-campaign config (scoring labels) and the
  // evidence-tier breakdown — neither is on the analytics summary endpoint.
  const { data: fullCampaigns } = useQuery<CampaignWithStats[]>({
    queryKey: ["/api/campaigns"],
  });
  const selectedFull = fullCampaigns?.find((c) => c.id === selectedCampaign);
  const selectedConfig = selectedFull?.config ?? null;
  const selectedEvidenceTiers = selectedFull?.evidenceTiers;
  // Per-reviewer detail (reviewers/disagreements/skips) exposes other reviewers'
  // identities and score-linked notes — owner/admin only, to preserve blinding.
  // Server enforces this (requireCampaignOwner); the client hides the sections so
  // participants never fire a 403. Aggregate tabs (votes) stay visible to all.
  const canSeeReviewerDetail = isAdmin || selectedFull?.viewerRole === "owner";

  const { data: votesOverTime } = useQuery<VotesOverTime>({
    queryKey: ["/api/analytics/votes-over-time"],
  });
  
  // Single-string keys hit the per-campaign DETAIL endpoints. These previously
  // used ["/api/analytics/campaigns", id, "<section>"] with no queryFn, so the
  // default getQueryFn fetched queryKey[0] (/api/analytics/campaigns, the list)
  // and these sections rendered blank — the root cause of finding #12.
  const { data: voteDistribution, isLoading: votesLoading } = useQuery<VoteDistribution>({
    queryKey: [`/api/analytics/campaigns/${selectedCampaign}/votes`],
    enabled: !!selectedCampaign,
  });

  const { data: reviewerStats, isLoading: reviewersLoading } = useQuery<ReviewerStat[]>({
    queryKey: [`/api/analytics/campaigns/${selectedCampaign}/reviewers`],
    enabled: !!selectedCampaign && canSeeReviewerDetail,
  });

  const { data: disagreements, isLoading: disagreementsLoading } = useQuery<DisagreementData>({
    queryKey: [`/api/analytics/campaigns/${selectedCampaign}/disagreements`],
    enabled: !!selectedCampaign && canSeeReviewerDetail,
  });

  const { data: skipAnalysis, isLoading: skipsLoading } = useQuery<SkipAnalysis>({
    queryKey: [`/api/analytics/campaigns/${selectedCampaign}/skips`],
    enabled: !!selectedCampaign && canSeeReviewerDetail,
  });

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-6 max-w-7xl">
        <div className="flex items-center gap-4 mb-6">
          <Link href="/admin">
            <Button variant="ghost" size="icon" data-testid="button-back">
              <ArrowLeft className="w-5 h-5" />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold">Analytics Dashboard</h1>
            <p className="text-muted-foreground">Campaign statistics and reviewer insights</p>
          </div>
        </div>
        
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-6">
          <TabsList>
            <TabsTrigger value="overview" data-testid="tab-overview">
              <BarChart3 className="w-4 h-4 mr-2" />
              Overview
            </TabsTrigger>
            <TabsTrigger value="campaign" data-testid="tab-campaign">
              <TrendingUp className="w-4 h-4 mr-2" />
              Campaign Details
            </TabsTrigger>
          </TabsList>
          
          <TabsContent value="overview" className="space-y-6">
            <Card className="border-card-border">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Votes Over Time (All Campaigns)</CardTitle>
              </CardHeader>
              <CardContent>
                {votesOverTime && votesOverTime.length > 0 ? (
                  <ResponsiveContainer width="100%" height={200}>
                    <LineChart data={votesOverTime}>
                      <CartesianGrid strokeDasharray="3 3" className="opacity-50" />
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Line 
                        type="monotone" 
                        dataKey="cumulative" 
                        stroke="hsl(var(--primary))" 
                        strokeWidth={2}
                        dot={false}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-48 flex items-center justify-center text-muted-foreground">
                    No vote data available
                  </div>
                )}
              </CardContent>
            </Card>
            
            <div>
              <h2 className="text-lg font-semibold mb-4">Campaign Overview</h2>
              {campaignsLoading ? (
                <div className="grid md:grid-cols-2 gap-4">
                  {[1, 2].map((i) => (
                    <Skeleton key={i} className="h-48" />
                  ))}
                </div>
              ) : campaigns && campaigns.length > 0 ? (
                <div className="grid md:grid-cols-2 gap-4">
                  {campaigns.map((campaign) => (
                    <CampaignCard
                      key={campaign.id}
                      campaign={campaign}
                      onViewDetails={() => {
                        setSelectedCampaign(campaign.id);
                        setActiveTab("campaign");
                      }}
                    />
                  ))}
                </div>
              ) : (
                <Card className="border-card-border">
                  <CardContent className="py-8 text-center text-muted-foreground">
                    No campaigns found
                  </CardContent>
                </Card>
              )}
            </div>
            
          </TabsContent>
          
          <TabsContent value="campaign" className="space-y-6">
            <div className="flex items-center gap-4 mb-4">
              <Select value={selectedCampaign || ""} onValueChange={setSelectedCampaign}>
                <SelectTrigger className="w-64" data-testid="select-campaign">
                  <SelectValue placeholder="Select a campaign" />
                </SelectTrigger>
                <SelectContent>
                  {campaigns?.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!selectedCampaign && (
              <Card className="border-card-border">
                <CardContent className="py-12 text-center text-muted-foreground">
                  Select a campaign above to view its detailed analytics.
                </CardContent>
              </Card>
            )}

            {selectedCampaign && (
              <Tabs defaultValue="votes" className="space-y-4">
                <TabsList>
                  <TabsTrigger value="votes">
                    <BarChart3 className="w-4 h-4 mr-2" />
                    Votes
                  </TabsTrigger>
                  {canSeeReviewerDetail && (
                    <>
                      <TabsTrigger value="reviewers">
                        <Users className="w-4 h-4 mr-2" />
                        Reviewers
                      </TabsTrigger>
                      <TabsTrigger value="disagreements">
                        <AlertTriangle className="w-4 h-4 mr-2" />
                        Disagreements
                      </TabsTrigger>
                      <TabsTrigger value="skips">
                        <SkipForward className="w-4 h-4 mr-2" />
                        Skips
                      </TabsTrigger>
                    </>
                  )}
                </TabsList>
                
                <TabsContent value="votes" className="space-y-6">
                  <EvidenceTierSection tiers={selectedEvidenceTiers} />
                  {votesLoading ? (
                    <Skeleton className="h-96" />
                  ) : voteDistribution ? (
                    <VoteDistributionSection
                      data={voteDistribution}
                      config={selectedConfig}
                    />
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">No data</div>
                  )}
                </TabsContent>
                
                {canSeeReviewerDetail && (
                  <>
                    <TabsContent value="reviewers">
                      {reviewersLoading ? (
                        <Skeleton className="h-96" />
                      ) : reviewerStats && reviewerStats.length > 0 ? (
                        <ReviewerStatsSection data={reviewerStats} />
                      ) : (
                        <div className="text-center py-8 text-muted-foreground">No reviewers yet</div>
                      )}
                    </TabsContent>

                    <TabsContent value="disagreements">
                      {disagreementsLoading ? (
                        <Skeleton className="h-96" />
                      ) : disagreements ? (
                        <DisagreementSection data={disagreements} />
                      ) : (
                        <div className="text-center py-8 text-muted-foreground">No data</div>
                      )}
                    </TabsContent>

                    <TabsContent value="skips">
                      {skipsLoading ? (
                        <Skeleton className="h-96" />
                      ) : skipAnalysis ? (
                        <SkipAnalysisSection data={skipAnalysis} />
                      ) : (
                        <div className="text-center py-8 text-muted-foreground">No data</div>
                      )}
                    </TabsContent>
                  </>
                )}
              </Tabs>
            )}
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
