from decimal import Decimal



def money(value):
    return Decimal(str(value)).quantize(Decimal("0.01"))
