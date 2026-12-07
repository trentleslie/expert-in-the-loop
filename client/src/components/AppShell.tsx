import { useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import {
  Home,
  BarChart3,
  History,
  PieChart,
  LayoutDashboard,
  ClipboardList,
  Database,
  Users,
  Settings,
  LogOut,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { PhMark } from "@/components/ph-logo";
import { BuildStamp } from "@/components/build-stamp";
import { cn } from "@/lib/utils";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  isActive: (location: string) => boolean;
}

export const REVIEWER_NAV_ITEMS: NavItem[] = [
  {
    label: "Home",
    href: "/",
    icon: Home,
    isActive: (location) => location === "/",
  },
  {
    label: "My Stats",
    href: "/stats",
    icon: BarChart3,
    isActive: (location) => location === "/stats",
  },
  {
    label: "Vote History",
    href: "/vote-history",
    icon: History,
    isActive: (location) => location === "/vote-history",
  },
  {
    label: "Analytics",
    href: "/analytics",
    icon: PieChart,
    isActive: (location) => location === "/analytics",
  },
];

export const ADMIN_NAV_ITEMS: NavItem[] = [
  {
    label: "Dashboard",
    href: "/admin",
    icon: LayoutDashboard,
    isActive: (location) => location === "/admin",
  },
  {
    label: "Campaigns",
    href: "/admin/campaigns",
    icon: ClipboardList,
    isActive: (location) => location.startsWith("/admin/campaigns"),
  },
  {
    label: "Database",
    href: "/admin/database",
    icon: Database,
    isActive: (location) => location === "/admin/database",
  },
  {
    label: "Users",
    href: "/admin/users",
    icon: Users,
    isActive: (location) => location === "/admin/users",
  },
  {
    label: "Settings",
    href: "/admin/settings",
    icon: Settings,
    isActive: (location) => location === "/admin/settings",
  },
];

const NAV_HOVER_DELAY_MS = 120;

const railItemClass =
  "flex items-center gap-3 whitespace-nowrap rounded px-3 py-2 text-sm transition-colors";

function railItemTone(active: boolean) {
  return active
    ? "bg-on-chrome/[0.12] font-semibold text-on-chrome"
    : "text-on-chrome-muted hover:bg-on-chrome/[0.08] hover:text-on-chrome";
}

export function RailLink({
  href,
  icon,
  label,
  active,
  collapsed,
}: {
  href: string;
  icon: ReactNode;
  label: string;
  active: boolean;
  collapsed: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(railItemClass, railItemTone(active))}
    >
      {icon}
      {!collapsed && <span className="min-w-0 truncate">{label}</span>}
    </Link>
  );
}

/**
 * Left hover-rail application frame ported from ddharmon-ui / biomapper-ui.
 * Resting collapsed at icon width (w-14), it expands as an overlay panel (w-60)
 * on pointer dwell or keyboard focus without reflowing main content.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const { user, isAdmin, logout } = useAuth();
  const [hovered, setHovered] = useState(false);
  const [keyFocus, setKeyFocus] = useState(false);
  const hoverTimer = useRef<number | null>(null);
  const expanded = hovered || keyFocus;

  return (
    <div data-testid="app-shell" className="flex h-screen flex-col overflow-hidden bg-surface-chrome">
      <div className="flex min-h-0 flex-1">
        <aside
          data-testid="app-nav"
          data-expanded={expanded ? "true" : "false"}
          className="relative w-14 shrink-0"
          onMouseEnter={() => {
            if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
            hoverTimer.current = window.setTimeout(() => setHovered(true), NAV_HOVER_DELAY_MS);
          }}
          onMouseLeave={() => {
            if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
            setHovered(false);
          }}
          onFocusCapture={(e) => {
            if ((e.target as HTMLElement).matches(":focus-visible")) setKeyFocus(true);
          }}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setKeyFocus(false);
          }}
        >
          <div
            data-testid="app-nav-panel"
            data-clip-x="intended"
            className={cn(
              "absolute inset-y-0 left-0 z-40 flex flex-col scroll-visible ![scrollbar-gutter:auto] overflow-x-hidden border-r border-rule-on-chrome bg-surface-chrome px-2 py-3 transition-[width] duration-150 ease-out motion-reduce:transition-none",
              expanded ? "w-60" : "w-14",
            )}
          >
            <Link
              href="/"
              aria-label="Expert in the Loop home"
              title={expanded ? undefined : "Expert in the Loop"}
              className="mb-2 flex items-center gap-3 rounded px-3 py-2 text-on-chrome transition-colors hover:bg-on-chrome/[0.08]"
            >
              <PhMark tone="ground" className="h-4 w-4 shrink-0" />
              {expanded && (
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="whitespace-nowrap text-sm font-semibold">Expert in the Loop</span>
                  <span className="whitespace-nowrap text-xs text-on-chrome-muted">Phenome Health</span>
                </span>
              )}
            </Link>

            <nav aria-label="Main" className="space-y-1">
              {REVIEWER_NAV_ITEMS.map((item) => (
                <RailLink
                  key={item.href}
                  href={item.href}
                  icon={<item.icon className="h-4 w-4 shrink-0" />}
                  label={item.label}
                  active={item.isActive(location)}
                  collapsed={!expanded}
                />
              ))}
            </nav>

            {isAdmin && (
              <div className="mt-4 space-y-1 border-t border-rule-on-chrome pt-3">
                <p
                  className={
                    expanded
                      ? "px-3 pb-1 text-xs font-medium uppercase tracking-wider text-on-chrome-muted"
                      : "sr-only"
                  }
                >
                  Administration
                </p>
                <nav aria-label="Administration" className="space-y-1">
                  {ADMIN_NAV_ITEMS.map((item) => (
                    <RailLink
                      key={item.href}
                      href={item.href}
                      icon={<item.icon className="h-4 w-4 shrink-0" />}
                      label={item.label}
                      active={item.isActive(location)}
                      collapsed={!expanded}
                    />
                  ))}
                </nav>
              </div>
            )}

            <div className="mt-auto space-y-1 border-t border-rule-on-chrome pt-3 text-xs">
              <div className={expanded ? "px-3 pb-1" : "sr-only"}>
                <p className="truncate font-medium text-on-chrome">
                  {user?.displayName || "User"}
                </p>
                {user?.email && (
                  <p className="truncate text-on-chrome-muted">{user.email}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                aria-label={expanded ? undefined : "Sign out"}
                title={expanded ? undefined : "Sign out"}
                data-testid="button-logout"
                className={cn(railItemClass, "w-full text-left", railItemTone(false))}
              >
                <LogOut aria-hidden className="h-4 w-4 shrink-0" />
                {expanded && <span>Sign out</span>}
              </button>
              <BuildStamp className={expanded ? "block whitespace-nowrap px-3 pt-1" : "sr-only"} />
            </div>
          </div>
        </aside>

        <main className="relative min-w-0 flex-1 scroll-visible bg-background text-foreground">
          <div className="mx-auto max-w-screen-2xl px-6 py-8 lg:px-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
