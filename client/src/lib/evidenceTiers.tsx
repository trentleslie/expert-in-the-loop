import {
  Clock,
  Eye,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Archive,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  EVIDENCE_STATUS_VALUES,
  type EvidenceStatus,
} from "@shared/campaignConfig";

/**
 * Single source of truth for evidence-tier presentation across results,
 * analytics, and home progress. Every tier is encoded with BOTH a color and an
 * icon so color is never the sole signal.
 */
export const EVIDENCE_TIER_META: Record<
  EvidenceStatus,
  { label: string; icon: LucideIcon; badgeClass: string; barColor: string }
> = {
  unreviewed: {
    label: "Unreviewed",
    icon: Clock,
    badgeClass: "bg-neutral-100 text-neutral-600 border-neutral-200",
    barColor: "#8892A3",
  },
  in_review: {
    label: "In Review",
    icon: Eye,
    badgeClass: "bg-info-bg text-info border-info-border",
    barColor: "#1E40AF",
  },
  expert_confirmed: {
    label: "Confirmed",
    icon: CheckCircle,
    badgeClass: "bg-success-bg text-success border-success-border",
    barColor: "#005B33",
  },
  expert_rejected: {
    label: "Rejected",
    icon: XCircle,
    badgeClass: "bg-danger-bg text-danger border-danger-border",
    barColor: "#B91C1C",
  },
  disputed: {
    label: "Disputed",
    icon: AlertTriangle,
    badgeClass: "bg-warning-bg text-warning border-warning-border",
    barColor: "#B45309",
  },
  deprecated: {
    label: "Deprecated",
    icon: Archive,
    badgeClass: "bg-neutral-100 text-neutral-600 border-neutral-300",
    barColor: "#64748B",
  },
};

/** Ordered list of tiers (matches the shared contract order). */
export const EVIDENCE_TIER_ORDER: EvidenceStatus[] = [...EVIDENCE_STATUS_VALUES];

/** Coerce an arbitrary string (e.g. a DB text column) into a known tier. */
export function asEvidenceStatus(value: string | null | undefined): EvidenceStatus {
  if (value && (EVIDENCE_STATUS_VALUES as readonly string[]).includes(value)) {
    return value as EvidenceStatus;
  }
  return "unreviewed";
}

/**
 * Badge rendering a pair's stored evidence status with icon + label + color.
 * Reads the stored tier directly with no client-side consensus recomputation.
 */
export function EvidenceStatusBadge({
  status,
  className,
}: {
  status: string | null | undefined;
  className?: string;
}) {
  const tier = asEvidenceStatus(status);
  const meta = EVIDENCE_TIER_META[tier];
  const Icon = meta.icon;
  return (
    <Badge
      variant="outline"
      className={`gap-1 ${meta.badgeClass} ${className ?? ""}`}
      data-testid={`badge-evidence-${tier}`}
    >
      <Icon className="w-3 h-3" />
      {meta.label}
    </Badge>
  );
}
