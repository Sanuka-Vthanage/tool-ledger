import importlib.util
import sys
from decimal import Decimal
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("rental_pricing", ROOT / "app" / "services" / "rental_pricing.py")
mod = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = mod
spec.loader.exec_module(mod)

RateCard = mod.RateCard
calculate_late_fee = mod.calculate_late_fee
calculate_rental_total = mod.calculate_rental_total
choose_best_rental_charge = mod.choose_best_rental_charge

def D(v):
    return Decimal(str(v))

def test_daily_only_charge():
    rates = RateCard(daily=D("10.00"))
    assert choose_best_rental_charge(3, rates) == D("30.00")

def test_weekly_tier_used_when_cheaper():
    rates = RateCard(daily=D("20.00"), weekly=D("100.00"))
    assert choose_best_rental_charge(7, rates) == D("100.00")

def test_monthly_tier_used_when_cheaper():
    rates = RateCard(daily=D("20.00"), weekly=D("100.00"), monthly=D("300.00"))
    assert choose_best_rental_charge(30, rates) == D("300.00")

def test_mixed_week_and_days():
    rates = RateCard(daily=D("20.00"), weekly=D("100.00"))
    assert choose_best_rental_charge(10, rates) == D("160.00")

def test_mixed_month_week_day_combo():
    rates = RateCard(daily=D("20.00"), weekly=D("100.00"), monthly=D("300.00"))
    # 45 days: 1 month (30) + 2 weeks (14) + 1 day = 300 + 100 + 100 + 20 = 520
    assert choose_best_rental_charge(45, rates) == D("520.00")

def test_late_fee():
    assert calculate_late_fee(2, D("15.00"), quantity=2) == D("60.00")

def test_late_fee_zero_days():
    assert calculate_late_fee(0, D("15.00"), quantity=1) == D("0.00")

def test_total_with_damage_and_deposit_deduction():
    rates = RateCard(daily=D("50.00"))
    result = calculate_rental_total(
        rental_days=2, rates=rates, quantity=1, late_days=1, damage_fee=D("25.00"), deposit=D("50.00"),
    )
    assert result["rental_subtotal"] == D("100.00")
    assert result["late_fee"] == D("50.00")
    assert result["damage_fee"] == D("25.00")
    assert result["gross"] == D("175.00")
    assert result["deposit_applied"] == D("50.00")
    assert result["total_due"] == D("125.00")
    assert result["deposit_refund"] == D("0.00")

def test_deposit_larger_than_charges_refunds_difference():
    rates = RateCard(daily=D("10.00"))
    result = calculate_rental_total(
        rental_days=1, rates=rates, quantity=1, late_days=0, damage_fee=D("0.00"), deposit=D("50.00")
    )
    assert result["gross"] == D("10.00")
    assert result["deposit_applied"] == D("10.00")
    assert result["total_due"] == D("0.00")
    assert result["deposit_refund"] == D("40.00")

def test_quantity_multiplies_rent_and_late():
    rates = RateCard(daily=D("10.00"))
    result = calculate_rental_total(rental_days=3, rates=rates, quantity=2, late_days=1, deposit=D("0.00"))
    assert result["rental_subtotal"] == D("60.00")
    assert result["late_fee"] == D("20.00")
    assert result["total_due"] == D("80.00")

def test_invalid_days():
    rates = RateCard(daily=D("10.00"))
    with pytest.raises(ValueError):
        choose_best_rental_charge(0, rates)

def test_money_rounding():
    rates = RateCard(daily=D("10.01"))
    result = calculate_rental_total(rental_days=3, rates=rates, quantity=1)
    assert result["rental_subtotal"] == D("30.03")
    assert str(result["rental_subtotal"]) == "30.03"
