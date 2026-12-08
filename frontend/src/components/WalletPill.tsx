import { cn, formatAit } from "@/lib/utils";

/** Placeholder until the wallet lands (P11). Ghost-cursor target: `wallet`. */
export function WalletPill({ balance = 1000, className }: { balance?: number; className?: string }) {
  return (
    <div
      data-agent-id="wallet"
      aria-label={`Wallet balance ${formatAit(balance)} AIT`}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-full border border-border bg-surface pl-2 pr-3.5 text-[13px] text-fg",
        className,
      )}
    >
      <span
        aria-hidden
        className="grid size-5 place-items-center rounded-full bg-accent text-[9px] font-bold tracking-tight text-accent-fg"
      >
        AI
      </span>
      <span className="tabular font-medium">{formatAit(balance)}</span>
      <span className="text-muted">AIT</span>
    </div>
  );
}
