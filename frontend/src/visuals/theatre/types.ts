/** events.md Negotiation shapes, as the theatre consumes them. */

export type NegotiationActor = "buyer" | "seller";
export type NegotiationMoveKind = "OPEN" | "ASK" | "OFFER" | "COUNTER" | "ACCEPT" | "WALK" | "ASK_HUMAN";

/** `negotiation.move` data */
export type NegotiationMove = {
  negotiation_id: string;
  seq: number;
  actor: NegotiationActor;
  move: NegotiationMoveKind;
  amount: number | null;
  text: string;
  voice_id?: string;
};

/** `negotiation.started` data (+ settled fields once known). Product is a ProductCard subset. */
export type NegotiationInfo = {
  negotiation_id: string;
  product: { id: string; title: string; price: number; image_url?: string; thumb_url?: string; shop_name?: string };
  shop: { id: string; slug?: string; name: string; agent_name: string; voice_id?: string; theme_color: string };
  max_budget?: number;
  /** from `negotiation.settled` */
  final_price?: number;
  saved?: number;
};

export type TheatreStatus = "live" | "settled" | "walked";
