import lockupLight from "@/assets/ph/ph-lockup-light.png";
import lockupDark from "@/assets/ph/ph-lockup-dark.png";
import iconColor from "@/assets/ph/ph-icon-color.png";
import iconWhite from "@/assets/ph/ph-icon-white.png";

/**
 * Official Phenome Health icon (three-blade mark). Color on light surfaces,
 * white on the deep-navy navigation rail chrome.
 */
export function PhMark({ className, tone = "paper" }: { className?: string; tone?: "paper" | "ground" }) {
  return <img src={tone === "ground" ? iconWhite : iconColor} alt="" aria-hidden className={className} />;
}

/**
 * Official Phenome Health horizontal lockup (three-blade icon and wordmark).
 */
export function PhLogo({ className, tone = "light" }: { className?: string; tone?: "dark" | "light" }) {
  return <img src={tone === "dark" ? lockupDark : lockupLight} alt="Phenome Health" className={className} />;
}
