import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium tracking-[-0.01em] transition-[background-color,color,border-color,box-shadow,transform,opacity] duration-150 ease-[var(--ease-out)] active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** Ink on paper: the only "colour" in the chrome */
        primary: "bg-accent text-accent-fg hover:opacity-90",
        secondary: "border border-border-strong bg-surface text-fg hover:bg-surface-2",
        ghost: "text-fg hover:bg-surface-2",
        /** AI presence: ink button wrapped in a Musika Glow ring */
        agent:
          "border-[1.5px] border-transparent text-accent-fg [background:linear-gradient(var(--accent),var(--accent))_padding-box,var(--musika-glow)_border-box] shadow-[0_10px_28px_-10px_color-mix(in_oklab,var(--glow-b)_70%,transparent),0_6px_24px_-12px_var(--glow-c)] hover:shadow-[0_12px_34px_-8px_color-mix(in_oklab,var(--glow-b)_80%,transparent),0_8px_28px_-10px_var(--glow-c)]",
        link: "h-auto rounded-none px-0 text-fg underline-offset-4 hover:underline",
      },
      size: {
        sm: "h-9 px-3.5 text-[13px]",
        md: "h-11 px-5 text-sm",
        lg: "h-12 px-6 text-[15px]",
        icon: "size-10",
        "icon-sm": "size-9",
      },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export type ButtonProps = React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean };

export function Button({ className, variant, size, asChild, ...props }: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
