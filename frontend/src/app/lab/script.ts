import type { NegotiationInfo, NegotiationMove, ReplayStep } from "@/visuals/theatre";

export const LAB_NEGOTIATION: NegotiationInfo = {
  negotiation_id: "neg_lab_1",
  product: { id: "ht-p01", title: "Navy Slim-Fit Two-Piece", price: 450, shop_name: "Harare Tailoring Co." },
  shop: {
    id: "harare-tailoring",
    slug: "harare-tailoring",
    name: "Harare Tailoring Co.",
    agent_name: "Tendai",
    voice_id: "onyx",
    theme_color: "#1E3A8A",
  },
  max_budget: 350,
};

let seq = 0;
const mv = (
  actor: NegotiationMove["actor"],
  move: NegotiationMove["move"],
  amount: number | null,
  text: string,
): ReplayStep => ({
  kind: "move",
  move: {
    negotiation_id: "neg_lab_1",
    seq: ++seq,
    actor,
    move,
    amount,
    text,
    voice_id: actor === "seller" ? "onyx" : "nova",
  },
});

const opening: ReplayStep[] = [
  mv("seller", "OPEN", null, "Mhoro! Welcome to Harare Tailoring Co. The navy slim-fit is our best cut this season."),
  mv("seller", "ASK", 450, "It's 450 tokens: full canvas, cut and finished right here in Harare."),
  mv("buyer", "OFFER", 270, "It's a lovely piece. My client is thinking closer to 270."),
  mv("seller", "COUNTER", 410, "Eish, 270 doesn't even cover the wool. I can do 410."),
  mv("buyer", "OFFER", 320, "They're ready to buy today. 320 and we close right now."),
  mv("seller", "COUNTER", 360, "For a quick close… 360. That's a fair price for this cloth."),
];
const AFTER_OPENING = seq;

export const DEAL_SCRIPT: ReplayStep[] = [
  ...opening,
  { kind: "rule", text: "Max 320 · ask for a free tie", ms: 1800 },
  mv("seller", "COUNTER", 330, "Let me meet you: 330, and I'll press it for free."),
  mv("buyer", "OFFER", 320, "320 is my client's ceiling. Add a matching tie and we sign now."),
  mv("seller", "ACCEPT", 320, "You drive a hard bargain! 320, with the tie. Deal."),
  { kind: "status", status: "settled", ms: 4200 },
];

seq = AFTER_OPENING;
export const WALK_SCRIPT: ReplayStep[] = [
  ...opening,
  { kind: "rule", text: "Max 300 · don't go higher", ms: 1800 },
  mv("seller", "COUNTER", 350, "350 is as low as I can go on this cloth, my friend."),
  mv("buyer", "WALK", null, "That's over my client's budget. We'll pass for today, thank you."),
  { kind: "status", status: "walked", ms: 3000 },
];
