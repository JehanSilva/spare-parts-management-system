from rest_framework import serializers
from django.db.models.functions import Upper
from decimal import Decimal
from .models import Supplier, Part, Vehicle, Customer, CustomerVehicle, Sale, SaleItem, SalePayment, CustomerPayment, ActiveCart, Employee, Attendance, Payroll, Holiday, RestockRecord, Estimate, RepairService, VehicleInspection, Quotation, QuotationItem, PurchaseOrder, PurchaseOrderItem, SupplierInvoice, SupplierCheque, ChequeAllocation, ChequeBank, ChequeBook, bank_holiday_dates

# --- 1. SUPPLIER ---
class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = '__all__'

# --- 2. VEHICLE (Parts Compatibility Catalog) ---
class VehicleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Vehicle
        fields = '__all__'


# What a customer or vehicle with no completed sales shows.
EMPTY_SALE_STATS = {'visits': 0, 'spent': Decimal('0'), 'owed': Decimal('0'), 'first_visit': None, 'last_visit': None, 'km_per_month': None}


# --- 2b. CUSTOMER VEHICLE (independent master data, optionally linked to a Customer) ---
class CustomerBasicSerializer(serializers.ModelSerializer):
    """Lightweight Customer view for nesting — avoids circular nesting with
    CustomerSerializer.vehicles (which nests CustomerVehicleSerializer)."""
    # Prefix and name travel separately (initials, sorting and search all want
    # the bare name); display_name is the joined form to show and print.
    display_name = serializers.ReadOnlyField()

    class Meta:
        model = Customer
        fields = ['id', 'name_prefix', 'name', 'display_name', 'phone', 'email', 'address']


class CustomerVehicleSerializer(serializers.ModelSerializer):
    customer_details = CustomerBasicSerializer(source='customer', read_only=True)
    # Visits / spend for this plate. Only filled in where the view has worked
    # them out in bulk (the customer list, via context['vehicle_stats']);
    # null everywhere else rather than a query per vehicle.
    stats = serializers.SerializerMethodField()

    class Meta:
        model = CustomerVehicle
        fields = '__all__'

    def get_stats(self, obj):
        stats = self.context.get('vehicle_stats')
        if stats is None:
            return None
        return stats.get((obj.vehicle_number or '').upper(), EMPTY_SALE_STATS)


# --- 2c. CUSTOMER ---
class CustomerSerializer(serializers.ModelSerializer):
    vehicles = CustomerVehicleSerializer(many=True, read_only=True)
    total_sales = serializers.SerializerMethodField()
    display_name = serializers.ReadOnlyField()
    # Completed-sale stats (visits, spent, owed, first/last visit), filled in
    # by get_customers from one grouped query; null where it isn't.
    stats = serializers.SerializerMethodField()

    class Meta:
        model = Customer
        fields = ['id', 'name_prefix', 'name', 'display_name', 'phone', 'email', 'address', 'created_at', 'updated_at', 'vehicles', 'total_sales', 'stats', 'advance_balance']
        read_only_fields = ['advance_balance']

    def _stats(self, obj):
        stats = self.context.get('customer_stats')
        return None if stats is None else stats.get(obj.pk, EMPTY_SALE_STATS)

    def get_total_sales(self, obj):
        stats = self._stats(obj)
        if stats is not None:
            return stats['visits']
        return obj.sales.filter(status='COMPLETED').count()

    def get_stats(self, obj):
        return self._stats(obj)

# --- 3. PART ---
class BlankableDecimalField(serializers.DecimalField):
    """
    DecimalField that treats an empty string as NULL.

    The add/edit part form posts multipart FormData, where an empty number
    input arrives as "" rather than being omitted — plain DecimalField would
    reject that with "A valid number is required."
    """
    def to_internal_value(self, data):
        if data in ("", None):
            return None
        return super().to_internal_value(data)


class PartSerializer(serializers.ModelSerializer):
    # Read-only nested supplier details for display
    supplier_details = SupplierSerializer(source='supplier', read_only=True)
    # Declared explicitly (rather than relying on '__all__') so a cleared input
    # posted as "" clears the limit instead of erroring.
    min_sell_price = BlankableDecimalField(
        max_digits=10, decimal_places=2, required=False, allow_null=True
    )
    total_sold = serializers.IntegerField(read_only=True)
    total_revenue = serializers.FloatField(read_only=True)
    total_cost = serializers.FloatField(read_only=True)
    total_invested = serializers.FloatField(read_only=True)
    total_purchased = serializers.IntegerField(read_only=True)

    class Meta:
        model = Part
        fields = '__all__'
        # Links are changed only through the link/unlink endpoints, so the
        # Edit Part form (a full update) can never wipe them.
        read_only_fields = ['interchange_group']

    def to_representation(self, instance):
        response = super().to_representation(instance)
        if instance.compatible_vehicles.exists():
            response['compatible_vehicles'] = VehicleSerializer(instance.compatible_vehicles.all(), many=True).data
        return response

class PartMinimalSerializer(serializers.ModelSerializer):
    """
    Serializer for fetching minimal part details:
    - Image Name
    - Part Number
    - Compatible Vehicles
    """
    class Meta:
        model = Part
        fields = ['id', 'part_number', 'image', 'compatible_vehicles', 'name', 'stock_qty', 'sell_price', 'min_sell_price']

    def to_representation(self, instance):
        """
        Custom representation to show full Vehicle objects in the API response
        instead of just IDs, making it easier for the frontend to display tags.
        """
        data = super().to_representation(instance)
        # Replace list of IDs with actual Vehicle objects
        if instance.compatible_vehicles.exists():
            data['compatible_vehicles'] = VehicleSerializer(instance.compatible_vehicles.all(), many=True).data
        return data

# --- 4. SALE ITEM ---
class SaleItemSerializer(serializers.ModelSerializer):
    # SerializerMethodField (not ReadOnlyField(source='part.xxx')) so these
    # fall back gracefully for LABOR items, which have no part at all —
    # part_name becomes the labor description instead of raising AttributeError.
    part_name = serializers.SerializerMethodField()
    part_brand = serializers.SerializerMethodField()
    part_number = serializers.SerializerMethodField()

    class Meta:
        model = SaleItem
        fields = [
            'id',
            'part',
            'item_type',
            'description',
            'part_name',
            'part_brand',
            'part_number',
            'quantity',
            'unit_price',
            'list_price',
            'unit_cost',
            'discount',      # <--- CRITICAL: Allows discount to be saved
            'total_price',   # <--- Calculated field from model
            'warranty_period_months'
        ]
        # Snapshotted by SaleItem.save() from the part's buy price; never
        # taken from the client.
        read_only_fields = ['unit_cost']

    def get_part_name(self, obj):
        return obj.part.name if obj.part else obj.description

    def get_part_brand(self, obj):
        return obj.part.brand if obj.part else ""

    def get_part_number(self, obj):
        return obj.part.part_number if obj.part else ""

# --- 5. SALE (THE HEADER) ---
def build_vehicle_registry_context(sales):
    """
    Serializer context for a *list* of sales: a PLATE -> CustomerVehicle map
    built in one query, so SaleSerializer.vehicle_details doesn't turn into a
    lookup per sale. Matching is by upper-cased plate because Sale.vehicle_number
    is free text with no FK to the registry.
    """
    plates = {s.vehicle_number.strip().upper() for s in sales if s.vehicle_number}
    if not plates:
        return {'vehicle_registry': {}}
    vehicles = CustomerVehicle.objects.annotate(
        plate=Upper('vehicle_number')
    ).filter(plate__in=plates)
    return {'vehicle_registry': {v.plate: v for v in vehicles}}


class SalePaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = SalePayment
        fields = ['id', 'kind', 'reason', 'note', 'amount', 'received_at', 'payment_method', 'payment_reference',
                  'cheque_number', 'cheque_bank', 'cheque_date', 'customer_payment', 'from_advance', 'lump_amount']

    # The whole lump sum this was part of, for "part of a LKR 120,000 payment".
    lump_amount = serializers.DecimalField(source='customer_payment.amount', max_digits=12, decimal_places=2, read_only=True, default=None)


class CustomerPaymentSerializer(serializers.ModelSerializer):
    bills = serializers.SerializerMethodField()

    class Meta:
        model = CustomerPayment
        fields = ['id', 'amount', 'advance_used', 'applied', 'advance_added', 'received_at', 'payment_method',
                  'payment_reference', 'cheque_number', 'cheque_bank', 'cheque_date', 'note', 'bills']

    def get_bills(self, obj):
        return len({p.sale_id for p in obj.sale_payments.all()})


class SaleSerializer(serializers.ModelSerializer):
    # We allow writing items here now so we can send the whole cart in one JSON
    items = SaleItemSerializer(many=True)
    # Read-only convenience field so the frontend can offer "share receipt to
    # the registered number" without a second lookup per sale.
    customer_phone = serializers.CharField(source='customer.phone', read_only=True, default=None)
    vehicle_details = serializers.SerializerMethodField()
    payments = SalePaymentSerializer(many=True, read_only=True)
    balance_due = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = Sale
        fields = [
            'id', 'customer', 'customer_name', 'customer_phone', 'vehicle_number',
            'vehicle_details', 'created_at',
            'total_amount', 'items', 'status', 'cancel_reason', 'payment_status', 'amount_paid',
            'credit_note', 'credit_settled_at', 'mileage', 'notes',
            'payment_method', 'payment_reference', 'cheque_number', 'cheque_bank', 'cheque_date',
            'payments', 'written_off', 'balance_due',
        ]
        read_only_fields = ['credit_settled_at', 'written_off', 'balance_due']

    def get_vehicle_details(self, obj):
        """
        Registry facts about the plate on this sale — make/model for the printed
        bill, plus the last known odometer reading and when it was taken (a job
        often doesn't record a new one, so the bill has to quote an older).
        Resolved from the context map when one was supplied; see
        build_vehicle_registry_context.
        """
        if not obj.vehicle_number:
            return None

        plate = obj.vehicle_number.strip().upper()
        registry = self.context.get('vehicle_registry')
        if registry is not None:
            vehicle = registry.get(plate)
        else:
            vehicle = CustomerVehicle.objects.filter(vehicle_number__iexact=plate).first()

        if vehicle is None:
            return None
        return {
            'id': vehicle.id,
            'make': vehicle.make,
            'model': vehicle.model,
            'year': vehicle.year,
            'current_mileage': vehicle.current_mileage,
            'mileage_updated_at': vehicle.mileage_updated_at,
        }

    def create(self, validated_data):
        """
        Custom Create Logic to handle the 'Cart' structure.
        1. Creates the Sale (Receipt Header).
        2. Loops through items to create SaleItems.
        3. Updates Stock Levels.
        """
        # Pop the items data from the main payload
        items_data = validated_data.pop('items')
        
        # 1. Create the Sale instance
        sale = Sale.objects.create(**validated_data)
        
        grand_total = 0

        # 2. Process each item in the cart
        for item_data in items_data:
            part = item_data['part']
            quantity = item_data['quantity']
            
            # Stock Check (Optional safety)
            if part.stock_qty < quantity:
                raise serializers.ValidationError(f"Not enough stock for {part.name}. Available: {part.stock_qty}")

            # Deduct Stock
            part.stock_qty -= quantity
            part.save()

            # Create the SaleItem
            # The 'save()' method in models.py will auto-calculate 'total_price'
            # using the 'discount' provided in item_data
            sale_item = SaleItem.objects.create(sale=sale, **item_data)
            
            # Add to grand total
            grand_total += sale_item.total_price

        # 3. Update the total amount on the Sale header
        sale.total_amount = grand_total
        sale.save()

        return sale

# --- 5b. ESTIMATE (insurance claim repair estimate) ---
class EstimateSerializer(serializers.ModelSerializer):
    vehicle_details = CustomerVehicleSerializer(source='vehicle', read_only=True)
    parent_number = serializers.CharField(source='parent.estimate_number', read_only=True, default=None)
    parent_date = serializers.DateField(source='parent.date', read_only=True, default=None)
    is_supplementary = serializers.BooleanField(read_only=True)
    supplementaries = serializers.SerializerMethodField()

    def get_supplementaries(self, obj):
        # Summary only — enough for the list page and the builder to link to them.
        return [
            {
                'id': str(s.id),
                'estimate_number': s.estimate_number,
                'date': s.date,
                'total_amount': s.total_amount,
                'has_pending_quotation': s.has_pending_quotation,
            }
            for s in sorted(obj.supplementaries.all(), key=lambda s: s.created_at)
        ]

    class Meta:
        model = Estimate
        fields = [
            'id', 'estimate_number', 'vehicle', 'vehicle_details', 'vehicle_number',
            'make_model', 'mileage', 'first_registered_date', 'registration_number',
            'chassis_number', 'insurance_company', 'addressed_to', 'client_name', 'client_address',
            'date', 'validity_days',
            'owner_name', 'owner_phone', 'owner_address', 'notes', 'show_bank_details', 'sections',
            'total_amount', 'has_pending_quotation', 'created_at', 'updated_at',
            'parent', 'parent_number', 'parent_date', 'is_supplementary', 'supplementaries',
        ]
        # All derived server-side: the reference number is allocated on create,
        # the vehicle link is resolved from the plate, and the total (plus the
        # flag saying it's still partial) comes from the lines in Estimate.save().
        read_only_fields = [
            'estimate_number', 'vehicle', 'total_amount', 'has_pending_quotation',
        ]


class PurchaseOrderItemSerializer(serializers.ModelSerializer):
    # Live figures from the part, so the order page can show what's on the
    # shelf now next to what's being ordered. None once the part is deleted.
    current_stock = serializers.IntegerField(source='part.stock_qty', read_only=True, default=None)
    current_sell_price = serializers.DecimalField(
        source='part.sell_price', max_digits=10, decimal_places=2, read_only=True, default=None
    )
    image = serializers.SerializerMethodField()
    line_total = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseOrderItem
        fields = [
            'id', 'part', 'part_name', 'part_number', 'brand', 'quantity',
            'unit_price', 'received_quantity', 'current_stock', 'current_sell_price', 'image', 'line_total',
        ]
        read_only_fields = ['part', 'part_name', 'part_number', 'brand', 'received_quantity']

    def get_image(self, obj):
        if obj.part and obj.part.image:
            return obj.part.image.url
        return None

    def get_line_total(self, obj):
        return obj.quantity * obj.unit_price


class PurchaseOrderSerializer(serializers.ModelSerializer):
    items = PurchaseOrderItemSerializer(many=True, read_only=True)
    total_amount = serializers.SerializerMethodField()
    total_quantity = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseOrder
        fields = [
            'id', 'po_number', 'supplier', 'supplier_name', 'status', 'notes',
            'invoice_number', 'items', 'total_amount', 'total_quantity',
            'created_at', 'updated_at', 'ordered_at', 'received_at',
        ]
        read_only_fields = [
            'po_number', 'supplier', 'supplier_name', 'status', 'invoice_number',
            'created_at', 'updated_at', 'ordered_at', 'received_at',
        ]

    def get_total_amount(self, obj):
        return sum((i.quantity * i.unit_price for i in obj.items.all()), Decimal('0'))

    def get_total_quantity(self, obj):
        return sum(i.quantity for i in obj.items.all())


class RepairServiceSerializer(serializers.ModelSerializer):
    class Meta:
        model = RepairService
        fields = ['id', 'name', 'default_price', 'is_active', 'created_at', 'updated_at']


class ActiveCartSerializer(serializers.ModelSerializer):
    customer_details = CustomerBasicSerializer(source='customer', read_only=True)

    class Meta:
        model = ActiveCart
        fields = '__all__'

class EmployeeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Employee
        fields = '__all__'

class AttendanceSerializer(serializers.ModelSerializer):
    employee_name = serializers.SerializerMethodField()
    employee_role = serializers.ReadOnlyField(source='employee.role')

    class Meta:
        model = Attendance
        fields = '__all__'

    def get_employee_name(self, obj):
        return f"{obj.employee.first_name} {obj.employee.last_name}"

class PayrollSerializer(serializers.ModelSerializer):
    employee_details = EmployeeSerializer(source='employee', read_only=True)

    class Meta:
        model = Payroll
        fields = '__all__'

class HolidaySerializer(serializers.ModelSerializer):
    class Meta:
        model = Holiday
        fields = '__all__'

# --- RESTOCK ---
class RestockEntrySerializer(serializers.Serializer):
    """
    Represents a single supplier entry within a bulk restock request.
    """
    supplier_id = serializers.IntegerField(required=False, allow_null=True)
    quantity = serializers.IntegerField(min_value=1)
    buy_price = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    invoice_number = serializers.CharField(required=False, allow_blank=True, default='', max_length=100)
    notes = serializers.CharField(required=False, allow_blank=True, default='')


class RestockRecordSerializer(serializers.ModelSerializer):
    supplier_name = serializers.SerializerMethodField()

    class Meta:
        model = RestockRecord
        fields = [
            'id', 'part', 'supplier', 'supplier_name',
            'quantity', 'buy_price', 'restocked_at', 'notes', 'invoice_number',
            'status', 'returned_quantity', 'return_reason', 'returned_at',
        ]

    def get_supplier_name(self, obj):
        return obj.supplier.name if obj.supplier else 'Unknown / No Supplier'

# --- VEHICLE INSPECTION ---
# The blob validators below are deliberately shallow. The component catalog
# lives in the frontend (frontend/src/components/inspectionSchema.js) and the
# server stores what it is given, exactly as Estimate.sections does — so these
# check shape and bound size, they do not check that a key is one the catalog
# knows about. Rejecting unknown keys here would mean the catalog existed twice
# and every sheet revision became a coordinated deploy.

# Wide enough for a sheet several times the current size, narrow enough that a
# buggy or hostile client can't park megabytes in a JSON column.
MAX_INSPECTION_CATEGORIES = 40
MAX_INSPECTION_FIELDS_PER_CATEGORY = 120
MAX_DTC_ROWS = 100
MAX_RECOMMENDATION_CHARS = 4000
MAX_CUSTOM_FIELDS_PER_SECTION = 40


def _clean_string_map(value, field_name, max_keys, max_len=120):
    """A flat {key: "text"} map, trimmed, with anything non-scalar rejected."""
    if not isinstance(value, dict):
        raise serializers.ValidationError(f"{field_name} must be an object.")
    if len(value) > max_keys:
        raise serializers.ValidationError(f"{field_name} has too many entries.")
    cleaned = {}
    for key, raw in value.items():
        if raw is None or raw == "":
            continue
        if isinstance(raw, (dict, list)):
            raise serializers.ValidationError(f"{field_name}.{key} must be a single value.")
        cleaned[str(key)[:100]] = str(raw).strip()[:max_len]
    return cleaned


class VehicleInspectionSerializer(serializers.ModelSerializer):
    vehicle_details = CustomerVehicleSerializer(source='vehicle', read_only=True)

    class Meta:
        model = VehicleInspection
        fields = [
            'id', 'inspection_number', 'inspector_name', 'date', 'time', 'customer_name',
            'vehicle', 'vehicle_details', 'vehicle_number', 'chassis_number', 'make_model',
            'year', 'fuel_type', 'mileage', 'front_image', 'rear_image',
            'checklist', 'ratings', 'system_scan', 'dtc_codes', 'recommendations',
            'custom_fields', 'excluded_sections',
            'overall_rating', 'created_at', 'updated_at',
        ]
        # All derived server-side: the reference number is allocated on create,
        # the vehicle link is resolved from the plate, and the headline rating
        # is averaged from the category figures in VehicleInspection.save().
        read_only_fields = ['inspection_number', 'vehicle', 'overall_rating']

    # The JSON fields are not declared explicitly — like Estimate.sections they
    # ride through the field list above, which also means DRF's JSONField
    # parses them out of a JSON string when the form posts its photos in the
    # same multipart request (see rest_framework/fields.py JSONField.get_value).

    def validate_checklist(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("checklist must be an object keyed by category.")
        if len(value) > MAX_INSPECTION_CATEGORIES:
            raise serializers.ValidationError("checklist has too many categories.")
        return {
            str(cat)[:100]: _clean_string_map(
                fields, f"checklist.{cat}", MAX_INSPECTION_FIELDS_PER_CATEGORY
            )
            for cat, fields in value.items()
        }

    def validate_ratings(self, value):
        """Percentages, clamped. A blank stays blank so it can be told apart
        from a deliberate zero — inspection_overall_rating() skips it."""
        if not isinstance(value, dict):
            raise serializers.ValidationError("ratings must be an object keyed by category.")
        cleaned = {}
        for key, raw in value.items():
            if raw is None or raw == "":
                continue
            try:
                cleaned[str(key)[:100]] = min(100, max(0, round(float(raw), 2)))
            except (TypeError, ValueError):
                raise serializers.ValidationError(f"ratings.{key} must be a number.")
        return cleaned

    def validate_system_scan(self, value):
        return _clean_string_map(value, "system_scan", MAX_INSPECTION_CATEGORIES)

    def validate_recommendations(self, value):
        return _clean_string_map(
            value, "recommendations", MAX_INSPECTION_CATEGORIES,
            max_len=MAX_RECOMMENDATION_CHARS,
        )

    def validate_custom_fields(self, value):
        """
        {section_key: [{label, value, free}]}.

        Deliberately not routed through _clean_string_map: that helper rejects
        lists and drops empty values, which would delete a custom field the
        moment its value was left blank — while the inspector could still see
        the row on screen. Only a row with no label is dropped, because a row
        with nothing to name it has nothing to print.
        """
        if not isinstance(value, dict):
            raise serializers.ValidationError("custom_fields must be an object keyed by section.")
        if len(value) > MAX_INSPECTION_CATEGORIES:
            raise serializers.ValidationError("custom_fields has too many sections.")

        cleaned = {}
        for section, rows in value.items():
            if not isinstance(rows, list):
                raise serializers.ValidationError(f"custom_fields.{section} must be a list.")
            if len(rows) > MAX_CUSTOM_FIELDS_PER_SECTION:
                raise serializers.ValidationError(f"custom_fields.{section} has too many rows.")
            kept = []
            for row in rows:
                if not isinstance(row, dict):
                    raise serializers.ValidationError(f"Each custom_fields.{section} row must be an object.")
                label = str(row.get('label') or '').strip()[:100]
                if not label:
                    continue
                kept.append({
                    'label': label,
                    'value': str(row.get('value') or '').strip()[:120],
                    'free': bool(row.get('free')),
                })
            if kept:
                cleaned[str(section)[:100]] = kept
        return cleaned

    def validate_excluded_sections(self, value):
        """Section keys held back from the report, deduplicated, order kept."""
        if not isinstance(value, list):
            raise serializers.ValidationError("excluded_sections must be a list.")
        seen = set()
        cleaned = []
        for raw in value:
            if isinstance(raw, (dict, list)):
                raise serializers.ValidationError("Each excluded_sections entry must be a key.")
            key = str(raw or '').strip()[:100]
            if key and key not in seen:
                seen.add(key)
                cleaned.append(key)
        return cleaned

    def validate_dtc_codes(self, value):
        """
        Reduce each row to exactly the four columns the report prints, so a
        client can't smuggle extra keys into the blob. Rows blank in every
        column are dropped — the editor always keeps one empty row on screen
        and it must not be saved.
        """
        if not isinstance(value, list):
            raise serializers.ValidationError("dtc_codes must be a list.")
        if len(value) > MAX_DTC_ROWS:
            raise serializers.ValidationError("dtc_codes has too many rows.")
        cleaned = []
        for row in value:
            if not isinstance(row, dict):
                raise serializers.ValidationError("Each dtc_codes row must be an object.")
            entry = {
                'code': str(row.get('code') or '').strip()[:30],
                'module': str(row.get('module') or '').strip()[:40],
                'description': str(row.get('description') or '').strip()[:300],
                'status': str(row.get('status') or '').strip()[:20],
            }
            if any(entry[k] for k in ('code', 'module', 'description')):
                cleaned.append(entry)
        return cleaned


# --- SUPPLIER INVOICES & CHEQUES ---

def invoice_paid_amount(invoice):
    """Paid so far: allocations from cheques that weren't cancelled. Reads the
    prefetched allocations (prefetch 'allocations__cheque') when present."""
    return sum(
        (a.amount for a in invoice.allocations.all() if a.cheque.status != SupplierCheque.STATUS_CANCELLED),
        Decimal('0'),
    )


def invoice_payment_info(invoice, today=None):
    from django.utils import timezone
    today = today or timezone.localdate()
    paid = invoice_paid_amount(invoice)
    outstanding = max(invoice.amount - paid, Decimal('0'))
    if outstanding <= 0:
        state = 'PAID'
    elif paid > 0:
        state = 'PARTIAL'
    else:
        state = 'UNPAID'
    return {
        "paid_amount": paid,
        "outstanding": outstanding,
        "payment_status": state,
        "is_overdue": outstanding > 0 and invoice.due_date < today,
    }


class SupplierInvoiceSerializer(serializers.ModelSerializer):
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    due_date = serializers.DateField(read_only=True)
    paid_amount = serializers.SerializerMethodField()
    outstanding = serializers.SerializerMethodField()
    payment_status = serializers.SerializerMethodField()
    is_overdue = serializers.SerializerMethodField()
    payments = serializers.SerializerMethodField()

    class Meta:
        model = SupplierInvoice
        fields = [
            'id', 'supplier', 'supplier_name', 'invoice_number', 'invoice_date', 'amount',
            'credit_days', 'due_date', 'notes', 'paid_amount', 'outstanding', 'payment_status',
            'is_overdue', 'payments', 'created_at', 'updated_at',
        ]

    def _info(self, obj):
        cache = getattr(obj, '_payment_info', None)
        if cache is None:
            cache = obj._payment_info = invoice_payment_info(obj)
        return cache

    def get_paid_amount(self, obj):
        return str(self._info(obj)["paid_amount"])

    def get_outstanding(self, obj):
        return str(self._info(obj)["outstanding"])

    def get_payment_status(self, obj):
        return self._info(obj)["payment_status"]

    def get_is_overdue(self, obj):
        return self._info(obj)["is_overdue"]

    def get_payments(self, obj):
        return [
            {
                "cheque": a.cheque_id,
                "method": a.cheque.method,
                "cheque_number": a.cheque.cheque_number,
                "cheque_date": a.cheque.cheque_date,
                "cheque_status": a.cheque.status,
                "amount": str(a.amount),
            }
            for a in obj.allocations.all()
        ]

    def validate_amount(self, value):
        if value <= 0:
            raise serializers.ValidationError("Amount must be greater than zero.")
        return value

    def validate(self, attrs):
        supplier = attrs.get('supplier', getattr(self.instance, 'supplier', None))
        number = (attrs.get('invoice_number', getattr(self.instance, 'invoice_number', '')) or '').strip()
        if not number:
            raise serializers.ValidationError({"invoice_number": "Invoice number is required."})
        if 'invoice_number' in attrs:
            attrs['invoice_number'] = number
        clash = SupplierInvoice.objects.filter(supplier=supplier, invoice_number__iexact=number)
        if self.instance:
            clash = clash.exclude(pk=self.instance.pk)
        if clash.exists():
            raise serializers.ValidationError({"invoice_number": "This supplier already has an invoice with that number."})
        if self.instance:
            if 'supplier' in attrs and attrs['supplier'] != self.instance.supplier and self.instance.allocations.exists():
                raise serializers.ValidationError({"supplier": "This invoice has cheque payments; its supplier can't be changed."})
            if 'amount' in attrs:
                paid = invoice_paid_amount(self.instance)
                if attrs['amount'] < paid:
                    raise serializers.ValidationError({"amount": f"Amount can't be less than what has already been paid ({paid})."})
        return attrs


class ChequeAllocationSerializer(serializers.ModelSerializer):
    invoice_number = serializers.CharField(source='invoice.invoice_number', read_only=True)
    invoice_amount = serializers.DecimalField(source='invoice.amount', max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = ChequeAllocation
        fields = ['id', 'invoice', 'invoice_number', 'invoice_amount', 'amount']


class SupplierChequeSerializer(serializers.ModelSerializer):
    # The supplier's name, or the payee for a cheque not written to a supplier.
    supplier_name = serializers.CharField(source='payee_name', read_only=True)
    allocations = ChequeAllocationSerializer(many=True, read_only=True)
    # The day the bank clears it (next banking day after the cheque date).
    clearing_date = serializers.SerializerMethodField()

    def get_clearing_date(self, obj):
        if obj.method != SupplierCheque.METHOD_CHEQUE or not obj.cheque_date:
            return None
        # One holiday query per response, not per cheque.
        holidays = self.context.get('_bank_holidays')
        if holidays is None:
            holidays = bank_holiday_dates()
            self.context['_bank_holidays'] = holidays
        return obj.clearing_date(holidays)

    class Meta:
        model = SupplierCheque
        fields = [
            'id', 'supplier', 'method', 'payee', 'supplier_name', 'cheque_number', 'cheque_bank', 'bank', 'cheque_date', 'issued_date',
            'amount', 'status', 'hold_pending', 'retry_clear_date', 'clearing_date', 'notes', 'allocations', 'created_at', 'updated_at',
        ]


def _clean(value):
    return " ".join(str(value or "").split())


class ChequeBankSerializer(serializers.ModelSerializer):
    label = serializers.CharField(read_only=True)

    class Meta:
        model = ChequeBank
        fields = [
            'id', 'name', 'bank_code', 'branch', 'branch_code', 'account_name', 'account_number',
            'notes', 'show_on_invoice', 'label', 'created_at',
        ]

    def validate(self, attrs):
        for key in ('name', 'bank_code', 'branch', 'branch_code', 'account_name', 'account_number'):
            if key in attrs:
                attrs[key] = _clean(attrs[key])
        get = lambda key: attrs.get(key, getattr(self.instance, key, '') if self.instance else '')
        if not get('name'):
            raise serializers.ValidationError({"name": "Bank name is required."})
        # The same bank can be listed twice for different branches or accounts.
        same = ChequeBank.objects.filter(
            name__iexact=get('name'), branch__iexact=get('branch'), account_number__iexact=get('account_number'),
        )
        if self.instance is not None:
            same = same.exclude(pk=self.instance.pk)
        if same.exists():
            raise serializers.ValidationError({"name": "This bank account is already in the list."})
        return attrs


MAX_BOOK_LEAVES = 1000


class ChequeBookSerializer(serializers.ModelSerializer):
    bank_label = serializers.CharField(source='bank.label', read_only=True)

    class Meta:
        model = ChequeBook
        fields = ['id', 'bank', 'bank_label', 'first_leaf', 'last_leaf', 'received_date', 'notes', 'created_at']

    def validate(self, attrs):
        get = lambda key: attrs.get(key, getattr(self.instance, key) if self.instance else None)
        first, last = str(get('first_leaf') or '').strip(), str(get('last_leaf') or '').strip()
        if not first.isdigit() or not last.isdigit():
            raise serializers.ValidationError({"first_leaf": "Leaf numbers must be digits only."})
        lo, hi = int(first), int(last)
        if lo > hi:
            raise serializers.ValidationError({"last_leaf": "The last leaf must come after the first."})
        if hi - lo + 1 > MAX_BOOK_LEAVES:
            raise serializers.ValidationError({"last_leaf": f"A book can't have more than {MAX_BOOK_LEAVES} leaves."})
        others = ChequeBook.objects.filter(bank=get('bank'))
        if self.instance is not None:
            others = others.exclude(pk=self.instance.pk)
        for other in others:
            if int(other.first_leaf) <= hi and lo <= int(other.last_leaf):
                raise serializers.ValidationError(
                    {"first_leaf": f"These leaves overlap the book {other.first_leaf}–{other.last_leaf}."}
                )
        attrs['first_leaf'], attrs['last_leaf'] = first, last
        return attrs


# --- QUOTATIONS ---
class QuotationItemSerializer(serializers.ModelSerializer):
    line_total = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    # Live from the catalogue, for the editor (stock check, cost, margin).
    # None for a line that isn't a catalogue part.
    current_stock = serializers.IntegerField(source='part.stock_qty', read_only=True, default=None)
    current_price = serializers.DecimalField(source='part.sell_price', max_digits=10, decimal_places=2, read_only=True, default=None)
    current_cost = serializers.DecimalField(source='part.buy_price', max_digits=10, decimal_places=2, read_only=True, default=None)

    class Meta:
        model = QuotationItem
        fields = [
            'id', 'part', 'description', 'part_number', 'brand', 'quantity', 'unit_price', 'discount',
            'unit_cost', 'warranty_months', 'availability', 'position', 'line_total',
            'current_stock', 'current_price', 'current_cost',
        ]


class QuotationSerializer(serializers.ModelSerializer):
    items = QuotationItemSerializer(many=True, read_only=True)
    valid_until = serializers.DateField(read_only=True)
    is_expired = serializers.BooleanField(read_only=True)

    class Meta:
        model = Quotation
        fields = [
            'id', 'quotation_number', 'customer', 'customer_name', 'customer_phone', 'customer_address',
            'vehicle_number', 'make_model', 'date', 'validity_days', 'valid_until', 'is_expired', 'status',
            'discount', 'notes', 'terms', 'show_bank_details', 'subtotal', 'total_amount', 'converted_at',
            'items', 'created_at', 'updated_at',
        ]
        read_only_fields = ['quotation_number', 'subtotal', 'total_amount', 'converted_at']
