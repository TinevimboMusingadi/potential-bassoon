import { cn, formatAit } from "@/lib/utils";

/** 1 AIT = US$0.01 (PLAN §11, backend settings.ait_usd). Display only: prices themselves come from the server. */
export const AIT_USD = 0.01;

/** Big-ticket threshold: from here a price also shows its dollar value (cars, solar, laptops). */
export const BIG_TICKET_AIT = 20_000;

const usdFmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });

/** US$12,500 */
export const formatUsd = (ait: number) => usdFmt.format(Math.round(ait * AIT_USD)).replace(/^\$/, "US$");

/** 1.25M / 34.9K for tight spots (cards, chips); small numbers stay exact. */
export const formatAitShort = (n: number) => (n >= 100_000 ? compactFmt.format(n) : formatAit(n));

/**
 * An AIT price. `usd="auto"` appends "≈ US$12,500" for big-ticket items; `compact` shortens
 * 1,250,000 to 1.25M (cards). The full figure stays in the accessible label.
 */
export function Price({
  amount,
  className,
  unitClassName,
  usd = "never",
  compact,
  usdClassName,
}: {
  amount: number;
  className?: string;
  unitClassName?: string;
  usd?: "never" | "auto" | "always";
  compact?: boolean;
  usdClassName?: string;
}) {
  const showUsd = usd === "always" || (usd === "auto" && amount >= BIG_TICKET_AIT);
  const text = compact ? formatAitShort(amount) : formatAit(amount);
  return (
    <span className={cn("tabular inline-flex flex-wrap items-baseline gap-x-[0.4em]", className)}>
      <span className="whitespace-nowrap" aria-label={`${formatAit(amount)} AIT`}>
        {text}
        <span className={cn("ml-[0.3em] text-[0.78em] text-muted", unitClassName)}>AIT</span>
      </span>
      {showUsd && (
        <span className={cn("whitespace-nowrap text-[0.72em] font-normal text-muted", usdClassName)}>
          ≈ {formatUsd(amount)}
        </span>
      )}
    </span>
  );
}
