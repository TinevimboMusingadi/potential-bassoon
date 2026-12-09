"""Negotiation engine properties (PLAN-INFRA §5.3)."""
from dataclasses import fields

from hypothesis import given, settings, strategies as st

from app.negotiation.engine import DEFAULT_T, Engine, Move, run_to_end

STYLES = st.sampled_from(["firm", "friendly", "flexible"])
PACING = st.sampled_from(["careful", "normal"])


@st.composite
def scenario(draw):
    L = draw(st.integers(20, 5000))
    F = draw(st.integers(max(1, L // 2), L))
    B = draw(st.integers(1, 2 * L))
    extras = draw(st.lists(st.fixed_dictionaries({"id": st.sampled_from(["tie", "hem", "strap"]), "cost_ait": st.integers(0, 60)}), max_size=2, unique_by=lambda x: x["id"]))
    return L, F, B, draw(STYLES), draw(PACING), draw(st.integers(0, 2**31 - 1)), extras


@settings(max_examples=3000, deadline=None)
@given(scenario())
def test_engine_properties(sc):
    L, F, B, style, pacing, seed, extras = sc
    eng = Engine(L, F, B, style=style, pacing=pacing, seed=seed, extras=extras)
    moves = run_to_end(eng)

    # terminates: OPEN + ASK, then at most T + 1 moves, ending settled or asking the human
    assert moves[0].move == "OPEN" and moves[1].move == "ASK" and moves[1].amount == L
    assert len(moves) - 2 <= DEFAULT_T + 1
    assert eng.status in ("settled", "ask_human")
    assert eng.next_move() is None

    # final price within [F, B]
    if eng.status == "settled":
        assert moves[-1].move == "ACCEPT"
        assert F <= eng.final_price <= B
        granted_cost = sum(x["cost_ait"] for x in extras if x["id"] in moves[-1].extras_granted)
        assert eng.final_price - F >= granted_cost or not moves[-1].extras_granted
    else:
        assert moves[-1].move == "ASK_HUMAN"
        assert moves[-1].amount > B  # only asks the human when the seller's best is over budget

    # monotone: buyer offers never go down, seller asks never go up; seller never below F
    buyer = [m.amount for m in moves if m.actor == "buyer" and m.move == "OFFER"]
    seller = [m.amount for m in moves if m.actor == "seller" and m.move in ("ASK", "COUNTER")]
    assert buyer == sorted(buyer)
    assert seller == sorted(seller, reverse=True)
    assert all(a >= F for a in seller)
    assert all(a <= B for a in buyer)
    assert all(b < s for b, s in zip(buyer, seller[1:]))  # never offered more than the standing ask

    # deterministic given the seed
    again = run_to_end(Engine(L, F, B, style=style, pacing=pacing, seed=seed, extras=extras))
    assert [m.public() for m in again] == [m.public() for m in moves]


@settings(max_examples=500, deadline=None)
@given(scenario())
def test_floor_never_in_move_schema(sc):
    L, F, B, style, pacing, seed, extras = sc
    names = {f.name for f in fields(Move)}
    assert not any("floor" in n for n in names)
    for m in run_to_end(Engine(L, F, B, style=style, pacing=pacing, seed=seed, extras=extras)):
        d = m.public()
        assert not any("floor" in k for k in d)
        assert set(d) == names


def test_demo_suit_settles_under_budget():
    eng = Engine(450, 342, 380, style="firm", seed=7, extras=[{"id": "hem", "cost_ait": 15}])
    moves = run_to_end(eng)
    assert eng.status == "settled" and 342 <= eng.final_price <= 380
    assert moves[-1].extras_granted == ["hem"]


def test_ask_human_then_raise_budget_settles():
    eng = Engine(450, 342, 300, style="friendly", seed=1)
    run_to_end(eng)
    assert eng.status == "ask_human"
    ask = eng.moves[-1].amount
    eng.human_update(max_budget=ask + 10)
    m = eng.next_move()
    assert m.move == "ACCEPT" and m.amount == ask and eng.status == "settled"


def test_ask_human_still_short_asks_again_then_walk():
    eng = Engine(450, 342, 300, style="friendly", seed=1)
    run_to_end(eng)
    eng.human_update(max_budget=310)
    assert eng.next_move().move == "ASK_HUMAN"
    eng.human_update(walk=True)
    m = eng.next_move()
    assert m.move == "WALK" and eng.status == "walked" and eng.next_move() is None


def test_human_raise_mid_negotiation_changes_curve():
    a = Engine(450, 342, 360, style="firm", seed=3)
    b = Engine(450, 342, 360, style="firm", seed=3)
    for _ in range(3):
        a.next_move(), b.next_move()
    b.human_update(max_budget=420)
    assert run_to_end(b)[-1].move == "ACCEPT"
    assert b.final_price is not None and b.final_price <= 420
