"""Ranker (component 'Ranker' in C4 3.5).

Turns the plans of the optimizer into at most 3 advice per participant (the advice table
holds rank 1 to 3):

- impact: high, medium or low by the expected shared kWh (settings impact_high_kwh and
  impact_medium_kwh);
- order: by the score of the plan (shared kWh plus a small weight for the price saving),
  times the chance that the participant follows the advice. There is no acceptance model
  yet, so that chance is the same for everyone and acceptance_probability stays empty;
- a plan that helps nothing (no shared kWh and no saving worth mentioning) is no advice.
"""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass

from ses_common.features import TZ

from .optimizer import Plan

TOP_N = 3                 # the advice table holds rank 1 to 3
MIN_SHARED_KWH = 0.01     # below this, the plan uses no surplus worth mentioning
MIN_SAVINGS_EUR = 0.01    # and below this, no saving worth mentioning


@dataclass
class Advice:
    plan: Plan
    rank: int
    impact: str                                # high, medium or low
    acceptance_probability: float | None = None


def impact_class(shared_kwh: float, high_kwh: float, medium_kwh: float) -> str:
    if shared_kwh >= high_kwh:
        return "high"
    if shared_kwh >= medium_kwh:
        return "medium"
    return "low"


def is_useful(p: Plan) -> bool:
    return p.shared_kwh >= MIN_SHARED_KWH or p.savings_eur >= MIN_SAVINGS_EUR


def rank(plans: list[Plan], high_kwh: float = 3.0, medium_kwh: float = 1.0,
         acceptance: Callable[[Plan], float] | None = None, top_n: int = TOP_N) -> list[Advice]:
    """The top `top_n` advice per participant, sorted by participant and rank.

    acceptance: optional chance (0..1) that a plan is followed, for a later acceptance model.
    """
    per_participant: dict[str, list[Plan]] = defaultdict(list)
    for p in plans:
        if is_useful(p):
            per_participant[p.appliance.participant_id].append(p)

    advice = []
    for participant_id in sorted(per_participant):
        scored = [(p, acceptance(p) if acceptance else None) for p in per_participant[participant_id]]
        scored.sort(key=lambda pc: pc[0].score * (1.0 if pc[1] is None else pc[1]), reverse=True)
        for r, (p, chance) in enumerate(scored[:top_n], start=1):
            advice.append(Advice(p, r, impact_class(p.shared_kwh, high_kwh, medium_kwh), chance))
    return advice


def to_items(advice: list[Advice]) -> list[dict]:
    """Items for PUT /v1/advice."""
    return [{"participant_id": a.plan.appliance.participant_id,
             "rank": a.rank,
             "appliance_category": a.plan.appliance.category,
             "appliance_id": a.plan.appliance.id or None,
             "suggested_start": a.plan.start.isoformat(),
             "suggested_end": a.plan.end.isoformat(),
             "impact": a.impact,
             "expected_shared_kwh": round(a.plan.shared_kwh, 3),
             "acceptance_probability": (None if a.acceptance_probability is None
                                        else round(a.acceptance_probability, 3))}
            for a in advice]


def describe(a: Advice) -> str:
    """One line for the log, for example
    'Wasmachine 11:00-13:00 (window 08:00-20:00): 3.20 kWh shared, EUR 0.15 cheaper'."""
    p = a.plan
    text = (f"{p.appliance.name} {p.start.tz_convert(TZ):%H:%M}-{p.end.tz_convert(TZ):%H:%M} "
            f"(window {p.appliance.window}): {p.shared_kwh:.2f} kWh shared")
    if p.cost_eur is not None:
        text += f", EUR {p.savings_eur:.2f} cheaper than average"
    return text
