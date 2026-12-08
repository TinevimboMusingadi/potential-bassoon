"use client";
import { motion } from "framer-motion";
import type * as React from "react";
import { rise, staggerContainer } from "@/design/motion";

/** Staggered (30 ms) entrance for card lists. Children should be <StaggerItem>. */
export function Stagger({ className, children, as = "div" }: { className?: string; children: React.ReactNode; as?: "div" | "ul" }) {
  const M = as === "ul" ? motion.ul : motion.div;
  return (
    <M className={className} variants={staggerContainer} initial="initial" whileInView="animate" viewport={{ once: true, margin: "-40px" }}>
      {children}
    </M>
  );
}

export function StaggerItem({ className, children, as = "div" }: { className?: string; children: React.ReactNode; as?: "div" | "li" }) {
  const M = as === "li" ? motion.li : motion.div;
  return (
    <M className={className} variants={rise}>
      {children}
    </M>
  );
}

export function FadeIn({ className, children, delay = 0 }: { className?: string; children: React.ReactNode; delay?: number }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 400, damping: 40, delay, opacity: { duration: 0.3, delay } }}
    >
      {children}
    </motion.div>
  );
}
