"use client";
import { motion } from "framer-motion";
import { page } from "@/design/motion";

/** Route transition: 180 ms fade + 8 px rise (§2.5). */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div variants={page} initial="initial" animate="animate">
      {children}
    </motion.div>
  );
}
