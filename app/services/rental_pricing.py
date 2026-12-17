from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

MONEY = Decimal("0.01")
ZERO = Decimal("0.00")


def money(value):
    if not isinstance(value, Decimal):
        value = Decimal(str(value))
    return value.quantize(MONEY, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class RateCard:
    daily: Decimal
    weekly: Decimal | None = None
    monthly: Decimal | None = None

    def __post_init__(self):
        object.__setattr__(self, "daily", money(self.daily))
        object.__setattr__(self, "weekly", money(self.weekly) if self.weekly is not None else None)
        object.__setattr__(self, "monthly", money(self.monthly) if self.monthly is not None else None)


def _tier_cost(days: int, rate: Decimal, tier_days: int) -> Decimal:
    units = (days + tier_days - 1) // tier_days
    return money(Decimal(units) * rate)


def choose_best_rental_charge(days: int, rates: RateCard) -> Decimal:
    """Return cheapest charge for the given rental duration.

    Uses day/week/month tiers when available. For durations not exactly on a
    tier boundary, also considers mixed combos (e.g. 1 month + 3 days).
    """
    if days <= 0:
        raise ValueError("days must be positive")
    candidates = [money(Decimal(days) * rates.daily)]
    if rates.weekly is not None:
        candidates.append(_tier_cost(days, rates.weekly, 7))
        # mixed: whole weeks + remaining days
        weeks = days // 7
        rem = days % 7
        if weeks > 0 and rem > 0:
            candidates.append(money(Decimal(weeks) * rates.weekly + Decimal(rem) * rates.daily))
    if rates.monthly is not None:
        candidates.append(_tier_cost(days, rates.monthly, 30))
        months = days // 30
        rem = days % 30
        if months > 0 and rem > 0:
            # remainder can itself be optimized by week/day
            rem_charge = choose_best_rental_charge(rem, RateCard(rates.daily, rates.weekly, None))
            candidates.append(money(Decimal(months) * rates.monthly + rem_charge))
    return min(candidates)


def calculate_late_fee(late_days: int, daily_rate: Decimal, quantity: int = 1) -> Decimal:
    if late_days < 0:
        raise ValueError("late_days cannot be negative")
    if quantity <= 0:
        raise ValueError("quantity must be positive")
    if late_days == 0:
        return ZERO
    return money(Decimal(late_days) * money(daily_rate) * Decimal(quantity))


def calculate_rental_total(
    *,
    rental_days: int,
    rates: RateCard,
    quantity: int = 1,
    late_days: int = 0,
    damage_fee: Decimal = ZERO,
    deposit: Decimal = ZERO,
) -> dict:
    """Calculate rental charges. Deposit is deducted (not refunded beyond charges)."""
    if quantity <= 0:
        raise ValueError("quantity must be positive")
    rental_subtotal = money(choose_best_rental_charge(rental_days, rates) * Decimal(quantity))
    late_fee = calculate_late_fee(late_days, rates.daily, quantity)
    damage_fee = money(damage_fee)
    deposit = money(deposit)
    gross = money(rental_subtotal + late_fee + damage_fee)
    deposit_applied = min(deposit, gross)
    total_due = money(gross - deposit_applied)
    deposit_refund = money(deposit - deposit_applied)
    return {
        "rental_subtotal": rental_subtotal,
        "late_fee": late_fee,
        "damage_fee": damage_fee,
        "gross": gross,
        "deposit": deposit,
        "deposit_applied": deposit_applied,
        "deposit_refund": deposit_refund,
        "total_due": total_due,
    }
