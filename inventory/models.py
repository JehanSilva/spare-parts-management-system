from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone
from datetime import timedelta
import uuid

from .text import title_case_name

# Value and label are deliberately the same string so the picker in
# frontend/src/components/inspectionSchema.js can list these without a
# code-to-label map that would have to be kept in step.
FUEL_TYPE_CHOICES = [
    ('Petrol', 'Petrol'),
    ('Diesel', 'Diesel'),
    ('Hybrid', 'Hybrid'),
    ('Plug-in Hybrid', 'Plug-in Hybrid'),
    ('Electric', 'Electric'),
    ('Other', 'Other'),
]


class Supplier(models.Model):
    """
    Represents the company/person you buy parts from.
    """
    name = models.CharField(max_length=100)          # e.g., "AutoParts LK Distributors"
    contacts = models.JSONField(default=list, blank=True, null=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    # Which of the contacts' numbers to call by default. Stored as the number
    # itself rather than an index, so reordering or renaming contacts doesn't
    # silently repoint it at someone else. Blank = fall back to the first number.
    primary_phone = models.CharField(max_length=30, blank=True)
    # Where to send payment. All optional — plenty of suppliers are paid in cash,
    # and the ones already on file predate these fields.
    bank_name = models.CharField(max_length=100, blank=True)
    bank_branch = models.CharField(max_length=100, blank=True)
    bank_account_number = models.CharField(max_length=50, blank=True)
    bank_account_name = models.CharField(max_length=100, blank=True, help_text="Name the account is held under")

    def __str__(self):
        return self.name

class Vehicle(models.Model):
    make = models.CharField(max_length=50)
    model = models.CharField(max_length=50)
    year = models.PositiveIntegerField(null=True, blank=True)

    class Meta:
        unique_together = ('make', 'model', 'year')

    def __str__(self):
        return f"{self.make} {self.model} ({self.year or 'Unknown'})"

class InterchangeGroup(models.Model):
    """
    A set of parts that can stand in for one another (e.g. the same OEM item
    from different brands). Every part in the group is an alternative for
    every other one, so linking A to B also makes A an alternative for
    everything already linked to B. Managed by the link/unlink endpoints;
    a group never keeps fewer than two parts.
    """
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Interchange group #{self.pk}"


class Part(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    part_number = models.CharField(max_length=50, unique=True)
    
    brand = models.CharField(max_length=50, blank=True, help_text="e.g., Toyota Genuine, Bosch, K&N")
    supplier = models.ForeignKey(Supplier, on_delete=models.SET_NULL, null=True, related_name='parts')
    
    description = models.TextField(blank=True)
    buy_price = models.DecimalField(max_digits=10, decimal_places=2)
    sell_price = models.DecimalField(max_digits=10, decimal_places=2)
    # Lowest price this part may be sold at. The POS turns it into a per-unit
    # discount cap (sell_price - min_sell_price) so the cashier doesn't have to
    # remember how far they can go on each part. Blank = no limit.
    min_sell_price = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True,
        help_text="Lowest price this part may be sold at. Leave blank for no discount limit."
    )
    stock_qty = models.PositiveIntegerField(default=0)
    min_stock_level = models.PositiveIntegerField(default=5)
    rack_location = models.CharField(max_length=50, blank=True)
    image = models.ImageField(upload_to='parts/', blank=True, null=True)
    
    compatible_vehicles = models.ManyToManyField(Vehicle, related_name='compatible_parts', blank=True)

    # Interchangeable parts (not vehicle fitment — see compatible_vehicles).
    interchange_group = models.ForeignKey(
        InterchangeGroup, on_delete=models.SET_NULL, null=True, blank=True, related_name='parts'
    )

    def save(self, *args, **kwargs):
        # Every write path — the Add/Edit form, Excel import, conflict
        # resolution — comes through here, so names stay in one consistent case.
        self.name = title_case_name(self.name)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.brand})"

class Customer(models.Model):
    """
    Represents a real-world customer who brings their vehicle in for service.
    A customer can have multiple registered vehicles (CustomerVehicle).
    """
    # Kept apart from the name so it never lands in the middle of a search for
    # "silva", and so initials/sorting stay on the real name.
    name_prefix = models.CharField(max_length=20, blank=True, help_text="Honorific shown before the name, e.g. Mr., Dr., Ven.")
    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=20, blank=True)
    email = models.EmailField(blank=True)
    address = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    # Money paid beyond what they owed, kept to settle their next bills.
    advance_balance = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    @property
    def display_name(self):
        """The name as it should be shown and printed, e.g. "Mr. Jehan Silva"."""
        return f"{self.name_prefix} {self.name}".strip()

    def __str__(self):
        return self.display_name


class CustomerVehicle(models.Model):
    """
    A specific registered vehicle (by plate number) — independent master data.
    Optionally linked to a Customer; deleting the customer unlinks rather
    than deletes the vehicle (on_delete=SET_NULL), so vehicle history is
    preserved. This is NOT the Vehicle make/model catalog used for parts
    compatibility.
    """
    customer = models.ForeignKey(Customer, on_delete=models.SET_NULL, null=True, blank=True, related_name='vehicles')
    vehicle_number = models.CharField(max_length=20, unique=True, help_text="Vehicle registration plate number")
    make = models.CharField(max_length=50, blank=True, help_text="e.g., Toyota")
    model = models.CharField(max_length=50, blank=True, help_text="e.g., Corolla")
    year = models.PositiveIntegerField(null=True, blank=True)
    color = models.CharField(max_length=50, blank=True, help_text="e.g., Pearl White")
    # Attributes of the vehicle itself rather than of any one job, so they live
    # here and an inspection can both read them back and fill them in.
    chassis_number = models.CharField(max_length=40, blank=True)
    fuel_type = models.CharField(max_length=20, blank=True, choices=FUEL_TYPE_CHOICES)
    current_mileage = models.PositiveIntegerField(null=True, blank=True, help_text="Current odometer reading in km")
    # When current_mileage was last actually read, which is NOT updated_at —
    # that moves whenever any field changes (colour, notes, customer link).
    # Bills quote the last known reading, so they have to be able to say how
    # old it is.
    mileage_updated_at = models.DateTimeField(null=True, blank=True, help_text="When current_mileage was last recorded")
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # Remember what was loaded so save() can tell a real mileage change
        # from a save that merely touched other fields.
        self._loaded_mileage = self.current_mileage

    def save(self, *args, **kwargs):
        from django.utils import timezone
        # Stamp the reading whenever it actually changes — including the first
        # one, set when the vehicle is registered — but never on a save that
        # only touched other fields.
        mileage_changed = self._state.adding or self.current_mileage != self._loaded_mileage
        if self.current_mileage is not None and mileage_changed:
            self.mileage_updated_at = timezone.now()
        super().save(*args, **kwargs)
        self._loaded_mileage = self.current_mileage

    def __str__(self):
        return f"{self.vehicle_number} ({self.customer.name if self.customer else 'Unlinked'})"



class Sale(models.Model):
    STATUS_CHOICES = [
        ('COMPLETED', 'Completed'),
        ('CANCELLED', 'Cancelled'),
    ]
    PAYMENT_STATUS_CHOICES = [
        ('PAID', 'Paid'),
        ('PARTIAL', 'Partially Paid'),
        ('CREDIT', 'Credit (Pay Later)'),
    ]
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer = models.ForeignKey('Customer', on_delete=models.SET_NULL, null=True, blank=True, related_name='sales')
    customer_name = models.CharField(max_length=100)
    vehicle_number = models.CharField(max_length=20, blank=True, null=True, help_text="Optional vehicle reg number")
    # Defaults to now, but writable: a job done last week and only billed today
    # has to be recorded on the day it happened, or the daily report and the
    # invoice the customer holds disagree. auto_now_add would make the column
    # unwritable, so the "now" is a default instead. See create_sale/update_sale,
    # which are the only places allowed to set it, and never to a future date.
    created_at = models.DateTimeField(default=timezone.now)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='COMPLETED')
    cancel_reason = models.TextField(blank=True, null=True, help_text="Reason why this sale was cancelled")
    payment_status = models.CharField(max_length=10, choices=PAYMENT_STATUS_CHOICES, default='PAID')
    amount_paid = models.DecimalField(max_digits=12, decimal_places=2, default=0.00, help_text="Amount actually received at time of sale. Equals total_amount unless payment_status is PARTIAL or CREDIT.")
    credit_note = models.TextField(blank=True, null=True, help_text="Note about the credit/partial sale, e.g. when the customer will pay the balance")
    credit_settled_at = models.DateTimeField(null=True, blank=True, help_text="When this credit/partial sale's balance was marked as received")
    mileage = models.PositiveIntegerField(null=True, blank=True, help_text="Vehicle's odometer reading at the time of this job, if known")
    notes = models.TextField(blank=True, help_text="Notes about the repair/job performed")

    # How the money taken at checkout (amount_paid) was paid. Blank on a full
    # credit sale (nothing taken) and on sales from before this was recorded.
    PAYMENT_METHOD_CHOICES = [
        ('CASH', 'Cash'),
        ('CARD', 'Card'),
        ('BANK_TRANSFER', 'Bank Transfer'),
        ('CHEQUE', 'Cheque'),
    ]
    payment_method = models.CharField(max_length=15, choices=PAYMENT_METHOD_CHOICES, blank=True, default='')
    payment_reference = models.CharField(max_length=100, blank=True, default='', help_text="Card approval code / bank transfer reference, if noted")
    cheque_number = models.CharField(max_length=30, blank=True, default='')
    cheque_bank = models.CharField(max_length=100, blank=True, default='', help_text="Bank (and branch) the customer's cheque is drawn on")
    cheque_date = models.DateField(null=True, blank=True, help_text="Date written on the customer's cheque")
    # What's been written off the balance without money coming in (a dispute
    # settled for less, an uncollectible debt). amount_paid stays cash only.
    # The running total of this sale's WRITE_OFF SalePayment rows.
    written_off = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    @property
    def balance_due(self):
        """Still owed: the total, less money received and amounts written off."""
        from decimal import Decimal
        due = Decimal(str(self.total_amount or 0)) - Decimal(str(self.amount_paid or 0)) - Decimal(str(self.written_off or 0))
        return max(due, Decimal('0'))

    def __str__(self):
        return f"Sale {str(self.id)[:8]} - {self.customer_name} ({self.status})"

class SalePayment(models.Model):
    """
    Money received against a credit / part-paid sale after checkout (Mark as
    Received in Sales History), with how it was paid — or, with kind
    WRITE_OFF, an amount taken off the balance with no money received (see
    Sale.written_off). What was taken at checkout itself stays on the Sale.
    """
    KIND_PAYMENT = 'PAYMENT'
    KIND_WRITE_OFF = 'WRITE_OFF'
    KIND_CHOICES = [(KIND_PAYMENT, 'Payment'), (KIND_WRITE_OFF, 'Written off')]
    WRITE_OFF_REASONS = [
        ('DISPUTE', 'Dispute'),
        ('BAD_DEBT', 'Uncollectible (bad debt)'),
        ('GOODWILL', 'Goodwill'),
        ('OTHER', 'Other'),
    ]
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='payments')
    # Part of a lump sum paid over several bills; from_advance when it was
    # paid out of the customer's advance rather than new money.
    customer_payment = models.ForeignKey('CustomerPayment', on_delete=models.SET_NULL, null=True, blank=True, related_name='sale_payments')
    from_advance = models.BooleanField(default=False)
    kind = models.CharField(max_length=10, choices=KIND_CHOICES, default=KIND_PAYMENT)
    reason = models.CharField(max_length=10, choices=WRITE_OFF_REASONS, blank=True, default='')
    note = models.TextField(blank=True, default='')
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    received_at = models.DateTimeField(default=timezone.now)
    payment_method = models.CharField(max_length=15, choices=Sale.PAYMENT_METHOD_CHOICES, blank=True, default='')
    payment_reference = models.CharField(max_length=100, blank=True, default='')
    cheque_number = models.CharField(max_length=30, blank=True, default='')
    cheque_bank = models.CharField(max_length=100, blank=True, default='')
    cheque_date = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ['received_at']

    def __str__(self):
        return f"{self.amount} on sale {str(self.sale_id)[:8]} ({self.payment_method or 'unrecorded'})"


class CustomerPayment(models.Model):
    """
    One lump sum a customer paid towards several bills at once (Customers →
    Settle bills). It's spread over their open credit / part-paid sales,
    oldest first, as SalePayment rows linked back here; anything beyond what
    they owed goes to Customer.advance_balance. With use of an existing
    advance, advance_used is spent first.
    """
    # Kept (unlinked) if the customer is deleted: the bills it paid stay paid.
    customer = models.ForeignKey(Customer, on_delete=models.SET_NULL, null=True, blank=True, related_name='lump_payments')
    amount = models.DecimalField(max_digits=12, decimal_places=2, help_text="Money received now")
    advance_used = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    applied = models.DecimalField(max_digits=12, decimal_places=2, default=0, help_text="Put against bills")
    advance_added = models.DecimalField(max_digits=12, decimal_places=2, default=0, help_text="Kept as advance")
    received_at = models.DateTimeField(default=timezone.now)
    payment_method = models.CharField(max_length=15, choices=Sale.PAYMENT_METHOD_CHOICES, blank=True, default='')
    payment_reference = models.CharField(max_length=100, blank=True, default='')
    cheque_number = models.CharField(max_length=30, blank=True, default='')
    cheque_bank = models.CharField(max_length=100, blank=True, default='')
    cheque_date = models.DateField(null=True, blank=True)
    note = models.TextField(blank=True, default='')

    class Meta:
        ordering = ['-received_at']

    def __str__(self):
        return f"{self.amount} from {self.customer} on {self.received_at:%Y-%m-%d}"


class SaleItem(models.Model):
    ITEM_TYPE_CHOICES = [
        ('PART', 'Part'),
        ('LABOR', 'Labor'),
        # Bought in for one job and sold straight on — never stocked, so no
        # `part`. Counts as parts revenue/profit; cost is in unit_cost.
        ('OUTSIDE', 'Outside part'),
    ]
    sale = models.ForeignKey(Sale, on_delete=models.CASCADE, related_name='items')
    part = models.ForeignKey(Part, on_delete=models.PROTECT, null=True, blank=True)
    item_type = models.CharField(max_length=10, choices=ITEM_TYPE_CHOICES, default='PART')
    description = models.CharField(max_length=255, blank=True, help_text="Used for LABOR and OUTSIDE items, e.g. 'Brake pad replacement'")
    quantity = models.PositiveIntegerField(default=1)

    # SNAPSHOT: The standard price at the moment of sale
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)

    # The part's catalog price when it went into the cart. Only differs from
    # unit_price when the cashier raised the price for this one sale. Empty
    # for labor lines and for sales made before this was recorded.
    list_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    # SNAPSHOT: what one unit cost the shop when it was sold (the part's
    # buy_price at that moment). Profit reads this, so later changes to the
    # part's buy price don't rewrite old sales' profit. Labour lines hold what
    # the shop paid for the job (outside part, sublet work), 0 if nothing.
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    # NEW: The discount given just for this specific line item
    discount = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)

    # NEW: Calculated field: (unit_price - discount) * quantity
    total_price = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    warranty_period_months = models.PositiveIntegerField(default=0)

    def save(self, *args, **kwargs):
        # Auto-calculate total before saving
        # Logic: (Unit Price - Discount) * Quantity
        price = self.unit_price or 0
        disc = self.discount or 0
        qty = self.quantity or 1

        self.total_price = (price - disc) * qty

        # Snapshot the cost once, on first save, from whichever path created
        # the line (POS checkout, serializer, admin).
        if self.unit_cost is None:
            self.unit_cost = (self.part.buy_price or 0) if self.part_id else 0
        super().save(*args, **kwargs)

    @property
    def cost_price(self):
        """Unit cost for profit maths: the snapshot, falling back to the
        part's current buy price only if a row somehow has none."""
        if self.unit_cost is not None:
            return self.unit_cost
        return (self.part.buy_price or 0) if self.part_id else 0

    def __str__(self):
        return f"{self.part.name if self.part else self.description} (x{self.quantity})"

def normalize_repair_description(text):
    """
    Grouping key for repair/labour descriptions.

    Descriptions are typed free-hand at the POS, so "Bearing replacement",
    "bearing  replacement" and " BEARING REPLACEMENT " are all the same job and
    have to fall into one bucket before their prices can be compared.
    """
    return ' '.join((text or '').strip().lower().split())


# The four task groups an estimate is built from — mirrors ESTIMATE_SECTIONS in
# frontend/src/components/EstimateDocument.js.
ESTIMATE_SECTION_KEYS = ['removing', 'repair', 'paint', 'replacing']


def is_quotation_pending(row):
    """
    True for a line whose price isn't known yet — a replacing item the shop is
    still waiting on a supplier quotation for. Such a line carries no money, so
    it is left out of every total and printed as "pending" instead.
    """
    return bool(row.get('quotationPending') or row.get('quotation_pending'))


def estimate_rows(sections):
    """Every line of an estimate's section dict, skipping malformed entries."""
    for key in ESTIMATE_SECTION_KEYS:
        for row in (sections or {}).get(key) or []:
            if isinstance(row, dict):
                yield row


def has_pending_quotation(sections):
    """True if any line is still awaiting a supplier quotation."""
    return any(is_quotation_pending(row) for row in estimate_rows(sections))


def estimate_total(sections):
    """
    Grand total of an estimate's section dict. Mirrors rowTotal/estimateTotal in
    EstimateDocument.js: a line's total is its rate multiplied by hours (or
    quantity), and a blank/zero hours figure prices the line as a flat amount.
    Lines awaiting a quotation are excluded — see is_quotation_pending.
    """
    from decimal import Decimal, InvalidOperation

    def to_decimal(value):
        try:
            return Decimal(str(value).strip() or '0')
        except (InvalidOperation, AttributeError, TypeError):
            return Decimal('0')

    total = Decimal('0')
    for row in estimate_rows(sections):
        if is_quotation_pending(row):
            continue
        rate = to_decimal(row.get('rate'))
        units = to_decimal(row.get('hours'))
        total += rate * units if units > 0 else rate
    return total


class Estimate(models.Model):
    """
    A saved insurance-claim repair estimate, printed on the business's
    letterhead. Line items live in a JSON `sections` dict keyed by
    ESTIMATE_SECTION_KEYS, the same shape the estimate builder edits — the
    sections are fixed and nothing reports on individual lines, so there is no
    child table (see ActiveCart.items for the same trade-off).
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    estimate_number = models.CharField(max_length=20, unique=True, blank=True, help_text="Sequential reference, e.g. EST-0001")
    # SET_NULL, like CustomerVehicle.customer: removing a vehicle from the
    # registry must not destroy the estimates quoted against it.
    vehicle = models.ForeignKey(CustomerVehicle, on_delete=models.SET_NULL, null=True, blank=True, related_name='estimates')
    # Everything describing the claim is optional: an estimate is often written
    # for a walk-in with no insurer involved, or before the plate is known. The
    # printed document drops whatever is blank rather than leaving empty labels.
    vehicle_number = models.CharField(max_length=20, blank=True, help_text="Plate as printed; kept in sync with the linked vehicle")
    make_model = models.CharField(max_length=100, blank=True)
    # Free text so it can carry its unit ("45,000 km") as written on the claim.
    mileage = models.CharField(max_length=30, blank=True)
    first_registered_date = models.DateField(null=True, blank=True)
    # The registration certificate number — separate from the plate above.
    registration_number = models.CharField(max_length=50, blank=True)
    chassis_number = models.CharField(max_length=50, blank=True)
    insurance_company = models.CharField(max_length=150, blank=True)
    # Who the estimate is written to: the insurer's claims department, or a
    # customer paying for the repair themselves (not necessarily the owner).
    ADDRESSED_TO_CHOICES = [('INSURANCE', 'Insurance company'), ('CUSTOMER', 'Customer')]
    addressed_to = models.CharField(max_length=10, choices=ADDRESSED_TO_CHOICES, default='INSURANCE')
    client_name = models.CharField(max_length=100, blank=True)
    client_address = models.TextField(blank=True)
    date = models.DateField(null=True, blank=True)
    validity_days = models.PositiveIntegerField(default=30)
    # Whoever owns the vehicle. Copied onto the estimate rather than read
    # through the vehicle FK, so the document still prints what it was written
    # with after the registry entry is edited or the vehicle is removed.
    owner_name = models.CharField(max_length=100, blank=True)
    owner_phone = models.CharField(max_length=20, blank=True)
    owner_address = models.TextField(blank=True)
    # Free-text remarks printed under the total — a message to the insurer, a
    # request for an advance before work starts, and so on.
    notes = models.TextField(blank=True)
    # Print the shop's bank account under the note — only on the estimates that
    # ask for payment, so it's off unless chosen.
    show_bank_details = models.BooleanField(default=False)
    sections = models.JSONField(default=dict, blank=True)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    # A supplementary estimate: extra work found after `parent` was sent, on
    # its own sheet (none of the parent's lines) and numbered after it,
    # e.g. EST-0002-S1. Only one level deep — a supplementary has no
    # supplementaries of its own. PROTECT: a main estimate can't be deleted
    # while its supplementaries still exist.
    parent = models.ForeignKey(
        'self', on_delete=models.PROTECT, null=True, blank=True, related_name='supplementaries'
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date', '-created_at']

    @property
    def is_supplementary(self):
        return self.parent_id is not None

    def save(self, *args, **kwargs):
        # Always derived from the lines, never accepted from the client.
        self.total_amount = estimate_total(self.sections)
        super().save(*args, **kwargs)

    @property
    def has_pending_quotation(self):
        """
        True while a line is still awaiting a supplier quotation, which means
        total_amount covers only the priced work.
        """
        return has_pending_quotation(self.sections)

    def __str__(self):
        return f"{self.estimate_number or 'Estimate'} - {self.vehicle_number} ({self.insurance_company})"


class RepairService(models.Model):
    """
    A standard repair the shop offers at a known price.

    Seeded by promoting descriptions that have already been billed (the POS
    repair modal offers a "Save as service" button once a job has been priced),
    so the catalog grows out of real history rather than having to be filled in
    up front. Catalog entries are suggested in the POS even before they have
    ever been billed, and their price wins over the historical one.
    """
    name = models.CharField(max_length=255, help_text="e.g. 'Bearing replacement'")
    default_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    is_active = models.BooleanField(default=True, help_text="Retired services stop being suggested but keep their sale history")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        constraints = [
            # Case-insensitive, so "Bearing replacement" can't be added twice
            # under different capitalisation — the whole point is one price per job.
            models.UniqueConstraint(Lower('name'), name='repairservice_name_ci_unique'),
        ]

    def __str__(self):
        return f"{self.name} ({self.default_price})"


class ActiveCart(models.Model):
    id = models.CharField(max_length=50, primary_key=True) # Matches the frontend cart.id
    customer_name = models.CharField(max_length=100, blank=True, default='')
    vehicle_number = models.CharField(max_length=20, blank=True, default='')
    customer = models.ForeignKey('Customer', on_delete=models.SET_NULL, null=True, blank=True, related_name='active_carts')
    items = models.JSONField(default=list, blank=True)
    mileage = models.PositiveIntegerField(null=True, blank=True)
    notes = models.TextField(blank=True, default='')
    # A backdate picked in the Payment modal. Held per cart (not per POS
    # session) so it survives navigating away and switching repair tabs —
    # each job card bills on its own date. NULL = record the sale today.
    sale_date = models.DateField(null=True, blank=True)
    # The payment decision for this job card, held per cart for the same
    # reason sale_date is — each repair tab carries its own PAID / PARTIAL /
    # CREDIT choice across tab switches and reloads.
    payment_mode = models.CharField(max_length=10, default='PAID')
    # The "amount received now" exactly as typed. Kept as text, not Decimal,
    # so a half-typed value round-trips unchanged and the box doesn't
    # redisplay as "12.00"; the figure that counts is Sale.amount_paid,
    # written at checkout.
    partial_amount_paid = models.CharField(max_length=20, blank=True, default='')
    credit_note = models.TextField(blank=True, default='')
    # Set when the cart came from "Reverse & Redo": the id of the sale that was
    # reversed. Completing the cart re-creates the sale under that same id, so
    # its invoice number (the id's first 8 characters) doesn't change.
    original_sale_id = models.UUIDField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"Cart {self.id} - {self.customer_name or 'No Name'} ({self.vehicle_number or 'No Vehicle'})"

from django.utils import timezone

def default_working_days():
    return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

class Employee(models.Model):
    SALARY_TYPE_CHOICES = [
        ('DAILY', 'Daily Paid'),
        ('MONTHLY', 'Monthly Paid'),
    ]
    first_name = models.CharField(max_length=50)
    last_name = models.CharField(max_length=50)
    email = models.EmailField(blank=True, null=True)
    phone_numbers = models.JSONField(default=list, blank=True, null=True)
    address = models.TextField(blank=True, null=True)
    role = models.CharField(max_length=50, help_text="e.g., Mechanic, Cashier, Manager, Storekeeper")
    date_joined = models.DateField(default=timezone.localdate)
    salary_type = models.CharField(max_length=10, choices=SALARY_TYPE_CHOICES, default='DAILY')
    salary_rate = models.DecimalField(max_digits=10, decimal_places=2, default=0.00, help_text="Daily rate or Monthly salary depending on salary_type")
    working_days = models.JSONField(default=default_working_days, blank=True, null=True, help_text="List of working days of the week")
    # EPF/ETF: only registered employees have the 8% EPF deducted and the
    # employer's 12% EPF + 3% ETF worked out on their payroll.
    epf_registered = models.BooleanField(default=False)
    epf_number = models.CharField(max_length=30, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.first_name} {self.last_name} ({self.role})"

class Holiday(models.Model):
    TYPE_CHOICES = [
        ('POYA', 'Poya Day'),
        ('PUBLIC', 'Public Holiday'),
        ('MERCANTILE', 'Mercantile Holiday'),
        ('SHOP_CLOSED', 'Shop Closed'),
        ('OTHER', 'Other'),
    ]
    date = models.DateField(unique=True)
    name = models.CharField(max_length=100, blank=True)
    holiday_type = models.CharField(max_length=20, choices=TYPE_CHOICES, default='POYA')
    # Whether daily-paid staff get their day rate for this holiday. Monthly
    # staff are never cut for a holiday either way, and a holiday is never an
    # absence for anyone.
    is_paid = models.BooleanField(default=True)

    def __str__(self):
        return f"{self.date} - {self.name or 'Holiday'}"

class Attendance(models.Model):
    # How much of the day each status is worked; the rest is leave, paid or
    # unpaid per is_paid. Kept in step with inventory/payroll.py.
    STATUS_CHOICES = [
        ('PRESENT', 'Present'),
        ('HALF_DAY', 'Half Day'),
        ('SHORT_LEAVE', 'Short Leave'),
        ('ABSENT', 'Absent'),
    ]
    REASON_CHOICES = [
        ('SICK', 'Sick'),
        ('MEDICAL', 'Medical appointment'),
        ('PERSONAL', 'Personal matter'),
        ('FAMILY', 'Family matter'),
        ('FUNERAL', 'Funeral'),
        ('WEDDING', 'Wedding'),
        ('RELIGIOUS', 'Religious observance'),
        ('TRANSPORT', 'Transport problem'),
        ('WEATHER', 'Bad weather'),
        ('ANNUAL', 'Annual leave'),
        ('CASUAL', 'Casual leave'),
        ('NO_REASON', 'No reason given'),
        ('OTHER', 'Other'),
    ]
    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='attendances')
    date = models.DateField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PRESENT')
    # Leave details — only meaningful when status isn't PRESENT.
    leave_reason = models.CharField(max_length=20, choices=REASON_CHOICES, blank=True)
    informed = models.BooleanField(null=True, blank=True, help_text="Did they let you know beforehand?")
    is_paid = models.BooleanField(default=False, help_text="Is the leave part of the day paid?")
    check_in_time = models.TimeField(null=True, blank=True)
    check_out_time = models.TimeField(null=True, blank=True)
    notes = models.TextField(blank=True, null=True)
    # When leave was booked ahead of time (asked for before the day). Empty for
    # marks made on or after the day, and cleared if the day becomes PRESENT.
    booked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        unique_together = ('employee', 'date')

    def __str__(self):
        return f"{self.employee.first_name} - {self.date} - {self.status}"

class Payroll(models.Model):
    STATUS_CHOICES = [
        ('DRAFT', 'Draft'),
        ('PAID', 'Paid'),
    ]
    employee = models.ForeignKey(Employee, on_delete=models.CASCADE, related_name='payrolls')
    month = models.PositiveIntegerField() # 1-12
    year = models.PositiveIntegerField()
    # Legacy summary columns, still filled in for old screens/reports.
    days_present = models.DecimalField(max_digits=5, decimal_places=2, default=0.0)
    days_paid_leave = models.DecimalField(max_digits=5, decimal_places=2, default=0.0)
    days_absent = models.DecimalField(max_digits=5, decimal_places=2, default=0.0)
    base_salary = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)

    # Attendance breakdown (see inventory/payroll.py for the rules).
    scheduled_days = models.PositiveIntegerField(default=0, help_text="Working days in the month, excluding holidays")
    days_worked = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    paid_leave_days = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    unpaid_leave_days = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    holidays = models.PositiveIntegerField(default=0, help_text="Holidays that fell on their working days")
    paid_holidays = models.PositiveIntegerField(default=0)
    extra_days = models.DecimalField(max_digits=5, decimal_places=2, default=0, help_text="Worked on a holiday or day off")
    unmarked_days = models.PositiveIntegerField(default=0, help_text="Working days with no attendance marked (counted as present)")
    uninformed_absences = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    day_value = models.DecimalField(max_digits=10, decimal_places=2, default=0)

    # Money.
    earnings = models.DecimalField(max_digits=12, decimal_places=2, default=0, help_text="Attendance-based pay")
    allowances = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    advances = models.DecimalField(max_digits=10, decimal_places=2, default=0, help_text="Salary advances already given")
    deductions = models.DecimalField(max_digits=10, decimal_places=2, default=0.00)
    epf_employee = models.DecimalField(max_digits=10, decimal_places=2, default=0, help_text="8% deducted from the employee")
    epf_employer = models.DecimalField(max_digits=10, decimal_places=2, default=0, help_text="12% paid by the employer")
    etf_employer = models.DecimalField(max_digits=10, decimal_places=2, default=0, help_text="3% paid by the employer")
    net_salary = models.DecimalField(max_digits=12, decimal_places=2, default=0.00)
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default='DRAFT')
    paid_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('employee', 'month', 'year')

    def save(self, *args, **kwargs):
        from decimal import Decimal
        d = lambda v: Decimal(str(v or 0))
        self.net_salary = (
            d(self.earnings) + d(self.allowances)
            - d(self.advances) - d(self.deductions) - d(self.epf_employee)
        )
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.employee.first_name} - {self.year}/{self.month:02d} - {self.status}"


class RestockRecord(models.Model):
    """
    Records a single supplier's contribution to a restock event.
    A single 'Quick Restock' action can generate multiple RestockRecords
    (one per supplier entry). This is the source of truth for purchase history.
    """
    STATUS_ACTIVE = 'ACTIVE'
    STATUS_PARTIALLY_RETURNED = 'PARTIALLY_RETURNED'
    STATUS_FULLY_RETURNED = 'FULLY_RETURNED'
    STATUS_CHOICES = [
        (STATUS_ACTIVE, 'Active'),
        (STATUS_PARTIALLY_RETURNED, 'Partially Returned'),
        (STATUS_FULLY_RETURNED, 'Fully Returned'),
    ]

    part = models.ForeignKey(Part, on_delete=models.CASCADE, related_name='restock_records')
    supplier = models.ForeignKey(Supplier, on_delete=models.SET_NULL, null=True, blank=True, related_name='restock_records')
    quantity = models.PositiveIntegerField()
    buy_price = models.DecimalField(max_digits=10, decimal_places=2, help_text="Unit buy price from this supplier for this batch")
    # Defaults to now; Quick Restock can back-date it to the day stock actually arrived.
    restocked_at = models.DateTimeField(default=timezone.now)
    notes = models.TextField(blank=True)
    invoice_number = models.CharField(max_length=100, blank=True, default='')

    # Return tracking
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_ACTIVE)
    returned_quantity = models.PositiveIntegerField(default=0)
    return_reason = models.TextField(blank=True)
    returned_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-restocked_at']

    def __str__(self):
        supplier_name = self.supplier.name if self.supplier else "Unknown"
        return f"{self.part.name} | {supplier_name} | Qty: {self.quantity} @ {self.buy_price}"

# --- PURCHASE ORDERS (parts ordered from a supplier) ---

class PurchaseOrder(models.Model):
    """
    An order for parts placed with one supplier. Items are added from the
    Inventory page into that supplier's open DRAFT (one draft per supplier at a
    time); marking it ORDERED closes it, so the next item starts a fresh draft.
    Receiving it adds the delivered quantities to stock through the same
    RestockRecord path as Quick Restock.
    """
    STATUS_DRAFT = 'DRAFT'
    STATUS_ORDERED = 'ORDERED'
    STATUS_RECEIVED = 'RECEIVED'
    STATUS_CANCELLED = 'CANCELLED'
    STATUS_CHOICES = [
        (STATUS_DRAFT, 'Draft'),
        (STATUS_ORDERED, 'Ordered'),
        (STATUS_RECEIVED, 'Received'),
        (STATUS_CANCELLED, 'Cancelled'),
    ]

    po_number = models.CharField(max_length=20, unique=True, blank=True, help_text="Sequential reference, e.g. PO-0001")
    # SET_NULL, like RestockRecord.supplier: deleting a supplier must not erase
    # what was ordered from them. supplier_name keeps the printed name.
    supplier = models.ForeignKey(Supplier, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_orders')
    supplier_name = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default=STATUS_DRAFT)
    notes = models.TextField(blank=True)
    invoice_number = models.CharField(max_length=100, blank=True, help_text="Supplier invoice the delivery came with")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    ordered_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at']

    def __str__(self):
        return f"{self.po_number} | {self.supplier_name}"


class PurchaseOrderItem(models.Model):
    """
    One part on a purchase order. The part's name/number/brand are copied on so
    an old order still prints what was ordered after the part is edited or
    deleted (SET_NULL), the same reason Estimate copies the owner details.
    """
    purchase_order = models.ForeignKey(PurchaseOrder, on_delete=models.CASCADE, related_name='items')
    part = models.ForeignKey(Part, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_order_items')
    part_name = models.CharField(max_length=200, blank=True)
    part_number = models.CharField(max_length=100, blank=True)
    brand = models.CharField(max_length=100, blank=True)
    quantity = models.PositiveIntegerField(default=1)
    # Expected unit cost, pre-filled from the part's buy price; confirmed (and
    # possibly corrected) when the delivery is received.
    unit_price = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    received_quantity = models.PositiveIntegerField(default=0)
    # Set when the line is received, so the receipt can be reverted exactly:
    # the restock record it created, and — only if receiving repriced the
    # part — the selling price it had before.
    restock_record = models.ForeignKey(
        RestockRecord, on_delete=models.SET_NULL, null=True, blank=True, related_name='purchase_order_items'
    )
    previous_sell_price = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)

    class Meta:
        ordering = ['id']

    def __str__(self):
        return f"{self.part_name} x {self.quantity}"


# --- SUPPLIER INVOICES & CHEQUE PAYMENTS ---

class SupplierInvoice(models.Model):
    """
    An invoice we owe a supplier for parts bought (usually on credit). What's
    been paid is never stored: it's the sum of the cheque allocations against
    it, ignoring cancelled cheques, so it can't drift from the cheques.
    """
    # PROTECT: a supplier we still have invoices with can't silently vanish.
    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name='invoices')
    invoice_number = models.CharField(max_length=100)
    invoice_date = models.DateField()
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    credit_days = models.PositiveIntegerField(
        null=True, blank=True, help_text="Credit period in days; empty means payable on receipt"
    )
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-invoice_date', '-id']
        constraints = [
            models.UniqueConstraint(fields=['supplier', 'invoice_number'], name='unique_supplier_invoice_number'),
        ]

    @property
    def due_date(self):
        from datetime import timedelta
        return self.invoice_date + timedelta(days=self.credit_days or 0)

    def __str__(self):
        return f"{self.invoice_number} | {self.supplier.name} | {self.amount}"


class ChequeBank(models.Model):
    """
    A bank account the business writes cheques from. Only the bank name is
    required. Cheques link to it and also keep its label as text, so renaming
    one here doesn't change how cheques already written read.

    `show_on_invoice` accounts are printed as the "pay to" details on
    invoices and estimates; any number can be switched on.
    """
    name = models.CharField(max_length=100, help_text="Bank name")
    bank_code = models.CharField(max_length=10, blank=True)
    branch = models.CharField(max_length=100, blank=True)
    branch_code = models.CharField(max_length=10, blank=True)
    account_name = models.CharField(max_length=150, blank=True)
    account_number = models.CharField(max_length=30, blank=True)
    notes = models.TextField(blank=True)
    show_on_invoice = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['name', 'branch', 'id']

    @property
    def label(self):
        text = self.name
        if self.branch:
            text += f" – {self.branch}"
        if self.account_number:
            text += f" (A/C {self.account_number})"
        return text

    def __str__(self):
        return self.label


class ChequeBook(models.Model):
    """
    A cheque book received for a bank account, covering leaves first_leaf to
    last_leaf. Leaves are stored as text to keep leading zeros. How many are
    used, left or skipped is worked out from the cheques written, never stored.
    """
    bank = models.ForeignKey(ChequeBank, on_delete=models.PROTECT, related_name='books')
    first_leaf = models.CharField(max_length=20)
    last_leaf = models.CharField(max_length=20)
    received_date = models.DateField(default=timezone.localdate)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-received_date', '-id']

    def __str__(self):
        return f"{self.bank.label}: {self.first_leaf}–{self.last_leaf}"


# Holiday types banks are closed on — cheques don't clear on these days.
# SHOP_CLOSED / OTHER are the shop's own days off; banks still work.
BANK_HOLIDAY_TYPES = ('POYA', 'PUBLIC', 'MERCANTILE')


def bank_holiday_dates(start=None):
    """Dates of bank holidays (from the Holiday list), optionally from `start` on."""
    qs = Holiday.objects.filter(holiday_type__in=BANK_HOLIDAY_TYPES)
    if start is not None:
        qs = qs.filter(date__gte=start)
    return set(qs.values_list('date', flat=True))


def cheque_clearing_date(cheque_date, holidays=frozenset()):
    """
    The day the bank actually clears a cheque — the money leaves the account:
    the first banking day *after* the date written on it. So a cheque dated
    Monday clears Tuesday, and one dated Friday, Saturday or Sunday clears on
    Monday. Weekends and bank holidays (Poya, public, mercantile) are skipped.
    """
    day = cheque_date + timedelta(days=1)
    while day.weekday() >= 5 or day in holidays:
        day += timedelta(days=1)
    return day


class SupplierCheque(models.Model):
    """
    A cheque we've written. cheque_date is the date written on it (when it can
    be banked) and decides which month it counts against in reports. It is
    made out to a supplier (and may be split across several of that
    supplier's invoices, or pay none) or, with no supplier, to `payee`.

    A CASH record is an invoice paid in cash: no cheque number, cleared on
    the day, and kept out of the cheque lists and calendar. It shares the
    allocation maths, so invoice balances and the monthly report count it.
    """
    METHOD_CHEQUE = 'CHEQUE'
    METHOD_CASH = 'CASH'
    METHOD_CHOICES = [(METHOD_CHEQUE, 'Cheque'), (METHOD_CASH, 'Cash')]

    STATUS_PENDING = 'PENDING'
    STATUS_CLEARED = 'CLEARED'
    STATUS_CANCELLED = 'CANCELLED'
    STATUS_CHOICES = [
        (STATUS_PENDING, 'Pending'),
        (STATUS_CLEARED, 'Cleared'),
        (STATUS_CANCELLED, 'Cancelled'),
    ]

    supplier = models.ForeignKey(Supplier, on_delete=models.PROTECT, related_name='cheques', null=True, blank=True)
    method = models.CharField(max_length=10, choices=METHOD_CHOICES, default=METHOD_CHEQUE)
    payee = models.CharField(max_length=150, blank=True, help_text="Who the cheque is for when it isn't a supplier")
    cheque_bank = models.ForeignKey(
        ChequeBank, on_delete=models.SET_NULL, null=True, blank=True, related_name='cheques',
        help_text="Account the cheque is written from; `bank` keeps its label as text",
    )
    cheque_number = models.CharField(max_length=50, blank=True)
    bank = models.CharField(max_length=100, blank=True)
    cheque_date = models.DateField(help_text="Date written on the cheque")
    issued_date = models.DateField(default=timezone.localdate, help_text="Day the cheque was handed over")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_PENDING)
    # Pending cheques are marked cleared automatically on their clearing day
    # (cheque_clearing_date: the next banking day after the cheque date).
    # Setting one back to pending by hand sets this, so it stays "not
    # cleared" until someone clears it.
    hold_pending = models.BooleanField(default=False)
    # When marked "not cleared", the day the bank is expected to try it again.
    # Auto-clear clears a held cheque on this day; left empty, it stays not
    # cleared until someone clears it by hand.
    retry_clear_date = models.DateField(null=True, blank=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-cheque_date', '-id']
        constraints = [
            # A cheque number is written once, whatever the case. The views
            # check this first for a friendly message; this is the backstop.
            # Cash payments have no number, so blanks are left out.
            models.UniqueConstraint(
                Lower('cheque_number'), name='unique_cheque_number_ci',
                condition=~models.Q(cheque_number=''),
            ),
        ]

    @classmethod
    def auto_clear(cls, today=None):
        """
        Mark pending cheques cleared once their clearing day (the next banking
        day after the cheque date) is over — unless held back by hand. On the
        clearing day itself the cheque is still pending: it can still bounce.
        """
        today = today or timezone.localdate()
        # Held back as "not cleared" with a new date to try: cleared once that day is over.
        retried = cls.objects.filter(
            status=cls.STATUS_PENDING, hold_pending=True, retry_clear_date__lt=today,
        ).update(status=cls.STATUS_CLEARED, hold_pending=False, retry_clear_date=None, updated_at=timezone.now())
        # Only a cheque dated before today can have reached its clearing day.
        candidates = list(
            cls.objects.filter(status=cls.STATUS_PENDING, hold_pending=False, cheque_date__lt=today)
            .values_list('pk', 'cheque_date')
        )
        if not candidates:
            return retried
        holidays = bank_holiday_dates(min(d for _, d in candidates))
        due = [pk for pk, d in candidates if cheque_clearing_date(d, holidays) < today]
        if not due:
            return retried
        return retried + cls.objects.filter(pk__in=due).update(status=cls.STATUS_CLEARED, updated_at=timezone.now())

    def clearing_date(self, holidays=None):
        return cheque_clearing_date(
            self.cheque_date, bank_holiday_dates(self.cheque_date) if holidays is None else holidays
        )

    @property
    def payee_name(self):
        return self.supplier.name if self.supplier_id else self.payee

    def __str__(self):
        return f"Cheque {self.cheque_number} | {self.payee_name} | {self.amount}"


class ChequeAllocation(models.Model):
    """The part of a cheque that pays one invoice."""
    cheque = models.ForeignKey(SupplierCheque, on_delete=models.CASCADE, related_name='allocations')
    invoice = models.ForeignKey(SupplierInvoice, on_delete=models.PROTECT, related_name='allocations')
    amount = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        ordering = ['id']
        constraints = [
            models.UniqueConstraint(fields=['cheque', 'invoice'], name='unique_cheque_invoice_allocation'),
        ]

    def __str__(self):
        return f"{self.cheque.cheque_number} -> {self.invoice.invoice_number}: {self.amount}"


# --- VEHICLE INSPECTION (pre-purchase / warranty inspection sheet) ---

# The digital sheet can continue a shop's paper book rather than restarting at 1,
# so the first record issued here can't collide with a number already handed to
# a customer. That starting point is per business: ShopSettings.inspection_number_start
# (Options -> Business Profile). After the first inspection is saved the series
# is derived from the records themselves.


def inspection_overall_rating(ratings, excluded_sections=None):
    """
    The headline percentage: the mean of the category ratings actually entered.

    Two kinds of category are left out of the average. A category the inspector
    hasn't scored yet is absent, not zero — a sheet with three systems rated 90
    and eight not yet looked at is a 90, not a 25. And a category switched off
    for this vehicle is not applicable at all: an EV has no clutch, so a
    transmission score must not drag the headline figure down.

    `excluded_sections` is optional so the original one-argument form still
    works. Mirrored by overallRating() in
    frontend/src/components/inspectionSchema.js, which drives the live preview;
    this function is the authority and runs on every save.
    """
    skipped = set(excluded_sections or [])
    scores = []
    for key, value in (ratings or {}).items():
        if key in skipped:
            continue
        try:
            number = float(value)
        except (TypeError, ValueError):
            continue
        scores.append(min(100.0, max(0.0, number)))
    if not scores:
        return 0
    return round(sum(scores) / len(scores), 2)


class VehicleInspection(models.Model):
    """
    A completed vehicle inspection, printed as a multi-page A4 report.

    The ~200 component verdicts live in JSON columns rather than 200 real
    fields. The sheet is a document format, not queryable domain data — nothing
    will ever ask which cars had a weak front left tyre — and revising the sheet
    must not mean a migration. Same trade-off as Estimate.sections and
    ActiveCart.items, and for the same reason there is no child table.

    The component catalog those keys come from lives in
    frontend/src/components/inspectionSchema.js and is deliberately NOT
    duplicated here: the server stores the blobs opaquely, so there is one
    definition of the sheet rather than two that can drift apart.
    """
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    inspection_number = models.CharField(max_length=20, unique=True, blank=True, help_text="Sequential reference, e.g. 03795")

    # Session header.
    inspector_name = models.CharField(max_length=100, blank=True)
    date = models.DateField(null=True, blank=True)
    time = models.TimeField(null=True, blank=True)
    # Copied onto the sheet rather than read back through the vehicle link, so
    # a report still prints the name it was issued with — the same reasoning as
    # Estimate.owner_name.
    customer_name = models.CharField(max_length=100, blank=True)

    # SET_NULL like Estimate.vehicle: retiring a vehicle from the registry must
    # not destroy the inspections carried out on it.
    vehicle = models.ForeignKey(CustomerVehicle, on_delete=models.SET_NULL, null=True, blank=True, related_name='inspections')
    vehicle_number = models.CharField(max_length=20, blank=True, help_text="Plate as printed; kept in sync with the linked vehicle")
    chassis_number = models.CharField(max_length=40, blank=True)
    make_model = models.CharField(max_length=100, blank=True)
    year = models.PositiveIntegerField(null=True, blank=True)
    fuel_type = models.CharField(max_length=20, blank=True, choices=FUEL_TYPE_CHOICES)
    mileage = models.PositiveIntegerField(null=True, blank=True, help_text="Odometer reading in km at the time of inspection")

    # Exactly two, printed side by side on the first page. Plain ImageFields —
    # STORAGES["default"] routes them to Cloudinary and django_cleanup removes
    # the remote file when one is replaced (see Part.image).
    front_image = models.ImageField(upload_to='inspections/', blank=True, null=True)
    rear_image = models.ImageField(upload_to='inspections/', blank=True, null=True)

    # {category_key: {component_key: "option value"}} — nested by category
    # rather than flat so component keys can't collide across categories
    # ("hangers" and "hoses" belong to more than one system).
    checklist = models.JSONField(default=dict, blank=True)
    # {category_key: 0-100}
    ratings = models.JSONField(default=dict, blank=True)
    # {module_key: "Normal" | "Fault Detected" | "Not Equipped"}
    system_scan = models.JSONField(default=dict, blank=True)
    # Ordered [{code, module, description, status}] — a list, because the codes
    # print in the order the scan tool reported them.
    dtc_codes = models.JSONField(default=list, blank=True)
    # {category_key: "free text"} — the PDF's per-system "Comments", renamed to
    # "Required Maintenance & Future Recommendations" on the printed report.
    recommendations = models.JSONField(default=dict, blank=True)
    # {section_key: [{label, value, free}]} — components this particular vehicle
    # needed that the catalog doesn't name. A list, so the rows print in the
    # order the inspector added them. `free` records that the value was typed
    # rather than picked, which is why it prints without a verdict colour.
    custom_fields = models.JSONField(default=dict, blank=True)
    # Section keys NOT printed on the report, e.g. ["transmission", "scan"] for
    # a vehicle the section doesn't apply to. Stored as the exclusions rather
    # than the inclusions so that an inspection saved before this existed — and
    # any section added to the catalog later — prints by default.
    excluded_sections = models.JSONField(default=list, blank=True)

    overall_rating = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date', '-created_at']

    def save(self, *args, **kwargs):
        # Always averaged from the category ratings, never accepted from the
        # client — the headline figure on the report can't be typed over.
        self.overall_rating = inspection_overall_rating(self.ratings, self.excluded_sections)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.inspection_number or 'Inspection'} - {self.vehicle_number}"


# Standard terms printed on a new quotation; editable per quotation.
DEFAULT_QUOTATION_TERMS = (
    "Prices are in Sri Lankan Rupees and valid until the date shown.\n"
    "Prices and availability may change after the validity date.\n"
    "Items marked \"to order\" are subject to supplier availability.\n"
    "Warranty applies only to items where it is stated, against manufacturing defects."
)


class Quotation(models.Model):
    """
    A price quotation for spare parts, given to a customer before they buy.
    Nothing moves stock: a quotation only becomes a sale when it's sent to the
    POS (to_pos), which opens it as a cart there. Customer details are copied
    onto it so the printed copy stays as it was written.
    """
    STATUS_DRAFT = 'DRAFT'
    STATUS_SENT = 'SENT'
    STATUS_ACCEPTED = 'ACCEPTED'
    STATUS_DECLINED = 'DECLINED'
    STATUS_CONVERTED = 'CONVERTED'
    STATUS_CHOICES = [
        (STATUS_DRAFT, 'Draft'),
        (STATUS_SENT, 'Sent'),
        (STATUS_ACCEPTED, 'Accepted'),
        (STATUS_DECLINED, 'Declined'),
        (STATUS_CONVERTED, 'Sold'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    quotation_number = models.CharField(max_length=20, unique=True, blank=True, help_text="Sequential, e.g. QT-0001")
    customer = models.ForeignKey('Customer', on_delete=models.SET_NULL, null=True, blank=True, related_name='quotations')
    customer_name = models.CharField(max_length=100, blank=True)
    customer_phone = models.CharField(max_length=20, blank=True)
    customer_address = models.TextField(blank=True)
    # The vehicle the parts are for, when there is one ("fits KT-8352").
    vehicle_number = models.CharField(max_length=20, blank=True)
    make_model = models.CharField(max_length=100, blank=True)
    date = models.DateField(default=timezone.localdate)
    validity_days = models.PositiveIntegerField(default=14)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default=STATUS_DRAFT)
    # A discount on the whole quotation, after the line discounts.
    discount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    notes = models.TextField(blank=True, help_text="Printed for the customer")
    terms = models.TextField(blank=True, default=DEFAULT_QUOTATION_TERMS)
    show_bank_details = models.BooleanField(default=False)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    total_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    converted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-date', '-created_at']

    @property
    def valid_until(self):
        from datetime import timedelta
        return self.date + timedelta(days=self.validity_days) if self.date else None

    @property
    def is_expired(self):
        """Past its validity while still waiting on the customer."""
        return (self.status in (self.STATUS_DRAFT, self.STATUS_SENT)
                and self.valid_until is not None and self.valid_until < timezone.localdate())

    def recalculate(self):
        """Totals from the lines — never taken from the client."""
        from decimal import Decimal
        subtotal = sum((item.line_total for item in self.items.all()), Decimal('0'))
        self.subtotal = subtotal
        self.total_amount = max(subtotal - (self.discount or 0), Decimal('0'))
        self.save(update_fields=['subtotal', 'total_amount', 'updated_at'])

    def __str__(self):
        return f"{self.quotation_number} - {self.customer_name}"


class QuotationItem(models.Model):
    """One quoted line: a catalogue part, or a part we'd buy in to order."""
    quotation = models.ForeignKey(Quotation, on_delete=models.CASCADE, related_name='items')
    # SET_NULL: deleting a part from the catalogue keeps old quotations readable.
    part = models.ForeignKey(Part, on_delete=models.SET_NULL, null=True, blank=True, related_name='quotation_items')
    description = models.CharField(max_length=255)
    part_number = models.CharField(max_length=100, blank=True)
    brand = models.CharField(max_length=100, blank=True)
    quantity = models.PositiveIntegerField(default=1)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    # Off each unit.
    discount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    # Internal only, never printed: what a non-catalogue part would cost us,
    # so the quote shows its profit and the POS can bill it as an outside part.
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    warranty_months = models.PositiveIntegerField(default=0)
    # Printed: "In stock", "2–3 days", "To order"...
    availability = models.CharField(max_length=50, blank=True)
    position = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['position', 'id']

    @property
    def line_total(self):
        return max((self.unit_price or 0) - (self.discount or 0), 0) * (self.quantity or 0)

    def __str__(self):
        return f"{self.description} x{self.quantity}"


class ShopSettings(models.Model):
    """
    Shop-wide settings shared by everyone (a single row, pk=1 — use load()).
    Per-device preferences such as the billing method stay in the browser.

    authorised_signature is the proprietor's signature printed on documents
    (estimates, inspection reports, quotations). Stored like every other
    upload: the default storage, i.e. Cloudinary in production.
    """
    authorised_signature = models.ImageField(upload_to='signatures/', blank=True, null=True)
    # Switched off, documents print a blank line instead — the image stays
    # uploaded so it can be switched back on without uploading it again.
    signature_enabled = models.BooleanField(default=True)

    # --- Business profile: who this deployment belongs to. Printed on every
    # letterhead and shown in the app; nothing business-specific lives in code.
    business_name = models.CharField(max_length=120, blank=True, help_text="Legal/trading name on documents, e.g. 'Perera Auto Engineers'")
    short_name = models.CharField(max_length=20, blank=True, help_text="Short mark under the logo, e.g. 'PAE'")
    app_name = models.CharField(max_length=120, blank=True, help_text="Name of the app/shop shown in the navbar, login and receipts")
    tagline = models.TextField(blank=True, help_text="Services line under the name on estimates and inspections")
    address_line1 = models.CharField(max_length=200, blank=True)
    address_line2 = models.CharField(max_length=200, blank=True)
    city = models.CharField(max_length=100, blank=True, help_text="Town and country, e.g. 'Colombo, Sri Lanka'")
    phone = models.CharField(max_length=60, blank=True)
    email = models.CharField(max_length=120, blank=True)
    website = models.CharField(max_length=120, blank=True)
    registration_no = models.CharField(max_length=60, blank=True, help_text="Business registration / VAT number, optional")
    logo = models.ImageField(upload_to='branding/', blank=True, null=True)
    invoice_terms = models.TextField(blank=True, help_text="Fine print on invoices, one term per line")
    thank_you_note = models.CharField(max_length=255, blank=True, help_text="Closing line on receipts and service records")
    # Employees -> Daily Attendance -> "Show on home screen": the home page then
    # lists anyone working today who isn't marked yet, until all are.
    attendance_on_home = models.BooleanField(default=False)
    inspection_number_start = models.PositiveIntegerField(default=0, help_text="Last number used in a paper inspection book; the first digital sheet is this + 1")

    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def __str__(self):
        return "Shop settings"
