"""Data quality: where meter data is missing, so the administrator knows whether to ask
the grid operator for a new export."""

from collections import defaultdict

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime

from .. import query_builder
from ..authentication import ADMINS, Principal, allow
from ..query_executor import Session, get_session
from ..schemas import MeterQuality
from . import check_period

router = APIRouter(tags=["data quality"])


@router.get("/data-quality", response_model=list[MeterQuality])
def data_quality(start: AwareDatetime, end: AwareDatetime, user: Principal = allow(*ADMINS),
                 db: Session = Depends(get_session, scope="function")):
    """Per meter with readings in [start, end): completeness between its first and last
    reading, and the gaps (missing quarters, merged into periods)."""
    check_period(start, end)
    gaps = defaultdict(list)
    for g in query_builder.meter_gaps(db, start, end):
        gaps[g["meter_reference"]].append(
            {"start": g["gap_start"], "end": g["gap_end"], "quarters": g["quarters"]})
    meters = []
    for m in query_builder.meter_completeness(db, start, end):
        expected, present = m["expected_quarters"], m["present_quarters"]
        meters.append({
            **m,
            "missing_quarters": expected - present,
            "completeness": round(present / expected, 4) if expected else 1.0,
            "gaps": gaps[m["meter_reference"]],
        })
    return meters
