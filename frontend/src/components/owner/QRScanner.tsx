"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "framer-motion";
import { AlertCircle, CameraOff, Loader2, ScanLine, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { HandoverResult } from "@/commerce/store";
import type { Order } from "@/commerce/types";
import { SealCheck } from "@/components/commerce/HandoverQR";
import { Button } from "@/components/ui/button";
import { cn, formatAit } from "@/lib/utils";

type BarcodeDetectorLike = { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> };
type Phase = { kind: "scanning" } | { kind: "checking" } | { kind: "result"; result: HandoverResult };

/**
 * Owner/rider scanner: camera (BarcodeDetector, else jsQR on video frames) + manual 6-digit entry.
 * Calls `onCode` (POST /orders/{id}/handover) and shows success or a clear error.
 */
export function QRScanner({
  open,
  onOpenChange,
  onCode,
  demoCodes,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onCode: (raw: string) => Promise<HandoverResult>;
  demoCodes?: { label: string; code: string }[];
}) {
  const [phase, setPhase] = useState<Phase>({ kind: "scanning" });
  const [code, setCode] = useState("");
  const [camera, setCamera] = useState<"starting" | "on" | "off">("starting");
  const videoRef = useRef<HTMLVideoElement>(null);
  const busy = useRef(false);

  const submit = useCallback(
    async (raw: string) => {
      if (busy.current) return;
      busy.current = true;
      setPhase({ kind: "checking" });
      const result = await onCode(raw);
      setPhase({ kind: "result", result });
      if (result.ok && "vibrate" in navigator) navigator.vibrate?.([20, 40, 30]);
      busy.current = false;
    },
    [onCode],
  );

  // camera lifecycle
  useEffect(() => {
    if (!open || phase.kind !== "scanning") return;
    let stream: MediaStream | null = null;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera api");
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stop) return;
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play();
        setCamera("on");
        const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
        const detector = BD ? new BD({ formats: ["qr_code"] }) : null;
        const jsQR = detector ? null : (await import("jsqr")).default;
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        const tick = async () => {
          if (stop || busy.current) return;
          try {
            let value: string | undefined;
            if (detector) {
              value = (await detector.detect(v))[0]?.rawValue;
            } else if (jsQR && ctx && v.videoWidth) {
              const w = 480;
              const h = Math.round((v.videoHeight / v.videoWidth) * w);
              canvas.width = w;
              canvas.height = h;
              ctx.drawImage(v, 0, 0, w, h);
              value = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data;
            }
            if (value && value.startsWith("musika://handover/")) {
              void submit(value);
              return;
            }
          } catch {
            /* keep scanning */
          }
          timer = setTimeout(tick, 220);
        };
        void tick();
      } catch {
        setCamera("off");
      }
    })();
    return () => {
      stop = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open, phase.kind, submit]);

  const reset = () => {
    setPhase({ kind: "scanning" });
    setCamera("starting");
    setCode("");
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="sheet-overlay fixed inset-0 z-50 bg-[var(--scrim)]" />
        <Dialog.Content
          className="sheet-bottom fixed inset-x-0 bottom-0 z-50 flex max-h-[92dvh] flex-col overflow-y-auto rounded-t-[24px] border-t border-border bg-surface outline-none sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[440px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[24px] sm:border"
          data-agent-id="owner-scanner"
        >
          <div className="flex items-center justify-between px-6 pb-2 pt-5">
            <Dialog.Title className="eyebrow">Scan handover QR</Dialog.Title>
            <Dialog.Close className="-mr-2 inline-flex size-9 items-center justify-center rounded-full text-fg hover:bg-surface-2">
              <X className="size-4" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">Scan the customer&apos;s QR code or type their 6-digit code.</Dialog.Description>

          <div className="px-6 pb-7">
            {phase.kind === "result" ? (
              <ResultView result={phase.result} onAgain={reset} onDone={() => onOpenChange(false)} />
            ) : (
              <>
                <div className="relative mt-2 aspect-square overflow-hidden rounded-[20px] bg-[#0C0A09]">
                  <video ref={videoRef} playsInline muted className={cn("size-full object-cover", camera !== "on" && "opacity-0")} />
                  {camera !== "on" && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center text-white/70">
                      {camera === "starting" ? <Loader2 className="size-5 animate-spin" /> : <CameraOff className="size-5" />}
                      <p className="text-[13px]">{camera === "starting" ? "Starting camera…" : "Camera unavailable here. Type the 6-digit code below."}</p>
                    </div>
                  )}
                  {/* viewfinder */}
                  <div aria-hidden className="pointer-events-none absolute inset-[14%]">
                    {["left-0 top-0 border-l-2 border-t-2 rounded-tl-2xl", "right-0 top-0 border-r-2 border-t-2 rounded-tr-2xl", "left-0 bottom-0 border-l-2 border-b-2 rounded-bl-2xl", "right-0 bottom-0 border-r-2 border-b-2 rounded-br-2xl"].map((c) => (
                      <span key={c} className={cn("absolute size-9 border-white/90", c)} />
                    ))}
                    {camera === "on" && (
                      <motion.span
                        className="absolute inset-x-3 h-[2px] rounded-full bg-glow shadow-[0_0_16px_var(--glow-b)]"
                        animate={{ top: ["6%", "94%", "6%"] }}
                        transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
                      />
                    )}
                  </div>
                  {phase.kind === "checking" && (
                    <div className="absolute inset-0 grid place-items-center bg-black/50 text-white">
                      <Loader2 className="size-6 animate-spin" />
                    </div>
                  )}
                </div>

                <form
                  className="mt-5"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (code.length === 6) void submit(code);
                  }}
                >
                  <label htmlFor="handover-code" className="text-[13px] font-medium text-fg">
                    Or enter the backup code
                  </label>
                  <div className="mt-2 flex gap-2">
                    <input
                      id="handover-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      placeholder="000 000"
                      value={code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code}
                      onChange={(e) => {
                        // A pasted QR payload (laptop without a camera) is submitted as-is.
                        const v = e.target.value.trim();
                        if (v.startsWith("musika://handover/")) {
                          setCode("");
                          void submit(v);
                          return;
                        }
                        setCode(v.replace(/\D/g, "").slice(0, 6));
                      }}
                      className="tabular h-12 min-w-0 flex-1 rounded-xl border border-border bg-surface px-4 text-center text-[22px] tracking-[0.16em] text-fg outline-none placeholder:text-border-strong focus:border-fg"
                      data-agent-id="owner-scan-code"
                    />
                    <Button type="submit" size="lg" disabled={code.length !== 6 || phase.kind === "checking"} data-agent-id="owner-scan-submit">
                      <ScanLine /> Verify
                    </Button>
                  </div>
                </form>

                {demoCodes && demoCodes.length > 0 && (
                  <details className="mt-5 text-[12px] text-muted">
                    <summary className="cursor-pointer select-none hover:text-fg">Demo codes</summary>
                    <ul className="mt-2 flex flex-col gap-1">
                      {demoCodes.map((d) => (
                        <li key={d.code + d.label} className="flex justify-between gap-3">
                          <span className="truncate">{d.label}</span>
                          <button type="button" className="tabular text-fg hover:underline" onClick={() => setCode(d.code)}>
                            {d.code}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function ResultView({ result, onAgain, onDone }: { result: HandoverResult; onAgain: () => void; onDone: () => void }) {
  if (result.ok) {
    const o: Order = result.order;
    return (
      <div className="flex flex-col items-center py-6 text-center" role="status" data-agent-id="owner-scan-success">
        <SealCheck celebrate size={96} />
        <p className="mt-6 font-display text-[40px] leading-none text-fg">Handed over ✓</p>
        <p className="tabular mt-3 text-[22px] font-medium text-success">+{formatAit(result.amount)} AIT</p>
        <p className="mt-2 max-w-xs text-[13px] text-muted">
          {o.product.title}
          {o.size ? ` · ${o.size}` : ""} for {o.customer?.name ?? "the customer"}. Escrow released · ledger #{result.ledger_n}.
        </p>
        <div className="mt-7 flex w-full gap-2">
          <Button variant="secondary" className="flex-1" onClick={onAgain}>
            Scan another
          </Button>
          <Button className="flex-1" onClick={onDone} data-agent-id="owner-scan-done">
            Done
          </Button>
        </div>
      </div>
    );
  }
  const title = { used: "Already handed over", wrong_shop: "Wrong shop", cancelled: "Order cancelled", expired: "Code expired", invalid: "Code not recognised" }[result.code];
  return (
    <motion.div
      className="flex flex-col items-center py-6 text-center"
      role="alert"
      initial={{ x: 0 }}
      animate={{ x: [0, -8, 8, -5, 5, 0] }}
      transition={{ duration: 0.4 }}
      data-agent-id="owner-scan-error"
      data-error={result.code}
    >
      <span className="grid size-16 place-items-center rounded-full bg-[color-mix(in_oklab,var(--danger)_12%,transparent)] text-danger">
        <AlertCircle className="size-7" strokeWidth={1.75} />
      </span>
      <p className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-fg">{title}</p>
      <p className="mt-2 max-w-xs text-[14px] text-muted">{result.message}</p>
      <p className="mt-2 text-[12px] text-muted">Don&rsquo;t hand the item over. No tokens moved.</p>
      <Button className="mt-7 w-full" onClick={onAgain} data-agent-id="owner-scan-again">
        Try again
      </Button>
    </motion.div>
  );
}
