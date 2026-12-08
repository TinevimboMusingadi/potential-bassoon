"use client";
import { motion } from "framer-motion";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { rise, staggerContainer } from "@/design/motion";

export function MotionDemo() {
  const [k, setK] = useState(0);
  return (
    <div className="flex flex-col gap-4">
      <motion.div key={k} variants={staggerContainer} initial="initial" animate="animate" className="grid grid-cols-6 gap-2">
        {Array.from({ length: 12 }, (_, i) => (
          <motion.div key={i} variants={rise} className="studio aspect-[4/5] rounded-lg border border-border" />
        ))}
      </motion.div>
      <div>
        <Button variant="secondary" size="sm" onClick={() => setK((n) => n + 1)}>
          <RotateCcw /> Replay 30 ms stagger
        </Button>
      </div>
    </div>
  );
}
