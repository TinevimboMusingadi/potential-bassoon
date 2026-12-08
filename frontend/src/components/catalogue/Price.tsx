import { cn, formatAit } from "@/lib/utils";

export function Price({ amount, className, unitClassName }: { amount: number; className?: string; unitClassName?: string }) {
  return (
    <span className={cn("tabular whitespace-nowrap", className)}>
      {formatAit(amount)}
      <span className={cn("ml-[0.3em] text-[0.78em] text-muted", unitClassName)}>AIT</span>
    </span>
  );
}
