"""Negotiation Engine: pure, deterministic given a seed (PLAN-INFRA §5.3, D-005: prices come from code).

    eng = Engine(list_price=450, floor_price=342, max_budget=380, style="firm", seed=7)
    while (m := eng.next_move()) is not None:
        m.public()      # {seq, actor, move, amount, t, extras_granted, extras_declined}  (never the floor)
    eng.status          # open | ask_human | settled | walked
    eng.human_update(max_budget=400) / eng.human_update(walk=True)   # then keep calling next_move()

Move order (T = 6 priced rounds):
    1 buyer OPEN (no amount) · 2 seller ASK at L (t=0)
    t = 1, 3, 5: buyer OFFER   b = b0 + (B − b0)·c_b((t−1)/(T−1)),  b0 = min(round5(0.6·L), B)
    t = 2, 4, 6: seller COUNTER s = L − (L − F5)·c_s(t/T),           F5 = floor rounded UP to 5
    with c(x) = x^(1/e), ±5 jitter from the seeded RNG, round5, monotone, clamped to [F5, L] / [.., B].
    A side whose computed price crosses the other side's last price ACCEPTs at the other side's price.
    After any priced move, a gap ≤ 5 % of L means the other side ACCEPTs at round5(midpoint) clamped [F, B].
    After t = T: buyer ACCEPTs at s if s ≤ B, else ASK_HUMAN. → at most T + 1 moves after the ASK.
Extras are granted at ACCEPT, in order, while price − F − (already granted) ≥ cost_ait.
"""
from __future__ import annotations

import math
import random
from dataclasses import asdict, dataclass, field

STYLE_E = {"firm": 0.4, "friendly": 1.0, "flexible": 2.5}
PACING_E = {"careful": 0.4}
DEFAULT_T = 6
GAP_FRACTION = 0.05

BUYER, SELLER = "buyer", "seller"


def round5(x: float) -> int:
    return int(5 * math.floor(x / 5 + 0.5))


def ceil5(x: float) -> int:
    return int(5 * math.ceil(x / 5))


def curve(x: float, e: float) -> float:
    x = min(1.0, max(0.0, x))
    return x ** (1.0 / e)


@dataclass
class Move:
    seq: int
    actor: str  # buyer | seller
    move: str  # OPEN | ASK | OFFER | COUNTER | ACCEPT | WALK | ASK_HUMAN
    amount: int | None
    t: int
    extras_granted: list[str] = field(default_factory=list)
    extras_declined: list[str] = field(default_factory=list)

    def public(self) -> dict:
        """Safe to emit: contains no floor field."""
        return asdict(self)

    def same_as(self, other: "Move | None") -> bool:
        return other is not None and (self.seq, self.actor, self.move, self.amount) == (other.seq, other.actor, other.move, other.amount)


class Engine:
    def __init__(self, list_price: int, floor_price: int, max_budget: int, style: str = "friendly", pacing: str = "normal",
                 seed: int = 0, extras: list[dict] | None = None, T: int = DEFAULT_T):
        if list_price <= 0:
            raise ValueError("list_price must be positive")
        self.L = int(list_price)
        self._F = int(min(floor_price, list_price))
        self._F5 = max(self._F, min(ceil5(self._F), self.L))
        self.B = max(1, int(max_budget))
        self.T = T
        self.e_seller = STYLE_E.get(style, 1.0)
        self.e_buyer = PACING_E.get(pacing, 1.0)
        self.extras: list[dict] = list(extras or [])
        self._rng = random.Random(seed)
        self.moves: list[Move] = []
        self.t = 0
        self.status = "open"
        self.final_price: int | None = None
        self.last_buyer: int | None = None
        self.last_seller: int | None = None
        self._walk = False
        self._b0 = min(round5(0.6 * self.L), self.B)
        self._F_code = self._F  # the product's floor from the DB: owner instructions can never go below it
        self.gifts: list[str] = []  # free extras the shop owner threw in (always granted at ACCEPT)
        self._close = False  # the owner asked their agent to close the deal

    # ── public API ──────────────────────────────────────────────────────
    @property
    def done(self) -> bool:
        return self.status in ("settled", "walked")

    def human_update(self, max_budget: int | None = None, extras: list[dict] | None = None, walk: bool = False) -> None:
        """A human interrupt: new budget / extras / walk away. The remaining curve uses the new values."""
        if self.done:
            return
        if max_budget is not None and max_budget > 0:
            self.B = int(max_budget)
        if extras is not None:
            self.extras = list(extras)
        if walk:
            self._walk = True
        if self.status == "ask_human":
            self.status = "open"

    def seller_update(self, hold_at: int | None = None, gifts: list[str] | None = None, close: bool = False) -> dict:
        """The shop OWNER steps in (POST /owner/negotiations/{id}/human). Clamped by code:
        hold_at is kept within [product floor, min(list, last ask)]: never below floor_price, never above list,
        and the agent never goes back up on a price it already said. gifts are free extras (granted at ACCEPT).
        close: the seller accepts the buyer's last offer if it is at or above the (held) floor."""
        if self.done:
            return {"hold": False, "gifts": list(self.gifts), "close": False}
        held = False
        if hold_at is not None and hold_at > 0:
            ceiling = min(self.L, self.last_seller if self.last_seller is not None else self.L)
            f = int(min(max(int(hold_at), self._F_code), ceiling))
            self._F = max(self._F_code, f)
            self._F5 = max(self._F, min(ceil5(self._F), ceiling))
            held = True
        for g in gifts or []:
            g = str(g).strip()[:60]
            if g and g.lower() not in {x.lower() for x in self.gifts}:
                self.gifts.append(g)
        if close:
            self._close = True
        if self.status == "ask_human" and close and self.last_buyer is not None and self.last_buyer >= self._F:
            self.status = "open"  # the seller accepts the buyer's last offer on the next move
        return {"hold": held, "gifts": list(self.gifts), "close": self._close}

    def next_move(self) -> Move | None:
        """Compute and record the next move. None when finished or waiting for a human."""
        if self.done or self.status == "ask_human":
            return None
        m = self._compute()
        self.moves.append(m)
        return m

    # ── internals ───────────────────────────────────────────────────────
    def _mk(self, actor: str, move: str, amount: int | None) -> Move:
        return Move(seq=len(self.moves) + 1, actor=actor, move=move, amount=amount, t=self.t)

    def _jitter(self) -> int:
        return self._rng.choice((-5, 0, 5))

    def _accept(self, actor: str, price: int) -> Move:
        price = int(min(max(price, self._F), self.B))
        m = self._mk(actor, "ACCEPT", price)
        budget = price - self._F
        for x in self.extras:
            cost = int(x.get("cost_ait", 0) or 0)
            xid = str(x.get("id") or x.get("label") or "extra")
            if budget >= cost:
                budget -= cost
                m.extras_granted.append(xid)
            else:
                m.extras_declined.append(xid)
        for g in self.gifts:
            if g not in m.extras_granted:
                m.extras_granted.append(g)
        self.status, self.final_price = "settled", price
        return m

    def _gap_accept(self, actor: str) -> Move | None:
        if self.last_buyer is None or self.last_seller is None or self._F > self.B:
            return None
        if self.last_seller - self.last_buyer <= GAP_FRACTION * self.L:
            return self._accept(actor, round5((self.last_seller + self.last_buyer) / 2))
        return None

    def _compute(self) -> Move:
        n = len(self.moves)
        if self._walk:
            self.status = "walked"
            return self._mk(BUYER, "WALK", None)
        if n == 0:
            return self._mk(BUYER, "OPEN", None)
        if n == 1:
            self.last_seller = self.L
            return self._mk(SELLER, "ASK", self.L)

        last = self.moves[-1]
        if last.move == "ASK_HUMAN":  # resumed after a human answered
            assert self.last_seller is not None
            if self._close and self.last_buyer is not None and self.last_buyer >= self._F:
                return self._accept(SELLER, self.last_buyer)
            if self.last_seller <= self.B:
                return self._accept(BUYER, self.last_seller)
            self.status = "ask_human"
            return self._mk(BUYER, "ASK_HUMAN", self.last_seller)

        # gap rule: the side NOT making the last move accepts
        nxt = SELLER if last.actor == BUYER else BUYER
        if last.move in ("OFFER", "COUNTER"):
            g = self._gap_accept(nxt)
            if g is not None:
                return g

        if self.t >= self.T:
            assert self.last_seller is not None
            if self.last_seller <= self.B:
                return self._accept(BUYER, self.last_seller)
            self.status = "ask_human"
            return self._mk(BUYER, "ASK_HUMAN", self.last_seller)

        self.t += 1
        if nxt == BUYER:
            b = self._b0 + (self.B - self._b0) * curve((self.t - 1) / max(1, self.T - 1), self.e_buyer)
            b = round5(b + (self._jitter() if self.t > 1 else 0))
            if self.last_buyer is not None:
                b = max(b, self.last_buyer + 5)  # always move a little
            b = max(1, min(b, self.B))
            assert self.last_seller is not None
            if b >= self.last_seller:
                return self._accept(BUYER, self.last_seller)
            self.last_buyer = b
            return self._mk(BUYER, "OFFER", b)

        if self._close and self.last_buyer is not None:
            if self.last_buyer >= self._F:
                return self._accept(SELLER, self.last_buyer)
            # below the floor: jump to the best price, as the final counter
            s = self._F5 if self.last_seller is None else min(self._F5, self.last_seller)
            if s <= self.last_buyer:
                return self._accept(SELLER, self.last_buyer)
            self.last_seller = s
            self.t = self.T
            return self._mk(SELLER, "COUNTER", s)

        s = self.L - (self.L - self._F5) * curve(self.t / self.T, self.e_seller)
        s = round5(s + self._jitter())
        if self.last_seller is not None:
            s = min(s, self.last_seller - 5)  # a counter always comes down a little
        s = min(max(s, self._F5), self.L)
        if self.t >= self.T:
            s = self._F5  # the last counter is the seller's best price
        if self.last_buyer is not None and s <= self.last_buyer:
            return self._accept(SELLER, self.last_buyer)
        self.last_seller = s
        return self._mk(SELLER, "COUNTER", s)


def run_to_end(eng: Engine, max_moves: int = 50) -> list[Move]:
    """Drive an engine with no human (tests, previews). Stops at ASK_HUMAN."""
    out: list[Move] = []
    while len(out) < max_moves and (m := eng.next_move()) is not None:
        out.append(m)
    return out
