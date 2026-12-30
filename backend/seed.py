"""Fills an empty local database with eight weeks of made-up shop activity: `make seed`.

Everything goes through the app's own services, with their clock moved into the past, so stock, balances, deposits and
invoice numbers are what the app itself would have produced.
"""

import random
import sys
from datetime import datetime, time, timedelta, timezone

from dotenv import find_dotenv, load_dotenv

load_dotenv(find_dotenv())

from app import create_app  # noqa: E402
from app.extensions import db  # noqa: E402
from app.models.customer import Customer  # noqa: E402
from app.models.item import Item  # noqa: E402
from app.models.rental import Rental  # noqa: E402
from app.models.sale import Sale  # noqa: E402
from app.models.user import User  # noqa: E402
from app.services.customers import create_customer  # noqa: E402
from app.services.inventory import adjust_stock, create_item, update_item  # noqa: E402
from app.services.invoices import COLOMBO  # noqa: E402
from app.services.rentals import create_rental, record_activity, void_payment  # noqa: E402
from app.services.sales import create_sale, get_sale_balance, record_sale_payment  # noqa: E402
from app.services.users import create_user  # noqa: E402

PASSWORD = "demo-pass-1"  # Only ever used on a database on this PC; see check().
ADMIN = "demo-admin"
STAFF = [
    ("demo-cashier", "Dilani Fernando", "cashier"),
    ("demo-rentals", "Kasun Silva", "rental_clerk"),
    ("demo-stock", "Ruwan Jayasuriya", "storekeeper"),
]

# sku, name, sale price, day, week, month, deposit, opening stock (0 as a rate: not for rent; 0 as a price: not for sale)
ITEMS = [
    ("RH-01", "Rotary hammer drill", 0, 1500, 8000, 26000, 5000, 6),
    ("AG-01", "Angle grinder 230mm", 0, 900, 5000, 16000, 3000, 8),
    ("CM-01", "Concrete mixer 350L", 0, 4500, 25000, 85000, 20000, 3),
    ("PC-01", "Plate compactor", 0, 5000, 28000, 95000, 25000, 2),
    ("GN-01", "Generator 5kVA", 0, 6000, 34000, 115000, 30000, 2),
    ("BR-01", "Demolition breaker", 0, 3500, 19000, 65000, 15000, 3),
    ("SC-01", "Scaffolding set", 0, 350, 1900, 6000, 2000, 40),
    ("WP-01", "Water pump 2in", 48500, 1800, 9500, 32000, 8000, 4),
    ("LD-01", "Extension ladder 6m", 32500, 700, 3800, 12000, 3000, 5),
    ("CD-09", "Cutting disc 230mm", 650, 0, 0, 0, 0, 220),
    ("DB-12", "SDS drill bit 12mm", 890, 0, 0, 0, 0, 160),
    ("CB-50", "Cement 50kg", 2350, 0, 0, 0, 0, 420),
    ("NL-03", "Wire nails 3in (1kg)", 620, 0, 0, 0, 0, 260),
    ("PT-04", "Emulsion paint white 4L", 5900, 0, 0, 0, 0, 70),
    ("GL-01", "Work gloves (pair)", 480, 0, 0, 0, 0, 150),
    ("SG-01", "Safety goggles", 950, 0, 0, 0, 0, 60),
    ("PV-20", "PVC pipe 1/2in (4m)", 780, 0, 0, 0, 0, 190),
    ("TP-05", "Measuring tape 5m", 1250, 0, 0, 0, 0, 40),
]

# The numbers use an unassigned range, so the Call and WhatsApp buttons cannot reach a real person.
CUSTOMERS = {
    "nimal": {"title": "Mr.", "name": "Nimal Perera", "phone": "0700000001", "whatsapp": "0700000001", "site_address": "Site 4, Galle Road, Dehiwala"},
    "chathura": {"title": "Eng.", "name": "Chathura Bandara", "phone": "0700000002", "company_name": "Bandara Constructions", "company_address": "18 Kandy Road, Kadawatha", "site_address": "Lot 7, Ragama"},
    "fathima": {"title": "Mrs.", "name": "Fathima Rizwan", "phone": "0700000003", "whatsapp": "0700000003", "address": "42 Hill Street, Kandy"},
    "lanka": {"company_name": "Lanka Builders (Pvt) Ltd", "phone": "0700000004", "whatsapp": "0700000004", "company_address": "5 Station Road, Nugegoda", "site_address": "Block C, Malabe", "notes": "Pays at the end of the month."},
    "suresh": {"title": "Mr.", "name": "Suresh Kumar", "phone": "0700000005", "id_number": "DEMO-ID-005", "address": "9 Main Street, Negombo"},
    "ishara": {"title": "Ms.", "name": "Ishara Wijesinghe", "phone": "0700000006", "site_address": "House plan 12, Panadura"},
    "green": {"company_name": "Green Leaf Landscaping", "name": "Tharindu Alwis", "phone": "0700000007", "whatsapp": "0700000007"},
    "roshan": {"title": "Mr.", "name": "Roshan de Mel", "phone": "0700000008", "notes": "Ask for the ID card before renting."},
    "priya": {"title": "Dr.", "name": "Priya Selvarajah", "phone": "0700000009", "address": "77 Lake Drive, Batticaloa"},
    "phone": {"phone": "0700000010"},
}

# customer, items, taken (days ago), due (days after taking, or None), deposit, goods, then the steps:
# (days ago, {sku: (quantity, condition, damage charge)}, payment). Payment "full" pays the whole bill, 0 uses the deposit only.
RENTALS = [
    ("nimal", {"RH-01": 1}, 52, 3, 5000, {"DB-12": 2}, [(49, {"RH-01": (1, "ok", 0)}, "full")]),
    ("lanka", {"SC-01": 12, "CM-01": 1}, 48, 14, 40000, {}, [(35, {"SC-01": (12, "ok", 0), "CM-01": (1, "ok", 0)}, 0)]),
    ("suresh", {"AG-01": 1}, 40, 2, 3000, {"CD-09": 3}, [(38, {"AG-01": (1, "damaged", 1800)}, "full")]),
    ("green", {"PC-01": 1}, 33, 2, 25000, {}, [(31, {"PC-01": (1, "ok", 0)}, 0)]),
    ("ishara", {"LD-01": 1}, 27, 7, 3000, {}, [(20, {"LD-01": (1, "lost", None)}, 20000)]),
    ("priya", {"WP-01": 1}, 18, 4, 8000, {}, [(14, {"WP-01": (1, "ok", 0)}, "full")]),
    # Returned but not paid in full.
    ("roshan", {"BR-01": 1}, 12, 3, 0, {"GL-01": 2}, [(9, {"BR-01": (1, "ok", 0)}, 4000)]),
    ("fathima", {"AG-01": 2}, 8, 3, 3000, {}, [(5, {"AG-01": (2, "ok", 0)}, 0)]),
    # Overdue.
    ("chathura", {"GN-01": 1, "BR-01": 1}, 20, 9, 30000, {}, []),
    ("suresh", {"RH-01": 2}, 10, 6, 10000, {"DB-12": 4}, []),
    ("nimal", {"LD-01": 1}, 4, 3, 0, {}, []),
    # Partly returned.
    ("lanka", {"SC-01": 20}, 15, 30, 25000, {}, [(6, {"SC-01": (8, "ok", 0)}, 0)]),
    # Out and on time.
    ("green", {"CM-01": 1}, 2, 7, 20000, {"CB-50": 5}, []),
    ("ishara", {"WP-01": 1, "RH-01": 1}, 1, 5, 13000, {}, []),
    ("phone", {"AG-01": 1}, 1, None, 3000, {}, []),
]

# customer, items, days ago, discount, payments as (days ago, share of the bill)
CREDIT_SALES = [
    ("lanka", {"CB-50": 60, "NL-03": 5}, 41, 1500, [(30, 0.5), (12, 1)]),
    ("chathura", {"CB-50": 40, "PV-20": 15}, 25, 0, [(10, 0.4)]),
    ("lanka", {"PT-04": 8, "TP-05": 2}, 13, 500, []),
    ("green", {"GL-01": 10, "PV-20": 12}, 3, 0, [(1, 0.5)]),
]


class Clock(datetime):
    """Stands in for `datetime` inside the app while the past is being written."""

    current = datetime.now(timezone.utc)

    @classmethod
    def now(cls, tz=None):
        return cls.current.astimezone(tz) if tz else cls.current.replace(tzinfo=None)


def move_app_clock():
    for name, module in list(sys.modules.items()):
        if name.startswith("app.") and getattr(module, "datetime", None) is datetime:
            module.datetime = Clock


def check(app):
    """Refuses anything but an empty database on this PC, so it can never mix with real records."""
    if app.config["PRODUCTION"] or db.engine.url.host not in ("localhost", "127.0.0.1"):
        return "Mock data is only for the development database on this PC."
    if any(db.session.query(model.id).first() for model in (Customer, Item, Sale, Rental)):
        return "The database already has records, so nothing was added."
    if User.query.filter(User.username.in_([ADMIN, *(name for name, _, _ in STAFF)])).first():
        return "The demo accounts already exist, so nothing was added."
    return None


def seed():
    rng = random.Random(7)
    real_now = datetime.now(timezone.utc)
    today = real_now.astimezone(COLOMBO).date()

    def moment(days_ago, hour, minute=0):
        at = datetime.combine(today - timedelta(days=days_ago), time(hour, minute), COLOMBO).astimezone(timezone.utc)
        return min(at, real_now - timedelta(minutes=5))

    first_owner = User.query.filter_by(role=User.ROLE_OWNER, active=True).order_by(User.id).first()
    move_app_clock()

    Clock.current = moment(60, 8)
    owner = create_user(
        username=ADMIN, full_name="Demo Admin", role=User.ROLE_OWNER, password=PASSWORD,
        created_by_id=first_owner.id if first_owner else None,
    ).id
    staff = {role: create_user(username=u, full_name=n, role=role, password=PASSWORD, created_by_id=owner).id for u, n, role in STAFF}
    cashier, clerk, keeper = staff["cashier"], staff["rental_clerk"], staff["storekeeper"]
    items = {}
    for sku, name, price, day, week, month, deposit, stock in ITEMS:
        items[sku] = create_item(
            sku=sku, name=name, sale_price=price, rent_daily_rate=day, rent_weekly_rate=week or None, rent_monthly_rate=month or None,
            deposit_amount=deposit, stock_on_hand=stock, can_sell=price > 0, can_rent=day > 0, created_by_id=keeper,
        )[0].id
    people = {key: create_customer(**fields)[0].id for key, fields in CUSTOMERS.items()}

    # Every step is queued with its time and run in order, so stock and invoice numbers move as they would in the shop.
    steps = []

    def at(when, action):
        steps.append((when, len(steps), action))

    def lines(wanted):
        return [{"item_id": items[sku], "quantity": quantity} for sku, quantity in wanted.items()]

    def add_rental(customer, tools, taken, due, deposit, goods, events):
        made = {}
        start = moment(taken, 9, rng.randrange(60))

        def begin():
            made["id"] = create_rental(
                customer_id=people[customer], items=lines(tools), rented_out_at=start,
                due_at=start + timedelta(days=due) if due else None, created_by_id=clerk,
                site_address=CUSTOMERS[customer].get("site_address"), deposit_amount=deposit or None, sale_lines=lines(goods) or None,
            ).id

        def finish(returned, payment):
            rental = db.session.get(Rental, made["id"])
            by_item = {line.item_id: line.id for line in rental.items}
            back = [
                {"rental_item_id": by_item[items[sku]], "qty": quantity, "condition": condition, "damage_charge": damage}
                for sku, (quantity, condition, damage) in returned.items()
            ]
            record_activity(rental, back, Clock.now(timezone.utc), amount=None if payment == "full" else payment, method=rng.choice(["cash", "card"]), created_by_id=clerk)

        at(start, begin)
        for days_ago, returned, payment in events:
            # Earlier in the day than it went out, so three days later counts as three days.
            at(moment(days_ago, 8, 30), lambda returned=returned, payment=payment: finish(returned, payment))

    def add_credit_sale(customer, goods, days_ago, discount, payments):
        made = {}

        def begin():
            made["id"] = create_sale(
                customer_id=people[customer], items=lines(goods), payment_method="credit", discount=discount, created_by_id=cashier
            ).id

        def pay(share):
            balance = get_sale_balance(db.session.get(Sale, made["id"]))["balance"]
            record_sale_payment(sale_id=made["id"], amount=round(float(balance) * share, 2), method="bank", created_by_id=cashier)

        at(moment(days_ago, 11), begin)
        for paid_ago, share in payments:
            at(moment(paid_ago, 15), lambda share=share: pay(share))

    for rental in RENTALS:
        add_rental(*rental)
    for sale in CREDIT_SALES:
        add_credit_sale(*sale)

    # Counter sales on most days.
    basket = {"CD-09": 5, "DB-12": 3, "CB-50": 6, "NL-03": 4, "PT-04": 2, "GL-01": 3, "SG-01": 2, "PV-20": 5, "TP-05": 1}
    for days_ago in range(55, -1, -1):
        for hour in sorted(rng.sample([9, 10, 12, 14, 16, 17], rng.choice([0, 1, 1, 2]) if days_ago > 2 else 2)):
            goods = {sku: rng.randint(1, basket[sku]) for sku in rng.sample(sorted(basket), rng.randint(1, 3))}
            buyer = people[rng.choice(sorted(CUSTOMERS))] if rng.random() < 0.3 else None
            method = rng.choice(["cash", "cash", "cash", "card", "bank"])
            at(
                moment(days_ago, hour, rng.randrange(60)),
                lambda goods=goods, buyer=buyer, method=method: create_sale(customer_id=buyer, items=lines(goods), payment_method=method, created_by_id=cashier),
            )

    def adjust(sku, change, note):
        adjust_stock(item_id=items[sku], quantity_delta=change, department="sales", created_by_id=keeper, note=note)

    at(moment(22, 10), lambda: adjust("CB-50", 150, "Delivery from supplier"))
    at(moment(7, 10), lambda: adjust("SG-01", -2, "Broken on the shelf"))

    def void_a_payment():
        sale = create_sale(customer_id=people["fathima"], items=lines({"PT-04": 1}), payment_method="card", created_by_id=cashier)
        void_payment(sale.payments[0].id, reason="Card was declined", created_by_id=owner)

    at(moment(6, 13), void_a_payment)

    for when, _, action in sorted(steps, key=lambda step: step[:2]):
        Clock.current = when
        action()

    # One item that is used up and one that is no longer kept.
    Clock.current = real_now
    goggles = db.session.get(Item, items["SG-01"])
    if goggles.stock_on_hand:
        adjust("SG-01", -goggles.stock_on_hand, "Stock count: none left")
    old = create_item(sku="OLD-1", name="Hand saw (discontinued)", sale_price=1100, stock_on_hand=2, can_rent=False, created_by_id=keeper)[0]
    keep = ("sku", "name", "description", "sale_price", "rent_daily_rate", "rent_weekly_rate", "rent_monthly_rate", "deposit_amount", "can_sell", "can_rent")
    update_item(old.id, **{field: getattr(old, field) for field in keep}, active=False)


if __name__ == "__main__":
    app = create_app()
    with app.app_context():
        problem = check(app)
        if problem:
            sys.exit(problem)
        seed()
        print(f"Added {Item.query.count()} items, {Customer.query.count()} customers, {Sale.query.count()} sales and {Rental.query.count()} rentals.")
        print(f"Demo accounts: {', '.join([ADMIN, *(name for name, _, _ in STAFF)])} (password: {PASSWORD})")
