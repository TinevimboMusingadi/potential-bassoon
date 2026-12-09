"use client";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Lock, Store } from "lucide-react";
import Image from "next/image";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import type { Order } from "@/commerce/types";
import { cn, formatAit } from "@/lib/utils";
import s from "./commerce.module.css";

const groupCode = (c: string) => `${c.slice(0, 3)} ${c.slice(3)}`;

/**
 * The handover QR (PLAN §11b, PLAN-PRODUCT §3.4): full-brightness QR of
 * `musika://handover/<order_id>.<token>` in a frame tracing the Musika Glow, the 6-digit backup
 * code, and the escrow notice. When `sealed` flips on, the QR collapses into a ✓ and the escrowed
 * tokens stream to the shop.
 */
export function HandoverQR({
  order,
  sealed,
  celebrate,
  shopAvatar,
  shopTint,
}: {
  order: Order;
  sealed: boolean;
  /** play the seal + token stream (true right after a live scan; false when opening an old order) */
  celebrate: boolean;
  shopAvatar?: string;
  shopTint?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <section
      aria-label="Handover QR code"
      className="relative overflow-hidden rounded-[22px] border border-border bg-surface px-5 pb-6 pt-7 shadow-card md:px-8"
    >
      <AnimatePresence mode="wait" initial={false}>
        {!sealed && order.handover ? (
          <motion.div
            key="qr"
            className="flex flex-col items-center text-center"
            exit={
              reduce
                ? { opacity: 0 }
                : { scale: 0.18, opacity: 0, rotate: -8, filter: "blur(6px)", transition: { duration: 0.55, ease: [0.6, 0, 0.4, 1] } }
            }
          >
            <p className="eyebrow">Handover pass</p>
            <p className="mt-2 text-[17px] font-medium tracking-[-0.01em] text-fg">Show this to the shop or rider</p>

            <div className={cn(s.traceFrame, "mt-6")} data-agent-id="handover-qr">
              <span className={s.traceRing} aria-hidden />
              {/* Always white with black modules: full brightness for scanners, in either theme */}
              <div className="rounded-[28px] bg-white p-5 sm:p-6">
                <QRCodeSVG
                  value={order.handover.qr_payload}
                  size={232}
                  level="M"
                  marginSize={0}
                  bgColor="#FFFFFF"
                  fgColor="#0C0A09"
                  title={`Handover QR for order ${order.id}`}
                  className="block h-auto w-[min(62vw,232px)]"
                />
              </div>
            </div>

            <div className="mt-6" data-agent-id="handover-code">
              <p className="eyebrow">Backup code</p>
              <p
                className="tabular mt-2 text-[40px] font-medium leading-none tracking-[0.08em] text-fg"
                aria-label={`Backup code ${order.handover.code6.split("").join(" ")}`}
              >
                {groupCode(order.handover.code6)}
              </p>
              <p className="mt-2 text-[13px] text-muted">Read it aloud if the camera can&rsquo;t scan.</p>
            </div>

            <div className="mt-6 flex w-full items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 text-left">
              <span className="grid size-9 shrink-0 place-items-center rounded-full border border-border bg-surface">
                <Lock className="size-4 text-fg" strokeWidth={1.75} />
              </span>
              <p className="text-[13px] leading-snug text-muted" data-agent-id="escrow-notice">
                <span className="tabular font-medium text-fg">{formatAit(order.price)} AIT</span> held &mdash; released to{" "}
                <span className="font-medium text-fg">{order.shop.name}</span> when scanned.
              </p>
            </div>
          </motion.div>
        ) : (
          <SealState
            key="sealed"
            order={order}
            celebrate={celebrate && !reduce}
            shopAvatar={shopAvatar}
            shopTint={shopTint}
          />
        )}
      </AnimatePresence>
    </section>
  );
}

function SealState({
  order,
  celebrate,
  shopAvatar,
  shopTint,
}: {
  order: Order;
  celebrate: boolean;
  shopAvatar?: string;
  shopTint?: string;
}) {
  return (
    <motion.div
      className="flex flex-col items-center py-2 text-center"
      initial={celebrate ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3, delay: celebrate ? 0.05 : 0 }}
      data-agent-id="handover-sealed"
    >
      <SealCheck celebrate={celebrate} />
      <p className="mt-6 font-display text-[44px] leading-none text-fg">Handed over.</p>
      <p className="mt-3 max-w-xs text-[15px] text-muted">
        <span className="tabular text-fg">{formatAit(order.price)} AIT</span> released from escrow to {order.shop.name.replace(/\.$/, "")}.
      </p>
      <TokenStream amount={order.price} play={celebrate} avatar={shopAvatar} tint={shopTint} shopName={order.shop.name} />
    </motion.div>
  );
}

export function SealCheck({ celebrate, size = 112 }: { celebrate: boolean; size?: number }) {
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      {celebrate && (
        <>
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full bg-glow"
            initial={{ scale: 0.3, opacity: 0.7 }}
            animate={{ scale: 2.1, opacity: 0 }}
            transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
          />
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full border-2 border-success"
            initial={{ scale: 0.5, opacity: 0.9 }}
            animate={{ scale: 1.6, opacity: 0 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.35 }}
          />
        </>
      )}
      <motion.div
        className="relative grid size-full place-items-center rounded-full bg-success text-white shadow-[0_18px_40px_-18px_var(--success)]"
        initial={celebrate ? { scale: 0.2, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 320, damping: 18, delay: 0.1 }}
      >
        <svg viewBox="0 0 48 48" className="w-[46%]" fill="none" aria-hidden>
          <motion.path
            d="M12 25.5 20.5 34 37 15"
            stroke="currentColor"
            strokeWidth={4.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={celebrate ? { pathLength: 0 } : false}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.45, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
      </motion.div>
      <span className="sr-only">Handed over</span>
    </div>
  );
}

/** Escrow lock → shop avatar, with coins flowing across and the amount counting up. */
export function TokenStream({
  amount,
  play,
  avatar,
  tint = "#78716C",
  shopName,
}: {
  amount: number;
  play: boolean;
  avatar?: string;
  tint?: string;
  shopName: string;
}) {
  const [count, setCount] = useState(play ? 0 : amount);
  useEffect(() => {
    if (!play) return;
    const start = performance.now() + 500;
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - start) / 1400));
      setCount(Math.round(amount * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [play, amount]);

  return (
    <div className="mt-8 w-full max-w-sm">
      <div className="relative flex items-center justify-between">
        <div className="flex flex-col items-center gap-2">
          <span className="grid size-12 place-items-center rounded-full border border-border bg-surface-2">
            <Lock className="size-5 text-muted" strokeWidth={1.75} />
          </span>
          <span className="text-[12px] text-muted">Escrow</span>
        </div>
        <div className="relative mx-3 h-12 flex-1" aria-hidden>
          <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
          {play &&
            Array.from({ length: 9 }, (_, i) => (
              <motion.span
                key={i}
                className={cn(s.coin, "absolute top-1/2 size-3 -translate-y-1/2 rounded-full")}
                initial={{ left: "0%", opacity: 0, scale: 0.6 }}
                animate={{ left: ["0%", "50%", "96%"], opacity: [0, 1, 0], scale: [0.6, 1, 0.7] }}
                transition={{ duration: 1.1, delay: 0.45 + i * 0.12, ease: "easeInOut" }}
              />
            ))}
        </div>
        <div className="flex flex-col items-center gap-2">
          <motion.span
            className="relative grid size-12 place-items-center overflow-hidden rounded-full border-2 bg-surface"
            style={{ borderColor: tint }}
            animate={play ? { scale: [1, 1, 1.12, 1] } : undefined}
            transition={{ duration: 0.5, delay: 1.6, times: [0, 0.2, 0.6, 1] }}
          >
            {avatar ? (
              <Image src={avatar} alt="" fill sizes="48px" className="object-cover" />
            ) : (
              <Store className="size-5 text-fg" strokeWidth={1.75} />
            )}
          </motion.span>
          <span className="max-w-[96px] truncate text-[12px] text-muted">{shopName}</span>
        </div>
      </div>
      <p className="tabular mt-4 text-center text-[22px] font-medium text-success" aria-live="polite">
        +{formatAit(count)} AIT
      </p>
    </div>
  );
}
