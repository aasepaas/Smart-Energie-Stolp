"""Price indication: what sharing energy within the Stolp saves compared with a normal
dynamic contract, for one participant and for the whole community."""

from uuid import UUID

from fastapi import APIRouter, Depends
from pydantic import AwareDatetime

from .. import query_builder
from ..authentication import EVERYONE, Principal, allow, participant_scope
from ..query_executor import Session, get_session
from ..schemas import Savings, SavingsResponse, Tariffs
from . import check_period

router = APIRouter(tags=["energy data"])


def _savings(row: dict, stolp_tariff: float) -> Savings:
    shared = float(row["shared_kwh"])
    dynamic = float(row["cost_dynamic_eur"])
    stolp = shared * stolp_tariff
    return Savings(shared_kwh=round(shared, 3), cost_dynamic_eur=round(dynamic, 2),
                   cost_stolp_eur=round(stolp, 2), saving_eur=round(dynamic - stolp, 2))


@router.get("/tariffs", response_model=Tariffs)
def tariffs(user: Principal = allow(*EVERYONE),
            db: Session = Depends(get_session, scope="function")):
    """The tariffs the price indication uses: the settings, or the defaults when an
    administrator has not set them. Change them with PUT /v1/settings/{key}."""
    values = query_builder.tariffs(db)
    return Tariffs(stolp_eur_per_kwh=values["tariff_stolp_eur_per_kwh"],
                   dynamic_surcharge_eur_per_kwh=values["tariff_dynamic_surcharge_eur_per_kwh"])


@router.get("/savings", response_model=SavingsResponse)
def savings(start: AwareDatetime, end: AwareDatetime, participant_id: UUID | None = None,
            user: Principal = allow(*EVERYONE),
            db: Session = Depends(get_session, scope="function")):
    """Savings in [start, end): the community always, a participant for their own data
    (an administrator for the participant in `participant_id`, a viewer never).

    Only quarters with a known day-ahead price count. The tariffs are settings
    (tariff_stolp_eur_per_kwh, tariff_dynamic_surcharge_eur_per_kwh) with defaults.
    """
    check_period(start, end)
    tariffs = query_builder.tariffs(db)
    stolp = tariffs["tariff_stolp_eur_per_kwh"]
    surcharge = tariffs["tariff_dynamic_surcharge_eur_per_kwh"]

    scope = None
    if user.role == "participant" or participant_id is not None:
        scope = participant_scope(user, participant_id)
    community = query_builder.community_savings(db, start, end, surcharge)
    participant = (_savings(query_builder.participant_savings(db, start, end, scope, surcharge), stolp)
                   if scope else None)
    return SavingsResponse(
        tariffs=Tariffs(stolp_eur_per_kwh=stolp, dynamic_surcharge_eur_per_kwh=surcharge),
        participant=participant,
        community=_savings(community, stolp),
        quarters_without_price=community["quarters_without_price"],
    )
