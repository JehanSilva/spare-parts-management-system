import io
import json
import tempfile
import pandas as pd
from django.core.management import call_command
from django.test import TestCase
from django.test import override_settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.contrib.auth.models import User
from rest_framework.test import APIClient
from rest_framework import status
from django.urls import reverse
from django.utils import timezone
from datetime import date, timedelta
from decimal import Decimal
from .text import title_case_name
from .models import InterchangeGroup, Part, Vehicle, Supplier, Sale, SaleItem, ActiveCart, Employee, Attendance, Payroll, Holiday, RestockRecord, Customer, CustomerVehicle, Estimate, RepairService, VehicleInspection, inspection_overall_rating, PurchaseOrder, Quotation, ShopSettings

class PartMinimalAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.vehicle = Vehicle.objects.create(make="Toyota", model="Corolla", year=2020)
        self.part = Part.objects.create(
            name="Test Part",
            part_number="TP-123",
            brand="TestBrand",
            buy_price=10.00,
            sell_price=15.00,
            stock_qty=10,
            min_stock_level=5,
            rack_location="A1"
        )
        self.part.compatible_vehicles.add(self.vehicle)
        self.url = reverse('get_parts_minimal')

    def test_get_parts_minimal(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        # Check structure
        self.assertTrue(len(response.data) > 0)
        item = response.data[0]
        self.assertIn('part_number', item)
        self.assertIn('image', item)
        self.assertIn('compatible_vehicles', item)
        self.assertEqual(item['part_number'], "TP-123")
        self.assertEqual(len(item['compatible_vehicles']), 1)
        self.assertEqual(item['compatible_vehicles'][0]['make'], "Toyota")


class BulkUploadAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        # Create a user and authenticate
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        
        self.url = reverse('bulk_upload_parts')
        # Create an existing part to test update logic
        self.existing_part = Part.objects.create(
            name="Old Name",
            part_number="B110G0131",
            brand="Old Brand",
            buy_price=500.00,
            sell_price=800.00,
            stock_qty=10,
            min_stock_level=5,
            rack_location="Old Location"
        )
        
    def test_bulk_upload_excel(self):
        # Create a mock Excel sheet in memory
        data = {
            'Part Name': ['Cworks Oil Filter', 'New Part Test'],
            'Part Number': ['B110G0131', 'B16019120'],
            'Brand': ['Cworks', 'TestBrand'],
            'Supplier': ['Toyotsu Lanka (Pvt) Ltd', 'Test Supplier'],
            'Cost Price': [750.00, 150.00],
            'Selling Price': [1000.00, 200.00],
            'Current Stock': [6, 4],
            'Rack/Bin Location': ['Oil Filter Rack', 'Rack B'],
            'Fits Vehicles': ['Toyota Corolla (2020)', 'Toyota Corolla (2020), Honda Civic 2021']
        }
        df = pd.DataFrame(data)

        # Write to BytesIO
        excel_file = io.BytesIO()
        with pd.ExcelWriter(excel_file, engine='openpyxl') as writer:
            df.to_excel(writer, index=False)
        excel_file.seek(0)
        excel_file.name = 'test_parts.xlsx'

        # Upload
        response = self.client.post(self.url, {'file': excel_file}, format='multipart')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['created'], 1)

        # A part number that already exists must NOT be auto-merged — it should
        # come back as a conflict for the user to resolve, and stay untouched in the DB.
        self.assertEqual(len(response.data['conflicts']), 1)
        conflict = response.data['conflicts'][0]
        self.assertEqual(conflict['part_number'], 'B110G0131')
        self.assertEqual(conflict['existing']['name'], 'Old Name')
        self.assertEqual(conflict['existing']['brand'], 'Old Brand')
        self.assertEqual(float(conflict['existing']['buy_price']), 500.00)
        self.assertEqual(conflict['existing']['stock_qty'], 10)
        self.assertEqual(conflict['new']['name'], 'Cworks Oil Filter')
        self.assertEqual(conflict['new']['brand'], 'Cworks')
        self.assertEqual(float(conflict['new']['buy_price']), 750.00)
        self.assertEqual(conflict['new']['stock_qty'], 6)
        self.assertEqual(conflict['new']['compatible_vehicles'], ['Toyota Corolla (2020)'])

        self.existing_part.refresh_from_db()
        self.assertEqual(self.existing_part.name, 'Old Name')
        self.assertEqual(self.existing_part.stock_qty, 10)
        self.assertEqual(self.existing_part.compatible_vehicles.count(), 0)

        # Verify new part created (no conflict, so this goes in immediately)
        new_part = Part.objects.get(part_number='B16019120')
        self.assertEqual(new_part.name, 'New Part Test')
        self.assertEqual(new_part.brand, 'TestBrand')
        self.assertEqual(float(new_part.buy_price), 150.00)
        self.assertEqual(float(new_part.sell_price), 200.00)
        self.assertEqual(new_part.stock_qty, 4)
        self.assertEqual(new_part.rack_location, 'Rack B')
        self.assertEqual(new_part.supplier.name, 'Test Supplier')

        # Verify new part compatible vehicles
        self.assertEqual(new_part.compatible_vehicles.count(), 2)
        v_list = list(new_part.compatible_vehicles.all().order_by('make'))
        self.assertEqual(v_list[0].make, "Honda")
        self.assertEqual(v_list[0].model, "Civic")
        self.assertEqual(v_list[0].year, 2021)
        self.assertEqual(v_list[1].make, "Toyota")
        self.assertEqual(v_list[1].model, "Corolla")
        self.assertEqual(v_list[1].year, 2020)

        # Verify purchase history was recorded for the newly created part
        new_part_records = RestockRecord.objects.filter(part=new_part)
        self.assertEqual(new_part_records.count(), 1)
        self.assertEqual(new_part_records.first().quantity, 4)
        self.assertEqual(float(new_part_records.first().buy_price), 150.00)

        # The conflicting part wasn't touched, so no purchase history yet either
        self.assertEqual(RestockRecord.objects.filter(part=self.existing_part).count(), 0)

    def test_resolve_bulk_upload_conflicts(self):
        resolve_url = reverse('resolve_bulk_upload_conflicts')
        resolutions = [{
            'part_number': 'B110G0131',
            'name': 'Cworks Oil Filter',       # take "new" value
            'brand': 'Old Brand',              # keep "existing" value
            'supplier': 'Toyotsu Lanka (Pvt) Ltd',
            'buy_price': 750.00,
            'sell_price': 1000.00,
            'stock_qty': 999,                  # custom value (neither existing nor new)
            'rack_location': 'Oil Filter Rack',
            'compatible_vehicles': ['Toyota Corolla (2020)'],
        }]

        response = self.client.post(resolve_url, {'resolutions': resolutions}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['updated'], 1)

        self.existing_part.refresh_from_db()
        self.assertEqual(self.existing_part.name, 'Cworks Oil Filter')
        self.assertEqual(self.existing_part.brand, 'Old Brand')
        self.assertEqual(float(self.existing_part.buy_price), 750.00)
        self.assertEqual(float(self.existing_part.sell_price), 1000.00)
        self.assertEqual(self.existing_part.stock_qty, 999)
        self.assertEqual(self.existing_part.rack_location, 'Oil Filter Rack')
        self.assertEqual(self.existing_part.supplier.name, 'Toyotsu Lanka (Pvt) Ltd')
        self.assertEqual(self.existing_part.compatible_vehicles.count(), 1)
        v1 = self.existing_part.compatible_vehicles.first()
        self.assertEqual(v1.make, "Toyota")
        self.assertEqual(v1.model, "Corolla")
        self.assertEqual(v1.year, 2020)

        # Stock went from 10 -> 999, so the 989-unit increase should show up
        # in Purchase History just like a manual restock would.
        records = RestockRecord.objects.filter(part=self.existing_part)
        self.assertEqual(records.count(), 1)
        record = records.first()
        self.assertEqual(record.quantity, 989)
        self.assertEqual(float(record.buy_price), 750.00)
        self.assertEqual(record.supplier.name, 'Toyotsu Lanka (Pvt) Ltd')

    def test_resolve_bulk_upload_conflicts_no_stock_increase_skips_purchase_history(self):
        resolve_url = reverse('resolve_bulk_upload_conflicts')
        resolutions = [{
            'part_number': 'B110G0131',
            'name': 'Old Name',
            'brand': 'Old Brand',
            'supplier': '',
            'buy_price': 500.00,
            'sell_price': 800.00,
            'stock_qty': 10,  # unchanged from existing
            'rack_location': 'Old Location',
        }]

        response = self.client.post(resolve_url, {'resolutions': resolutions}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(RestockRecord.objects.filter(part=self.existing_part).count(), 0)


class PartNameTitleCaseTest(TestCase):
    """Part names are title-cased on every save, keeping abbreviations as typed."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="titleuser", password="password")
        self.client.force_authenticate(user=self.user)

    def test_rule(self):
        cases = {
            "brake pads": "Brake Pads",
            "cabin AC filter": "Cabin AC Filter",
            "CV joint boot": "CV Joint Boot",
            "headlight bulb (h4)": "Headlight Bulb (H4)",
            "anti-roll bar": "Anti-Roll Bar",
            "wiper blades size 26'": "Wiper Blades Size 26'",
            "driver's side mirror": "Driver's Side Mirror",
            "4wd hub": "4wd Hub",
            "BRAKE PADS": "BRAKE PADS",
            "  brake pads  ": "Brake Pads",
        }
        for typed, expected in cases.items():
            self.assertEqual(title_case_name(typed), expected, typed)

    def test_create_and_update_are_title_cased(self):
        part = Part.objects.create(name="front brake rotor", part_number="FBR-1", buy_price=1, sell_price=2)
        self.assertEqual(Part.objects.get(pk=part.pk).name, "Front Brake Rotor")

        part.name = "front brake rotor (left)"
        part.save()
        self.assertEqual(Part.objects.get(pk=part.pk).name, "Front Brake Rotor (Left)")

    def test_add_part_endpoint_title_cases(self):
        response = self.client.post(reverse('add_part'), {
            "name": "brake pads", "part_number": "BP-TC-1", "brand": "Toyota",
            "buy_price": "1000", "sell_price": "2000", "stock_qty": 3,
        }, format='multipart')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(Part.objects.get(part_number="BP-TC-1").name, "Brake Pads")

    def test_excel_import_title_cases_new_parts(self):
        df = pd.DataFrame({
            'Part Name': ['oxygen sensor (front)'],
            'Part Number': ['OS-TC-1'],
            'Brand': ['NTK'],
            'Cost Price': [100.0],
            'Selling Price': [200.0],
            'Current Stock': [2],
        })
        excel_file = io.BytesIO()
        with pd.ExcelWriter(excel_file, engine='openpyxl') as writer:
            df.to_excel(writer, index=False)
        excel_file.seek(0)
        excel_file.name = 'tc.xlsx'
        response = self.client.post(reverse('bulk_upload_parts'), {'file': excel_file}, format='multipart')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(Part.objects.get(part_number="OS-TC-1").name, "Oxygen Sensor (Front)")


class ResolveVehicleListAPITest(TestCase):
    """Typing a part's compatible vehicles as one comma-separated list."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="fitsuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.aqua = Vehicle.objects.create(make="Toyota", model="Aqua")

    def _resolve(self, text):
        response = self.client.post(reverse('resolve_vehicle_list'), {"text": text}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_reuses_existing_and_creates_new(self):
        data = self._resolve("Toyota Aqua, Honda Vezel")
        self.assertEqual([v['model'] for v in data['vehicles']], ["Aqua", "Vezel"])
        self.assertEqual(data['vehicles'][0]['id'], self.aqua.id)
        self.assertTrue(Vehicle.objects.filter(make="Honda", model="Vezel").exists())
        self.assertEqual(len(data['created']), 1)
        self.assertEqual(data['skipped'], [])

    def test_duplicates_collapse_and_new_names_are_title_cased(self):
        data = self._resolve("toyota aqua; TOYOTA AQUA\nhonda fit")
        self.assertEqual(len(data['vehicles']), 2)
        self.assertEqual(Vehicle.objects.filter(make__iexact="toyota", model__iexact="aqua").count(), 1)
        self.assertTrue(Vehicle.objects.filter(make="Honda", model="Fit").exists())

    def test_year_is_picked_up(self):
        data = self._resolve("Toyota Corolla (2018)")
        self.assertEqual(data['vehicles'][0]['year'], 2018)
        self.assertEqual(data['vehicles'][0]['model'], "Corolla")

    def test_a_make_alone_is_skipped(self):
        data = self._resolve("Toyota, Honda Vezel")
        self.assertEqual(data['skipped'], [{"text": "Toyota", "reason": "needs a make and a model"}])
        self.assertEqual(len(data['vehicles']), 1)


class PartCalculationAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        
        # Create vehicles
        self.vehicle1 = Vehicle.objects.create(make="Toyota", model="Corolla", year=2020)
        self.vehicle2 = Vehicle.objects.create(make="Honda", model="Civic", year=2021)
        
        # Create supplier
        self.supplier = Supplier.objects.create(name="Toyota Parts LK")
        
        # Create parts
        self.part1 = Part.objects.create(
            name="Oil Filter",
            part_number="OF-100",
            brand="Toyota Genuine",
            buy_price=1000.00,
            sell_price=1500.00,
            stock_qty=50,
            supplier=self.supplier
        )
        # Add compatible vehicles to part1 to test join/distinct
        self.part1.compatible_vehicles.add(self.vehicle1, self.vehicle2)
        
        # Create completed sales
        self.sale1 = Sale.objects.create(customer_name="Customer A", status="COMPLETED")
        self.sale_item1 = SaleItem.objects.create(
            sale=self.sale1,
            part=self.part1,
            quantity=2,
            unit_price=1500.00,
            discount=100.00
        )
        self.sale_item1.save()
        
        self.sale2 = Sale.objects.create(customer_name="Customer B", status="COMPLETED")
        self.sale_item2 = SaleItem.objects.create(
            sale=self.sale2,
            part=self.part1,
            quantity=3,
            unit_price=1500.00,
            discount=0.00
        )
        self.sale_item2.save()
        
        # Create cancelled sale (should be ignored)
        self.sale3 = Sale.objects.create(customer_name="Customer C", status="CANCELLED")
        self.sale_item3 = SaleItem.objects.create(
            sale=self.sale3,
            part=self.part1,
            quantity=5,
            unit_price=1500.00,
            discount=0.00
        )
        self.sale_item3.save()
        
        self.url = reverse('get_parts')

    def test_part_calculations(self):
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        
        # Find part1 in response
        part_data = next((p for p in response.data if p['part_number'] == "OF-100"), None)
        self.assertIsNotNone(part_data)
        
        # Check total_sold: should be 2 + 3 = 5 (ignores cancelled sale)
        self.assertEqual(part_data['total_sold'], 5)
        
        # Check total_revenue: should be (1500 - 100)*2 + (1500 - 0)*3 = 2800 + 4500 = 7300.00
        self.assertEqual(part_data['total_revenue'], 7300.00)
        
        # Check total_cost: should be 1000*2 + 1000*3 = 2000 + 3000 = 5000.00
        self.assertEqual(part_data['total_cost'], 5000.00)

    def test_part_calculations_with_search(self):
        # Search for Corolla, which joins compatible vehicles
        response = self.client.get(self.url, {'search': 'Corolla'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        
        # Find part1 in response
        part_data = next((p for p in response.data if p['part_number'] == "OF-100"), None)
        self.assertIsNotNone(part_data)
        
        # Check that calculations are still correct and not duplicated by the join/distinct
        self.assertEqual(part_data['total_sold'], 5)
        self.assertEqual(part_data['total_revenue'], 7300.00)
        self.assertEqual(part_data['total_cost'], 5000.00)

class ActiveCartAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        
        # Create an initial cart
        self.cart = ActiveCart.objects.create(
            id="cart_test_123",
            customer_name="Test Customer",
            vehicle_number="WP-1234",
            items=[{"id": "part-uuid", "quantity": 1}]
        )
        self.list_url = reverse('get_active_carts')
        self.sync_url = reverse('sync_active_carts')

    def test_get_active_carts(self):
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['id'], "cart_test_123")
        self.assertEqual(response.data[0]['customer_name'], "Test Customer")

    def test_sync_active_carts(self):
        # 1. Update existing and create new cart
        sync_payload = [
            {
                "id": "cart_test_123",
                "customer_name": "Test Customer Updated",
                "vehicle_number": "WP-1234",
                "items": [{"id": "part-uuid", "quantity": 2}]
            },
            {
                "id": "cart_new_456",
                "customer_name": "New Customer",
                "vehicle_number": "WP-5678",
                "items": []
            }
        ]
        
        response = self.client.post(self.sync_url, sync_payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(ActiveCart.objects.count(), 2)
        
        # Verify update
        updated_cart = ActiveCart.objects.get(id="cart_test_123")
        self.assertEqual(updated_cart.customer_name, "Test Customer Updated")
        self.assertEqual(updated_cart.items[0]['quantity'], 2)
        
        # Verify creation
        new_cart = ActiveCart.objects.get(id="cart_new_456")
        self.assertEqual(new_cart.customer_name, "New Customer")
        
        # 2. Sync again but omit cart_test_123 (it should be deleted)
        sync_payload_delete = [
            {
                "id": "cart_new_456",
                "customer_name": "New Customer",
                "vehicle_number": "WP-5678",
                "items": []
            }
        ]
        response = self.client.post(self.sync_url, sync_payload_delete, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(ActiveCart.objects.count(), 1)
        self.assertFalse(ActiveCart.objects.filter(id="cart_test_123").exists())


class EmployeeManagementAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.employee = Employee.objects.create(
            first_name="John",
            last_name="Doe",
            role="Mechanic",
            salary_type="DAILY",
            salary_rate=1500.00
        )
        self.list_url = reverse('get_employees')
        self.add_url = reverse('add_employee')
        self.update_url = reverse('update_employee', kwargs={'pk': self.employee.pk})
        self.delete_url = reverse('delete_employee', kwargs={'pk': self.employee.pk})

    def test_get_employees(self):
        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['first_name'], "John")

    def test_add_employee(self):
        payload = {
            "first_name": "Jane",
            "last_name": "Smith",
            "role": "Cashier",
            "salary_type": "MONTHLY",
            "salary_rate": 45000.00
        }
        response = self.client.post(self.add_url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Employee.objects.count(), 2)

    def test_update_employee(self):
        payload = {
            "first_name": "John",
            "last_name": "Doe Updated",
            "role": "Senior Mechanic",
            "salary_type": "DAILY",
            "salary_rate": 2000.00
        }
        response = self.client.put(self.update_url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.last_name, "Doe Updated")
        self.assertEqual(self.employee.role, "Senior Mechanic")

    def test_delete_employee(self):
        # Simply delete when no attendance
        response = self.client.delete(self.delete_url)
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(Employee.objects.count(), 0)

    def test_deactivate_employee_when_has_attendance(self):
        # Create an attendance record
        Attendance.objects.create(
            employee=self.employee,
            date="2026-05-26",
            status="PRESENT"
        )
        response = self.client.delete(self.delete_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.employee.refresh_from_db()
        self.assertFalse(self.employee.is_active)
        self.assertEqual(Employee.objects.count(), 1)


class DailyReportAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        
        self.part = Part.objects.create(
            name="Test Part",
            part_number="TP-999",
            brand="TestBrand",
            buy_price=100.00,
            sell_price=150.00,
            stock_qty=10
        )
        
        # Complete sale (set total_amount to 280.00 to match sale items total)
        self.sale = Sale.objects.create(customer_name="Test Cust", status="COMPLETED", total_amount=280.00)
        self.sale_item = SaleItem.objects.create(
            sale=self.sale,
            part=self.part,
            quantity=2,
            unit_price=150.00,
            discount=10.00
        )
        
        self.url = reverse('daily_report')

    def test_daily_report_metrics(self):
        from django.utils import timezone
        
        # Test with date parameter first
        date_str = timezone.localdate().strftime('%Y-%m-%d')
        response = self.client.get(self.url, {'date': date_str})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        
        # Calculations:
        # total_investment (COGS) = 100 * 2 = 200
        # revenue = (150 - 10) * 2 = 280
        # net profit = revenue - total_investment = 80
        # ROI % = (80 / 200) * 100 = 40.00%
        
        self.assertEqual(float(response.data['today_revenue']), 280.00)
        self.assertEqual(float(response.data['today_profit']), 80.00)
        self.assertEqual(float(response.data['total_investment']), 200.00)
        self.assertEqual(float(response.data['roi_percentage']), 40.00)

        # Also test without date parameter
        response_no_date = self.client.get(self.url)
        self.assertEqual(response_no_date.status_code, status.HTTP_200_OK)
        self.assertEqual(float(response_no_date.data['today_revenue']), 280.00)
        self.assertEqual(float(response_no_date.data['today_profit']), 80.00)
        self.assertEqual(float(response_no_date.data['total_investment']), 200.00)
        self.assertEqual(float(response_no_date.data['roi_percentage']), 40.00)

class DailyReportDetailsAPITest(TestCase):
    """Day boundaries, payments, cancellations and the average-day baseline."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="reportuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Filter", part_number="F-1", buy_price=600, sell_price=1000, stock_qty=50,
        )
        self.day = timezone.localdate() - timedelta(days=3)

    def _at(self, day, hour, minute=0):
        from datetime import datetime
        return timezone.make_aware(datetime.combine(day, datetime.min.time()).replace(hour=hour, minute=minute))

    def _sale(self, when, total=1000, paid=None, payment_status='PAID', status_='COMPLETED'):
        sale = Sale.objects.create(
            customer_name="C", vehicle_number="CAB-1", total_amount=total, created_at=when,
            payment_status=payment_status, amount_paid=total if paid is None else paid, status=status_,
        )
        SaleItem.objects.create(sale=sale, part=self.part, quantity=1, unit_price=total, discount=0)
        return sale

    def _report(self, day):
        response = self.client.get(reverse('daily_report'), {"date": day.isoformat()})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_just_after_local_midnight_counts_on_that_day(self):
        self._sale(self._at(self.day, 0, 30))
        data = self._report(self.day)
        self.assertEqual(data['today_sales_count'], 1)
        self.assertEqual(self._report(self.day - timedelta(days=1))['today_sales_count'], 0)

    def test_late_night_sale_profit_is_charted(self):
        self._sale(self._at(self.day, 22))
        hour = next(h for h in self._report(self.day)['chart_data'] if h['hour'] == '22:00')
        self.assertEqual(hour['revenue'], 1000)
        self.assertEqual(hour['profit'], 400)

    def test_credit_and_cancelled_sales(self):
        self._sale(self._at(self.day, 10), total=1000)
        self._sale(self._at(self.day, 11), total=2000, paid=500, payment_status='PARTIAL')
        self._sale(self._at(self.day, 12), total=5000, status_='CANCELLED')
        data = self._report(self.day)
        self.assertEqual(data['today_sales_count'], 2)
        self.assertEqual(float(data['today_revenue']), 3000)
        self.assertEqual(float(data['collected']), 1500)
        self.assertEqual(float(data['balance_due']), 1500)
        self.assertEqual(data['cancelled_count'], 1)
        self.assertEqual(len(data['sales']), 2)
        self.assertEqual(float(data['sales'][1]['balance_due']), 1500)

    def test_average_day_excludes_the_report_day(self):
        self._sale(self._at(self.day - timedelta(days=2), 10), total=1000)
        self._sale(self._at(self.day, 10), total=3000)
        data = self._report(self.day)
        # 1000 over the 2 days before the report day = 500/day.
        self.assertEqual(data['avg_daily_revenue'], 500)
        self.assertEqual(data['percentage_change'], 500)

    def test_no_baseline_without_earlier_sales(self):
        self._sale(self._at(self.day, 10))
        data = self._report(self.day)
        self.assertIsNone(data['avg_daily_revenue'])
        self.assertIsNone(data['percentage_change'])


class MonthlyReportAPITest(TestCase):
    """Month totals, boundaries, best sellers, comparison and salaries."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="monthuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(name="Filter", part_number="F-1", buy_price=600, sell_price=1000, stock_qty=500)
        self.pad = Part.objects.create(name="Brake Pad", part_number="BP-1", buy_price=300, sell_price=500, stock_qty=500)

    def _at(self, y, m, d, hour=10, minute=0):
        from datetime import datetime
        return timezone.make_aware(datetime(y, m, d, hour, minute))

    def _sale(self, when, part=None, qty=1, unit=1000, paid=None, status_='COMPLETED', labour=0):
        part = part or self.part
        total = unit * qty + labour
        sale = Sale.objects.create(
            customer_name="C", vehicle_number="CAB-1", total_amount=total, created_at=when,
            amount_paid=total if paid is None else paid, status=status_,
        )
        SaleItem.objects.create(sale=sale, part=part, quantity=qty, unit_price=unit, discount=0)
        if labour:
            SaleItem.objects.create(sale=sale, item_type='LABOR', description="Service", quantity=1, unit_price=labour, discount=0)
        return sale

    def _report(self, month, year):
        response = self.client.get(reverse('monthly_report'), {"month": month, "year": year})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_totals_match_the_daily_reports(self):
        self._sale(self._at(2026, 2, 3), qty=2)
        self._sale(self._at(2026, 2, 3, 15), part=self.pad, unit=500, paid=200, labour=1500)
        self._sale(self._at(2026, 2, 17), qty=1)
        data = self._report(2, 2026)

        days = [self.client.get(reverse('daily_report'), {"date": d}).data for d in ("2026-02-03", "2026-02-17")]
        for key in ("today_revenue", "today_profit", "collected", "balance_due", "total_investment", "labor_revenue"):
            self.assertEqual(Decimal(str(data[key])), sum(Decimal(str(d[key])) for d in days), key)
        self.assertEqual(data['today_sales_count'], 3)
        self.assertEqual(data['days_with_sales'], 2)
        self.assertEqual(len(data['daily']), 28)
        self.assertEqual(data['daily'][2]['sales'], 2)
        self.assertEqual(data['best_day']['date'], "2026-02-03")

    def test_month_boundaries_are_local_and_cancelled_excluded(self):
        self._sale(self._at(2026, 3, 1, 0, 15))        # just after local midnight on the 1st
        self._sale(self._at(2026, 3, 31, 23, 45))      # late on the last day
        self._sale(self._at(2026, 4, 1, 0, 5))         # next month
        self._sale(self._at(2026, 3, 10), status_='CANCELLED')
        data = self._report(3, 2026)
        self.assertEqual(data['today_sales_count'], 2)
        self.assertEqual(data['cancelled_count'], 1)
        self.assertEqual(data['daily'][0]['sales'], 1)
        self.assertEqual(data['daily'][30]['sales'], 1)

    def test_top_parts_by_quantity_without_labour(self):
        self._sale(self._at(2026, 2, 5), part=self.pad, qty=5, unit=500, labour=2000)
        self._sale(self._at(2026, 2, 6), qty=2)
        data = self._report(2, 2026)
        self.assertEqual([p['part_number'] for p in data['top_parts']], ["BP-1", "F-1"])
        self.assertEqual(data['top_parts'][0]['quantity'], 5)
        self.assertEqual(Decimal(str(data['top_parts'][0]['profit'])), Decimal('1000'))
        self.assertEqual(Decimal(str(data['labor_revenue'])), Decimal('2000'))

    def test_previous_month_comparison(self):
        from datetime import date
        from unittest import mock
        self._sale(self._at(2026, 2, 5), unit=1000)
        self._sale(self._at(2026, 2, 20), unit=4000)    # after the 10th: left out of a partial comparison
        self._sale(self._at(2026, 3, 4), unit=1500)
        with mock.patch('django.utils.timezone.localdate', return_value=date(2026, 3, 10)):
            data = self._report(3, 2026)
        prev = data['previous']
        self.assertTrue(data['is_current_month'])
        self.assertEqual((prev['month'], prev['through_day'], prev['partial']), (2, 10, True))
        self.assertEqual(Decimal(str(prev['revenue'])), Decimal('1000'))
        self.assertEqual(prev['revenue_change'], 50.0)

        full = self._report(3, 2026)
        self.assertFalse(full['previous']['partial'])
        self.assertEqual(Decimal(str(full['previous']['revenue'])), Decimal('5000'))

        self.assertIsNone(self._report(2, 2026)['previous']['revenue'])
        self.assertIsNone(self._report(2, 2026)['previous']['revenue_change'])

    def test_salaries_from_saved_payroll(self):
        from datetime import date
        self._sale(self._at(2026, 2, 5), qty=100)        # profit 40,000
        emp = Employee.objects.create(first_name="A", last_name="B", salary_type="MONTHLY", salary_rate=30000,
                                      date_joined=date(2025, 1, 1), working_days=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])
        Payroll.objects.create(employee=emp, month=2, year=2026, earnings=30000, allowances=2000, deductions=500,
                               advances=10000, epf_employee=2400, epf_employer=3600, etf_employer=900, status='PAID')
        data = self._report(2, 2026)
        # 30000 + 2000 - 500 gross + 4500 employer; the advance isn't a cost.
        self.assertEqual(Decimal(str(data['salary_cost'])), Decimal('36000'))
        self.assertEqual(data['salary_source'], 'payroll')
        self.assertEqual(data['salaries_paid_count'], 1)
        self.assertEqual(Decimal(str(data['profit_after_salaries'])), Decimal('4000'))
        self.assertEqual(data['profit_after_salaries_margin'], 4.0)    # 4000 of 100,000 revenue

    def test_salaries_estimated_without_saving_and_mixed(self):
        from datetime import date
        weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
        Employee.objects.create(first_name="Day", last_name="Worker", salary_type="DAILY", salary_rate=1000,
                                        date_joined=date(2025, 1, 1), working_days=weekdays)
        data = self._report(2, 2026)
        self.assertEqual(data['salary_source'], 'estimate')
        self.assertEqual(Decimal(str(data['salary_cost'])), Decimal('20000'))   # 20 weekdays in Feb 2026
        self.assertEqual(Decimal(str(data['profit_after_salaries'])), Decimal('-20000'))
        self.assertFalse(Payroll.objects.exists())

        other = Employee.objects.create(first_name="Paid", last_name="Monthly", salary_type="MONTHLY", salary_rate=50000,
                                        date_joined=date(2025, 1, 1), working_days=weekdays)
        Payroll.objects.create(employee=other, month=2, year=2026, earnings=50000)
        data = self._report(2, 2026)
        self.assertEqual(data['salary_source'], 'mixed')
        self.assertEqual({r['source'] for r in data['salary_breakdown']}, {'ESTIMATED', 'CALCULATED'})
        self.assertEqual(Decimal(str(data['salary_cost'])), Decimal('70000'))
        # Someone who joined after the month isn't counted.
        Employee.objects.create(first_name="New", last_name="Hire", salary_type="DAILY", salary_rate=1000,
                                date_joined=date(2026, 5, 1), working_days=weekdays)
        self.assertEqual(len(self._report(2, 2026)['salary_breakdown']), 2)
        self.assertEqual(Payroll.objects.count(), 1)

    def test_bad_month(self):
        response = self.client.get(reverse('monthly_report'), {"month": 13, "year": 2026})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class SaleCostSnapshotTest(TestCase):
    """Profit uses the cost at the time of sale, not the part's current cost."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="costuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Coil", part_number="C-1", buy_price=600, sell_price=1000, stock_qty=10,
        )

    def test_cost_is_snapshotted_and_survives_a_buy_price_change(self):
        response = self.client.post(reverse('create_sale'), {
            "customer_name": "A", "vehicle_number": "CAB-9",
            "items": [
                {"part_id": str(self.part.id), "quantity": 2, "unit_price": 1000, "discount": 0},
                {"item_type": "LABOR", "description": "Fitting", "quantity": 1, "unit_price": 500, "discount": 0},
            ],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        part_line = sale.items.get(item_type='PART')
        self.assertEqual(part_line.unit_cost, 600)
        self.assertEqual(sale.items.get(item_type='LABOR').unit_cost, 0)

        # A later restock re-averages the part's cost.
        self.part.buy_price = 900
        self.part.save()

        report = self.client.get(reverse('daily_report')).data
        # (1000-600)*2 + 500 labour = 1300, unaffected by the new 900 cost.
        self.assertEqual(float(report['today_profit']), 1300)
        self.assertEqual(float(report['total_investment']), 1200)

        stats = self.client.get(reverse('dashboard_stats')).data
        self.assertEqual(float(stats['total_profit']), 1300)


class HolidayAndCalendarAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        
        self.employee = Employee.objects.create(
            first_name="Jane",
            last_name="Doe",
            role="Accountant",
            salary_type="MONTHLY",
            salary_rate=60000.00,
            working_days=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
        )
        
    def test_employee_working_days(self):
        self.assertEqual(self.employee.working_days, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])
        
    def test_get_employee_attendance(self):
        Attendance.objects.create(
            employee=self.employee,
            date="2026-05-01",
            status="PRESENT",
            notes="On time"
        )
        url = reverse('get_employee_attendance', kwargs={'pk': self.employee.pk})
        response = self.client.get(url, {"month": 5, "year": 2026})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['status'], 'PRESENT')
        
    def test_holiday_crud(self):
        list_url = reverse('get_holidays')
        add_url = reverse('add_holiday')
        
        # 1. List
        response = self.client.get(list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 0)
        
        # 2. Add
        add_payload = {
            "date": "2026-05-01",
            "name": "May Day"
        }
        response = self.client.post(add_url, add_payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Holiday.objects.count(), 1)
        holiday_id = response.data['id']
        
        # 3. List again
        response = self.client.get(list_url)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['name'], "May Day")
        
        # 4. Delete
        delete_url = reverse('delete_holiday', kwargs={'pk': holiday_id})
        response = self.client.delete(delete_url)
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(Holiday.objects.count(), 0)


class SalePaymentAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.part = Part.objects.create(
            name="Brake Pad",
            part_number="BP-100",
            buy_price=500,
            sell_price=1000,
            stock_qty=10,
        )

    def _sale_payload(self, **overrides):
        payload = {
            "customer_name": "John Doe",
            "vehicle_number": "ABC-1234",
            "items": [
                {"part_id": str(self.part.id), "quantity": 2, "unit_price": 1000, "discount": 0}
            ],
        }
        payload.update(overrides)
        return payload

    def test_full_payment_sale(self):
        response = self.client.post(reverse('create_sale'), self._sale_payload(payment_status="PAID"), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual(sale.payment_status, "PAID")
        self.assertEqual(sale.amount_paid, sale.total_amount)

    def test_payment_method_cash_and_card(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="PAID", payment_method="card", payment_reference="AUTH 4411"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['payment_method'], "CARD")
        self.assertEqual(response.data['payment_reference'], "AUTH 4411")
        self.assertEqual(response.data['cheque_number'], "")

    def test_payment_method_cheque_details_saved(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(
                payment_status="PAID", payment_method="CHEQUE",
                cheque_number="004512", cheque_bank="BOC Kandy", cheque_date="2026-12-30",
            ),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual((sale.payment_method, sale.cheque_number, sale.cheque_bank), ("CHEQUE", "004512", "BOC Kandy"))
        self.assertEqual(str(sale.cheque_date), "2026-12-30")

    def test_cheque_without_number_rejected(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="PAID", payment_method="CHEQUE", cheque_bank="BOC"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Sale.objects.count(), 0)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 10)

    def test_unknown_payment_method_rejected(self):
        response = self.client.post(
            reverse('create_sale'), self._sale_payload(payment_method="BITCOIN"), format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_settlements_record_each_payment_method(self):
        from inventory.models import SalePayment
        sale_id = self.client.post(
            reverse('create_sale'), self._sale_payload(payment_status="CREDIT"), format='json'
        ).data['id']
        url = reverse('mark_sale_paid', kwargs={'pk': sale_id})
        r1 = self.client.post(url, {"amount": "500", "payment_method": "BANK_TRANSFER", "payment_reference": "TRF-9"}, format='json')
        self.assertEqual(r1.status_code, status.HTTP_200_OK)
        self.assertEqual(r1.data['payment_status'], "PARTIAL")
        r2 = self.client.post(url, {"payment_method": "CHEQUE", "cheque_number": "778", "cheque_bank": "HNB"}, format='json')
        self.assertEqual(r2.data['payment_status'], "PAID")
        self.assertEqual([(p['payment_method'], p['amount']) for p in r2.data['payments']],
                         [("BANK_TRANSFER", "500.00"), ("CHEQUE", "1500.00")])
        self.assertEqual(SalePayment.objects.get(payment_method="CHEQUE").cheque_number, "778")

    def test_settlement_cheque_without_number_rejected(self):
        sale_id = self.client.post(
            reverse('create_sale'), self._sale_payload(payment_status="CREDIT"), format='json'
        ).data['id']
        r = self.client.post(reverse('mark_sale_paid', kwargs={'pk': sale_id}), {"payment_method": "CHEQUE"}, format='json')
        self.assertEqual(r.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Sale.objects.get(pk=sale_id).payment_status, "CREDIT")

    def test_full_credit_sale_records_no_method(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="CREDIT", payment_method="CASH"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['payment_method'], "")

    def test_full_credit_sale(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="CREDIT", credit_note="Pay next week"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual(sale.payment_status, "CREDIT")
        self.assertEqual(sale.amount_paid, 0)

    def test_partial_payment_sale(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="PARTIAL", amount_paid="800.00", credit_note="Rest by Friday"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual(sale.payment_status, "PARTIAL")
        self.assertEqual(float(sale.amount_paid), 800.0)
        self.assertEqual(float(sale.total_amount), 2000.0)

    def test_partial_payment_rejects_invalid_amount(self):
        # Amount paid must be > 0 and < total (2000)
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="PARTIAL", amount_paid="2000.00"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="PARTIAL", amount_paid="0"),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_mark_partial_sale_as_paid_settles_balance(self):
        create_resp = self.client.post(
            reverse('create_sale'),
            self._sale_payload(payment_status="PARTIAL", amount_paid="800.00"),
            format='json',
        )
        sale_id = create_resp.data['id']

        mark_paid_resp = self.client.post(reverse('mark_sale_paid', kwargs={'pk': sale_id}))
        self.assertEqual(mark_paid_resp.status_code, status.HTTP_200_OK)

        sale = Sale.objects.get(pk=sale_id)
        self.assertEqual(sale.payment_status, "PAID")
        self.assertEqual(sale.amount_paid, sale.total_amount)
        self.assertIsNotNone(sale.credit_settled_at)


class RaisedPriceSaleAPITest(TestCase):
    """A cashier can raise a part's price for one sale; the catalog price is
    kept on the sale line and the part itself is left unchanged."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Ignition Coil", part_number="IC-1", buy_price=9000, sell_price=12000, stock_qty=5,
        )

    def _post(self, item):
        payload = {"customer_name": "A", "vehicle_number": "KS-6385",
                   "items": [{"part_id": str(self.part.id), "quantity": 2, "discount": 0, **item}]}
        return self.client.post(reverse('create_sale'), payload, format='json')

    def test_raised_price_is_charged_and_list_price_recorded(self):
        response = self._post({"unit_price": 13500, "list_price": 12000})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        line = sale.items.get()
        self.assertEqual(line.unit_price, 13500)
        self.assertEqual(line.list_price, 12000)
        self.assertEqual(sale.total_amount, 27000)
        self.assertEqual(response.data['items'][0]['list_price'], '12000.00')
        self.part.refresh_from_db()
        self.assertEqual(self.part.sell_price, 12000)

    def test_list_price_falls_back_to_catalog_price(self):
        response = self._post({"unit_price": 12000})
        line = Sale.objects.get(pk=response.data['id']).items.get()
        self.assertEqual(line.list_price, 12000)


class BackdatedSaleAPITest(TestCase):
    """A job billed days late has to be recorded on the day it happened."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="backdateuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-100", buy_price=500, sell_price=1000, stock_qty=10,
        )

    def _payload(self, **overrides):
        payload = {
            "customer_name": "John Doe",
            "vehicle_number": "ABC-1234",
            "items": [
                {"part_id": str(self.part.id), "quantity": 2, "unit_price": 1000, "discount": 0}
            ],
        }
        payload.update(overrides)
        return payload

    def _create(self, **overrides):
        return self.client.post(reverse('create_sale'), self._payload(**overrides), format='json')

    def test_sale_defaults_to_now(self):
        response = self._create()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertLess((timezone.now() - sale.created_at).total_seconds(), 60)

    def test_a_plain_date_backdates_the_sale(self):
        target = (timezone.localtime() - timedelta(days=9)).date()
        response = self._create(created_at=target.isoformat())
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual(timezone.localtime(sale.created_at).date(), target)

    def test_a_bare_date_keeps_the_current_time_of_day(self):
        """Midnight would both mis-sort the sale and dent the busiest-hours chart."""
        target = (timezone.localtime() - timedelta(days=3)).date()
        response = self._create(created_at=target.isoformat())
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual(
            timezone.localtime(sale.created_at).hour, timezone.localtime().hour
        )

    def test_a_full_timestamp_is_accepted(self):
        stamp = timezone.now() - timedelta(days=2, hours=4)
        response = self._create(created_at=stamp.isoformat())
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertLess(abs((sale.created_at - stamp).total_seconds()), 2)

    def test_a_future_date_is_rejected(self):
        tomorrow = (timezone.localtime() + timedelta(days=1)).date()
        response = self._create(created_at=tomorrow.isoformat())
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Sale.objects.count(), 0)
        # Nothing half-done: the stock check runs before the sale is written.
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 10)

    def test_rubbish_date_is_rejected(self):
        response = self._create(created_at="last tuesday")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Sale.objects.count(), 0)

    def test_blank_date_falls_back_to_now(self):
        response = self._create(created_at="")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        sale = Sale.objects.get(pk=response.data['id'])
        self.assertLess((timezone.now() - sale.created_at).total_seconds(), 60)

    def test_an_existing_sale_can_be_moved_to_another_day(self):
        sale = Sale.objects.get(pk=self._create().data['id'])
        target = (timezone.localtime() - timedelta(days=5)).date()
        response = self.client.patch(
            reverse('update_sale', args=[sale.id]),
            {"created_at": target.isoformat()},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        sale.refresh_from_db()
        self.assertEqual(timezone.localtime(sale.created_at).date(), target)

    def test_editing_other_fields_leaves_the_date_alone(self):
        sale = Sale.objects.get(pk=self._create().data['id'])
        original = sale.created_at
        response = self.client.patch(
            reverse('update_sale', args=[sale.id]),
            {"customer_name": "Jane Doe"},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        sale.refresh_from_db()
        self.assertEqual(sale.created_at, original)
        self.assertEqual(sale.customer_name, "Jane Doe")

    def test_a_sale_cannot_be_moved_into_the_future(self):
        sale = Sale.objects.get(pk=self._create().data['id'])
        original = sale.created_at
        response = self.client.patch(
            reverse('update_sale', args=[sale.id]),
            {"created_at": (timezone.localtime() + timedelta(days=2)).date().isoformat()},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        sale.refresh_from_db()
        self.assertEqual(sale.created_at, original)

    def test_a_backdated_sale_lands_in_that_day_report(self):
        """The whole point: the daily figures follow the sale to its real date."""
        target = timezone.localtime() - timedelta(days=4)
        self._create(created_at=target.date().isoformat())
        response = self.client.get(
            reverse('daily_report'), {"date": target.date().isoformat()}
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(float(response.data['today_revenue']), 2000.0)
        self.assertEqual(response.data['today_sales_count'], 1)

        # ...and correspondingly is absent from today's.
        today = self.client.get(reverse('daily_report'))
        self.assertEqual(today.data['today_sales_count'], 0)


class ReverseSaleAPITest(TestCase):
    """Reverse & Redo rebuilds a sale as a POS cart — on the sale's own date."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="reverseuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-200", buy_price=500, sell_price=1000, stock_qty=10,
        )

    def _sale(self, created_at=None, **extra):
        payload = {
            "customer_name": "John Doe",
            "vehicle_number": "ABC-1234",
            "items": [{"part_id": str(self.part.id), "quantity": 2, "unit_price": 1000, "discount": 0}],
            **extra,
        }
        if created_at:
            payload["created_at"] = created_at.isoformat()
        response = self.client.post(reverse('create_sale'), payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        return response.data['id']

    def _reverse(self, sale_id):
        return self.client.post(reverse('reverse_sale', args=[sale_id]))

    def test_reversed_cart_keeps_the_original_sale_date(self):
        day = (timezone.localtime() - timedelta(days=4)).date()
        response = self._reverse(self._sale(created_at=day))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['sale_date'], day.isoformat())
        self.assertEqual(ActiveCart.objects.get(pk=response.data['id']).sale_date, day)

    def test_reversing_todays_sale_leaves_the_date_unset(self):
        response = self._reverse(self._sale())
        self.assertIsNone(response.data['sale_date'])

    def test_partial_payment_is_carried_into_the_cart(self):
        sale_id = self._sale(payment_status="PARTIAL", amount_paid=500, credit_note="Balance on Friday")
        response = self._reverse(sale_id)
        self.assertEqual(response.data['payment_mode'], "PARTIAL")
        self.assertEqual(response.data['partial_amount_paid'], "500")
        self.assertEqual(response.data['credit_note'], "Balance on Friday")

    def test_full_credit_is_carried_into_the_cart(self):
        sale_id = self._sale(payment_status="CREDIT", credit_note="Pays end of month")
        response = self._reverse(sale_id)
        self.assertEqual(response.data['payment_mode'], "CREDIT")
        self.assertEqual(response.data['partial_amount_paid'], "")
        self.assertEqual(response.data['credit_note'], "Pays end of month")

    def test_paid_sale_comes_back_as_paid(self):
        response = self._reverse(self._sale())
        self.assertEqual(response.data['payment_mode'], "PAID")
        self.assertEqual(response.data['credit_note'], "")

    def test_reversing_restores_stock_and_removes_the_sale(self):
        sale_id = self._sale()
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 8)

        self._reverse(sale_id)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 10)
        self.assertFalse(Sale.objects.filter(pk=sale_id).exists())


class VehicleSuggestAPITest(TestCase):
    """The POS plate dropdown: registered plates starting with what's typed."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="suggestuser", password="password")
        self.client.force_authenticate(user=self.user)
        owner = Customer.objects.create(name_prefix="Mr.", name="Jehan Silva")
        CustomerVehicle.objects.create(vehicle_number="KT-8352", make="Perodua", model="Viva Elite", customer=owner)
        CustomerVehicle.objects.create(vehicle_number="KT-0000", make="Toyota", model="Aqua")
        CustomerVehicle.objects.create(vehicle_number="KS-0000", make="Honda", model="Vezel")

    def _suggest(self, q):
        response = self.client.get(reverse('suggest_vehicles'), {'q': q})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_prefix_match(self):
        plates = [v['vehicle_number'] for v in self._suggest("KT")]
        self.assertEqual(plates, ["KT-0000", "KT-8352"])

    def test_spaces_dashes_and_case_are_ignored(self):
        for typed in ("kt-8", "KT8", "kt 83"):
            self.assertEqual([v['vehicle_number'] for v in self._suggest(typed)], ["KT-8352"], typed)

    def test_owner_name_when_linked(self):
        by_plate = {v['vehicle_number']: v for v in self._suggest("KT")}
        self.assertEqual(by_plate["KT-8352"]['owner_name'], "Mr. Jehan Silva")
        self.assertEqual(by_plate["KT-8352"]['make'], "Perodua")
        self.assertIsNone(by_plate["KT-0000"]['owner_name'])

    def test_empty_query_returns_nothing(self):
        self.assertEqual(self._suggest(""), [])
        self.assertEqual(self._suggest(" - "), [])

    def test_results_are_capped(self):
        for i in range(12):
            CustomerVehicle.objects.create(vehicle_number=f"CAB-{i:04d}")
        self.assertEqual(len(self._suggest("CAB")), 8)


class SaleMileageSyncAPITest(TestCase):
    """
    Completing a POS sale should keep CustomerVehicle.current_mileage in sync:
    normally only advancing it forward, but overwriting it when the frontend
    confirms the user explicitly chose to override a lower reading.
    """
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.part = Part.objects.create(
            name="Brake Pad",
            part_number="BP-100",
            buy_price=500,
            sell_price=1000,
            stock_qty=10,
        )
        self.vehicle = CustomerVehicle.objects.create(vehicle_number="ABC-1234", current_mileage=50000)

    def _sale_payload(self, **overrides):
        payload = {
            "customer_name": "John Doe",
            "vehicle_number": "ABC-1234",
            "items": [
                {"part_id": str(self.part.id), "quantity": 1, "unit_price": 1000, "discount": 0}
            ],
        }
        payload.update(overrides)
        return payload

    def test_higher_mileage_updates_vehicle_registry(self):
        response = self.client.post(reverse('create_sale'), self._sale_payload(mileage=55000), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.current_mileage, 55000)

    def test_lower_mileage_without_force_is_ignored(self):
        response = self.client.post(reverse('create_sale'), self._sale_payload(mileage=40000), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.current_mileage, 50000)

    def test_lower_mileage_with_force_overrides_vehicle_registry(self):
        response = self.client.post(
            reverse('create_sale'),
            self._sale_payload(mileage=40000, force_mileage_update=True),
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.current_mileage, 40000)

    def test_recording_a_reading_stamps_when_it_was_taken(self):
        registered_at = self.vehicle.mileage_updated_at
        self.assertIsNotNone(registered_at)  # stamped when the vehicle was created

        self.client.post(reverse('create_sale'), self._sale_payload(mileage=55000), format='json')
        self.vehicle.refresh_from_db()
        self.assertGreater(self.vehicle.mileage_updated_at, registered_at)

    def test_ignored_reading_does_not_restamp_the_date(self):
        # A lower reading is discarded, so the recorded date must stay put —
        # otherwise the bill would claim a stale figure was just taken.
        self.client.post(reverse('create_sale'), self._sale_payload(mileage=55000), format='json')
        self.vehicle.refresh_from_db()
        first_stamp = self.vehicle.mileage_updated_at

        self.client.post(reverse('create_sale'), self._sale_payload(mileage=40000), format='json')
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.mileage_updated_at, first_stamp)
        self.assertEqual(self.vehicle.current_mileage, 55000)

    def test_editing_the_registry_stamps_the_reading_but_other_edits_do_not(self):
        url = reverse('update_customer_vehicle', kwargs={'vehicle_pk': self.vehicle.pk})

        self.client.patch(url, {"current_mileage": 60000}, format='json')
        self.vehicle.refresh_from_db()
        stamped = self.vehicle.mileage_updated_at
        self.assertIsNotNone(stamped)

        # Changing something unrelated must leave the reading's date alone.
        self.client.patch(url, {"color": "Pearl White"}, format='json')
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.mileage_updated_at, stamped)


class SaleVehicleDetailsTest(TestCase):
    """
    The printed bill needs the vehicle's make/model and last known odometer
    reading, none of which live on Sale — it only stores the plate as free text.
    """
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-100", buy_price=500, sell_price=1000, stock_qty=10,
        )
        self.vehicle = CustomerVehicle.objects.create(
            vehicle_number="KT-8352", make="Perodua", model="Viva Elite", current_mileage=50120,
        )

    def _create_sale(self, **overrides):
        payload = {
            "customer_name": "John Doe",
            "vehicle_number": "KT-8352",
            "items": [
                {"part_id": str(self.part.id), "quantity": 1, "unit_price": 1000, "discount": 0}
            ],
        }
        payload.update(overrides)
        return self.client.post(reverse('create_sale'), payload, format='json')

    def test_create_response_carries_the_vehicle_for_the_printed_bill(self):
        response = self._create_sale()
        details = response.data['vehicle_details']
        self.assertEqual(details['make'], "Perodua")
        self.assertEqual(details['model'], "Viva Elite")
        self.assertEqual(details['current_mileage'], 50120)

    def test_sales_list_resolves_the_plate_case_insensitively(self):
        self._create_sale(vehicle_number="kt-8352")
        response = self.client.get(reverse('get_all_sales'))
        self.assertEqual(response.data[0]['vehicle_details']['make'], "Perodua")

    def test_unregistered_plate_has_no_details(self):
        self._create_sale(vehicle_number="ZZZ-9999")
        response = self.client.get(reverse('get_all_sales'))
        self.assertIsNone(response.data[0]['vehicle_details'])

    def test_a_job_without_a_reading_still_exposes_the_last_known_one(self):
        # The bill falls back to this, dated mileage_updated_at.
        self._create_sale()

        response = self.client.get(reverse('get_all_sales'))
        sale = response.data[0]
        self.assertIsNone(sale['mileage'])
        self.assertEqual(sale['vehicle_details']['current_mileage'], 50120)
        self.assertIsNotNone(sale['vehicle_details']['mileage_updated_at'])

    def test_the_registry_is_resolved_in_one_query_for_the_whole_list(self):
        for _ in range(4):
            self._create_sale()

        with CaptureQueriesContext(connection) as captured:
            self.client.get(reverse('get_all_sales'))

        registry_queries = [
            q for q in captured.captured_queries if 'inventory_customervehicle' in q['sql']
        ]
        self.assertEqual(len(registry_queries), 1, "vehicle_details must not query per sale")


class RestockPrimarySupplierTest(TestCase):
    """The part's supplier should track whoever it was most recently bought from."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="restockuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.old_supplier = Supplier.objects.create(name="Old Supplier")
        self.new_supplier = Supplier.objects.create(name="New Supplier")
        self.part = Part.objects.create(
            name="Radiator Cap",
            part_number="DN-RC004",
            brand="Denso",
            buy_price=750.00,
            sell_price=1100.00,
            stock_qty=10,
            supplier=self.old_supplier,
        )
        self.url = reverse('restock_part', args=[self.part.id])

    def test_restock_updates_primary_supplier(self):
        response = self.client.post(self.url, {
            "entries": [{"supplier_id": self.new_supplier.id, "quantity": 5, "buy_price": "800.00"}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(self.part.supplier, self.new_supplier)

    def test_last_entry_with_a_supplier_wins(self):
        response = self.client.post(self.url, {
            "entries": [
                {"supplier_id": self.old_supplier.id, "quantity": 3, "buy_price": "790.00"},
                {"supplier_id": self.new_supplier.id, "quantity": 2, "buy_price": "810.00"},
            ],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(self.part.supplier, self.new_supplier)

    def test_unknown_supplier_leaves_existing_one_intact(self):
        response = self.client.post(self.url, {
            "entries": [{"quantity": 5, "buy_price": "800.00"}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(self.part.supplier, self.old_supplier)

    def test_restock_still_updates_stock_and_average_cost(self):
        response = self.client.post(self.url, {
            "entries": [{"supplier_id": self.new_supplier.id, "quantity": 10, "buy_price": "850.00"}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 20)
        # (10 × 750 + 10 × 850) / 20 = 800
        self.assertEqual(float(self.part.buy_price), 800.00)

    def _restock(self, supplier, restock_date=None):
        payload = {"entries": [{"supplier_id": supplier.id, "quantity": 2, "buy_price": "800.00"}]}
        if restock_date:
            payload["restock_date"] = restock_date
        return self.client.post(self.url, payload, format='json')

    def test_back_dated_restock(self):
        from .models import RestockRecord
        day = timezone.localdate() - timedelta(days=5)
        response = self._restock(self.new_supplier, day.isoformat())
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        record = RestockRecord.objects.get(part=self.part)
        self.assertEqual(timezone.localtime(record.restocked_at).date(), day)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 12)

    def test_today_or_no_date_is_now(self):
        from .models import RestockRecord
        self._restock(self.new_supplier, timezone.localdate().isoformat())
        record = RestockRecord.objects.get(part=self.part)
        self.assertLess(abs((timezone.now() - record.restocked_at).total_seconds()), 60)

    def test_entry_invoice_number_and_notes_saved_separately(self):
        from .models import RestockRecord
        response = self.client.post(self.url, {"entries": [
            {"supplier_id": self.new_supplier.id, "quantity": 1, "buy_price": "800.00",
             "invoice_number": " INV-77 ", "notes": "Damaged box"},
            {"supplier_id": self.old_supplier.id, "quantity": 1, "buy_price": "790.00"},
        ]}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        records = {r.supplier_id: r for r in RestockRecord.objects.filter(part=self.part)}
        self.assertEqual(records[self.new_supplier.id].invoice_number, "INV-77")
        self.assertEqual(records[self.new_supplier.id].notes, "Damaged box")
        self.assertEqual(records[self.old_supplier.id].invoice_number, "")

    def test_future_date_rejected(self):
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        response = self._restock(self.new_supplier, tomorrow)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 10)

    def test_back_dated_restock_doesnt_override_newer_supplier(self):
        self._restock(self.new_supplier)
        old_day = (timezone.localdate() - timedelta(days=10)).isoformat()
        self._restock(self.old_supplier, old_day)
        self.part.refresh_from_db()
        self.assertEqual(self.part.supplier, self.new_supplier)
        history = self.client.get(reverse('get_restock_history', args=[self.part.id])).data
        self.assertEqual(history[0]["supplier"], self.new_supplier.id)   # newest first


class EditRestockRecordDetailsTest(TestCase):
    """Purchase date, invoice number and notes can be corrected on a restock record."""

    def setUp(self):
        from .models import RestockRecord
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="editrec", password="password"))
        self.part = Part.objects.create(name="Air Filter", part_number="AF-1", buy_price=900, sell_price=1950, stock_qty=5)
        self.record = RestockRecord.objects.create(part=self.part, quantity=5, buy_price=900, notes="343542")
        self.url = reverse('edit_restock_record', args=[self.part.id, self.record.id])

    def test_edit_date_invoice_and_notes(self):
        day = timezone.localdate() - timedelta(days=12)
        original_time = timezone.localtime(self.record.restocked_at).time().replace(microsecond=0)
        response = self.client.put(self.url, {
            "restock_date": day.isoformat(), "invoice_number": " INV-343542 ", "notes": "",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.record.refresh_from_db()
        local = timezone.localtime(self.record.restocked_at)
        self.assertEqual(local.date(), day)
        self.assertEqual(local.time().replace(microsecond=0), original_time)
        self.assertEqual(self.record.invoice_number, "INV-343542")
        self.assertEqual(self.record.notes, "")
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 5)   # stock untouched

    def test_future_date_rejected(self):
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        response = self.client.put(self.url, {"restock_date": tomorrow}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_fields_left_out_are_unchanged(self):
        self.client.put(self.url, {"quantity": 5}, format='json')
        self.record.refresh_from_db()
        self.assertEqual(self.record.notes, "343542")


class EditRestockRecordSupplierTest(TestCase):
    """A batch booked against the wrong supplier can be re-pointed in place."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="editrestockuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.wrong_supplier = Supplier.objects.create(name="Wrong Supplier")
        self.right_supplier = Supplier.objects.create(name="Right Supplier")
        self.part = Part.objects.create(
            name="Radiator Cap", part_number="DN-RC004", brand="Denso",
            buy_price=750.00, sell_price=1100.00, stock_qty=10,
            supplier=self.wrong_supplier,
        )
        self.record = RestockRecord.objects.create(
            part=self.part, supplier=self.wrong_supplier, quantity=10, buy_price=750.00,
        )
        self.url = reverse('edit_restock_record', args=[self.part.id, self.record.id])

    def test_supplier_can_be_corrected(self):
        response = self.client.put(self.url, {
            "supplier_id": self.right_supplier.id, "quantity": 10, "buy_price": "750.00",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.record.refresh_from_db()
        self.assertEqual(self.record.supplier, self.right_supplier)
        self.assertEqual(response.data['supplier_name'], "Right Supplier")

    def test_correcting_the_supplier_leaves_stock_and_cost_alone(self):
        self.client.put(self.url, {
            "supplier_id": self.right_supplier.id, "quantity": 10, "buy_price": "750.00",
        }, format='json')
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 10)
        self.assertEqual(float(self.part.buy_price), 750.00)
        # The part's own default source is a separate decision — untouched.
        self.assertEqual(self.part.supplier, self.wrong_supplier)

    def test_supplier_can_be_cleared(self):
        response = self.client.put(self.url, {
            "supplier_id": "", "quantity": 10, "buy_price": "750.00",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.record.refresh_from_db()
        self.assertIsNone(self.record.supplier)
        self.assertEqual(response.data['supplier_name'], "Unknown / No Supplier")

    def test_omitting_the_key_leaves_the_supplier_intact(self):
        """An edit of only the price must not wipe the supplier."""
        response = self.client.put(self.url, {"buy_price": "800.00"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.record.refresh_from_db()
        self.assertEqual(self.record.supplier, self.wrong_supplier)
        self.assertEqual(float(self.record.buy_price), 800.00)

    def test_unknown_supplier_id_is_rejected(self):
        response = self.client.put(self.url, {
            "supplier_id": 999999, "quantity": 10, "buy_price": "750.00",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.record.refresh_from_db()
        self.assertEqual(self.record.supplier, self.wrong_supplier)

    def test_supplier_and_quantity_can_change_together(self):
        response = self.client.put(self.url, {
            "supplier_id": self.right_supplier.id, "quantity": 15, "buy_price": "800.00",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.record.refresh_from_db()
        self.part.refresh_from_db()
        self.assertEqual(self.record.supplier, self.right_supplier)
        self.assertEqual(self.part.stock_qty, 15)
        self.assertEqual(float(self.part.buy_price), 800.00)


class SupplierPrimaryPhoneTest(TestCase):
    """The default call number is stored on the supplier and survives edits."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="supplieruser", password="password")
        self.client.force_authenticate(user=self.user)
        self.contacts = [
            {"name": "Nimal Perera", "phones": ["0771234567", "0112233445"]},
            {"name": "Sunil Fernando", "phones": ["0719987766"]},
        ]

    def test_primary_phone_saved_on_create(self):
        response = self.client.post(reverse('add_supplier'), {
            "name": "AutoParts LK",
            "contacts": self.contacts,
            "primary_phone": "0719987766",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        supplier = Supplier.objects.get(name="AutoParts LK")
        self.assertEqual(supplier.primary_phone, "0719987766")

    def test_primary_phone_updated_on_edit(self):
        supplier = Supplier.objects.create(
            name="AutoParts LK", contacts=self.contacts, primary_phone="0771234567"
        )
        response = self.client.put(reverse('update_supplier', args=[supplier.id]), {
            "name": "AutoParts LK",
            "contacts": self.contacts,
            "primary_phone": "0112233445",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        supplier.refresh_from_db()
        self.assertEqual(supplier.primary_phone, "0112233445")

    def test_primary_phone_is_exposed_by_the_list_endpoint(self):
        Supplier.objects.create(
            name="AutoParts LK", contacts=self.contacts, primary_phone="0719987766"
        )
        response = self.client.get(reverse('get_suppliers'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]["primary_phone"], "0719987766")

    def test_defaults_to_blank_when_not_supplied(self):
        response = self.client.post(reverse('add_supplier'), {
            "name": "No Default Supplier",
            "contacts": self.contacts,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(Supplier.objects.get(name="No Default Supplier").primary_phone, "")


class EstimateAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.existing_vehicle = CustomerVehicle.objects.create(
            vehicle_number="CAB-1122", make="Toyota", model="Corolla"
        )
        self.list_url = reverse('get_estimates')
        self.create_url = reverse('create_estimate')

    def _payload(self, **overrides):
        payload = {
            "date": "2026-08-10",
            "insurance_company": "Amana Takaful",
            "vehicle_number": "dea-0778",
            "make_model": "TATA Ace",
            "validity_days": 30,
            "sections": {
                # 2 x 1500 = 3000
                "removing": [{"description": "Remove bumper", "hours": "2", "rate": "1500"}],
                # blank hours => flat 5000
                "repair": [{"description": "Panel beating", "hours": "", "rate": "5000"}],
                "paint": [],
                "replacing": [{"description": "Headlamp", "hours": "2", "rate": "8000"}],
            },
        }
        payload.update(overrides)
        return payload

    def test_create_registers_unknown_plate_and_links_it(self):
        response = self.client.post(self.create_url, self._payload(), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        estimate = Estimate.objects.get(pk=response.data['id'])
        # Plate is normalized to upper case and auto-registered.
        self.assertEqual(estimate.vehicle_number, "DEA-0778")
        vehicle = CustomerVehicle.objects.get(vehicle_number="DEA-0778")
        self.assertEqual(estimate.vehicle, vehicle)
        self.assertEqual(vehicle.make, "TATA")
        self.assertEqual(vehicle.model, "Ace")
        self.assertEqual(estimate.estimate_number, "EST-0001")

    def test_defaults_to_insurance_addressee(self):
        response = self.client.post(self.create_url, self._payload(), format='json')
        self.assertEqual(response.data['addressed_to'], 'INSURANCE')

    # --- Supplementary estimates ---------------------------------------------
    def _create(self, **overrides):
        response = self.client.post(self.create_url, self._payload(**overrides), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        return response.data

    def test_supplementary_is_numbered_after_its_parent(self):
        parent = self._create()
        first = self._create(parent=parent['id'])
        second = self._create(parent=parent['id'])
        self.assertEqual(first['estimate_number'], "EST-0001-S1")
        self.assertEqual(second['estimate_number'], "EST-0001-S2")
        self.assertTrue(first['is_supplementary'])
        self.assertEqual(first['parent_number'], "EST-0001")
        # Main estimates keep their own sequence.
        self.assertEqual(self._create()['estimate_number'], "EST-0002")
        # The parent lists its supplementaries, in order.
        detail = self.client.get(reverse('get_estimate', args=[parent['id']])).data
        self.assertEqual([s['estimate_number'] for s in detail['supplementaries']], ["EST-0001-S1", "EST-0001-S2"])

    def test_supplementary_falls_back_to_the_parents_vehicle(self):
        parent = self._create()
        child = self._create(parent=parent['id'], vehicle_number="")
        self.assertEqual(child['vehicle_number'], "DEA-0778")
        self.assertEqual(child['vehicle'], parent['vehicle'])

    def test_no_supplementary_of_a_supplementary(self):
        parent = self._create()
        child = self._create(parent=parent['id'])
        response = self.client.post(self.create_url, self._payload(parent=child['id']), format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_parent_with_supplementaries_cannot_be_deleted(self):
        parent = self._create()
        child = self._create(parent=parent['id'])
        response = self.client.delete(reverse('delete_estimate', args=[parent['id']]))
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("EST-0001-S1", response.data['error'])
        self.assertEqual(self.client.delete(reverse('delete_estimate', args=[child['id']])).status_code, 204)
        self.assertEqual(self.client.delete(reverse('delete_estimate', args=[parent['id']])).status_code, 204)

    def test_update_cannot_change_the_parent(self):
        parent = self._create()
        other = self._create()
        child = self._create(parent=parent['id'])
        self.client.patch(reverse('update_estimate', args=[child['id']]), {"parent": other['id']}, format='json')
        self.assertEqual(str(Estimate.objects.get(pk=child['id']).parent_id), parent['id'])

    def test_search_by_parent_number_finds_supplementaries(self):
        parent = self._create()
        child = self._create(parent=parent['id'])
        self._create()
        found = {e['id'] for e in self.client.get(self.list_url, {"search": "EST-0001"}).data}
        self.assertEqual(found, {parent['id'], child['id']})

    def test_customer_addressee_round_trips_and_is_searchable(self):
        response = self.client.post(self.create_url, self._payload(
            insurance_company="", addressed_to="CUSTOMER",
            client_name="Nimal Perera", client_address="12 Galle Rd\nColombo 3",
        ), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        estimate = Estimate.objects.get(pk=response.data['id'])
        self.assertEqual(estimate.addressed_to, 'CUSTOMER')
        self.assertEqual(estimate.client_name, "Nimal Perera")
        self.assertEqual(estimate.client_address, "12 Galle Rd\nColombo 3")
        found = self.client.get(self.list_url, {"search": "nimal"}).data
        self.assertEqual([e['id'] for e in found], [str(estimate.id)])

    def test_total_is_computed_from_the_lines(self):
        response = self.client.post(self.create_url, self._payload(), format='json')
        # 3000 (2 x 1500) + 5000 (flat) + 16000 (2 x 8000)
        self.assertEqual(Estimate.objects.get(pk=response.data['id']).total_amount, 24000)

    def test_pending_quotation_lines_are_left_out_of_the_total(self):
        """A part the supplier hasn't quoted yet carries no price."""
        payload = self._payload(sections={
            "removing": [],
            "repair": [{"description": "Panel beating", "hours": "", "rate": "5000"}],
            "paint": [],
            "replacing": [
                # Still awaiting a quotation — any stray rate is ignored too.
                {"description": "Front bonnet", "hours": "1", "rate": "9999",
                 "quotationPending": True},
                {"description": "Headlamp", "hours": "2", "rate": "8000"},
            ],
        })
        response = self.client.post(self.create_url, payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        # 5000 (flat) + 16000 (2 x 8000); the pending bonnet adds nothing.
        self.assertEqual(Estimate.objects.get(pk=response.data['id']).total_amount, 21000)
        self.assertTrue(response.data['has_pending_quotation'])

    def test_estimate_without_pending_lines_is_not_flagged(self):
        response = self.client.post(self.create_url, self._payload(), format='json')
        self.assertFalse(response.data['has_pending_quotation'])

    def test_claim_details_are_all_optional(self):
        """An estimate for a walk-in has no insurer, no plate and no date."""
        response = self.client.post(self.create_url, {
            "insurance_company": "",
            "vehicle_number": "",
            "make_model": "",
            "date": None,
            "sections": {"repair": [{"description": "Panel beating", "hours": "", "rate": "5000"}]},
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        estimate = Estimate.objects.get(pk=response.data['id'])
        self.assertEqual(estimate.vehicle_number, "")
        self.assertIsNone(estimate.vehicle)
        self.assertIsNone(estimate.date)
        self.assertEqual(estimate.total_amount, 5000)
        # Nothing to register, so the registry must not have grown a blank row.
        self.assertEqual(CustomerVehicle.objects.count(), 1)

    def test_owner_details_round_trip(self):
        response = self.client.post(self.create_url, self._payload(
            owner_name="Jehan Silva",
            owner_phone="0712345678",
            owner_address="No. 12, Main Street\nColombo",
        ), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['owner_name'], "Jehan Silva")

        fetched = self.client.get(reverse('get_estimate', kwargs={'pk': response.data['id']}))
        self.assertEqual(fetched.data['owner_phone'], "0712345678")
        self.assertIn("Main Street", fetched.data['owner_address'])

    def test_notes_round_trip(self):
        note = "Please release 50% of the estimate\nbefore repairs begin."
        response = self.client.post(self.create_url, self._payload(notes=note), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        fetched = self.client.get(reverse('get_estimate', kwargs={'pk': response.data['id']}))
        self.assertEqual(fetched.data['notes'], note)

        # Optional: an estimate without one comes back blank.
        bare = self.client.post(self.create_url, self._payload(), format='json')
        self.assertEqual(bare.data['notes'], "")

    def test_bank_details_flag_is_off_by_default_and_saved_when_set(self):
        bare = self.client.post(self.create_url, self._payload(), format='json')
        self.assertFalse(bare.data['show_bank_details'])

        response = self.client.post(self.create_url, self._payload(show_bank_details=True), format='json')
        fetched = self.client.get(reverse('get_estimate', kwargs={'pk': response.data['id']}))
        self.assertTrue(fetched.data['show_bank_details'])

        updated = self.client.patch(
            reverse('update_estimate', kwargs={'pk': response.data['id']}),
            {"show_bank_details": False}, format='json',
        )
        self.assertFalse(updated.data['show_bank_details'])

    def test_owner_details_can_be_edited_and_cleared(self):
        created = self.client.post(
            self.create_url, self._payload(owner_name="Jehan Silva"), format='json'
        )
        url = reverse('update_estimate', kwargs={'pk': created.data['id']})
        response = self.client.patch(url, {"owner_name": "", "owner_phone": "0771234567"},
                                     format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        estimate = Estimate.objects.get(pk=created.data['id'])
        self.assertEqual(estimate.owner_name, "")
        self.assertEqual(estimate.owner_phone, "0771234567")

    def test_owner_details_default_to_blank(self):
        response = self.client.post(self.create_url, self._payload(), format='json')
        estimate = Estimate.objects.get(pk=response.data['id'])
        self.assertEqual(estimate.owner_name, "")
        self.assertEqual(estimate.owner_phone, "")
        self.assertEqual(estimate.owner_address, "")

    def test_existing_plate_is_reused_not_duplicated(self):
        response = self.client.post(
            self.create_url, self._payload(vehicle_number="cab-1122"), format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(CustomerVehicle.objects.filter(vehicle_number="CAB-1122").count(), 1)
        self.assertEqual(Estimate.objects.get(pk=response.data['id']).vehicle, self.existing_vehicle)

    def test_estimate_numbers_are_sequential(self):
        self.client.post(self.create_url, self._payload(), format='json')
        second = self.client.post(
            self.create_url, self._payload(vehicle_number="CAB-1122"), format='json'
        )
        self.assertEqual(second.data['estimate_number'], "EST-0002")

    def test_list_and_search(self):
        self.client.post(self.create_url, self._payload(), format='json')
        self.client.post(
            self.create_url,
            self._payload(vehicle_number="CAB-1122", insurance_company="SLIC"),
            format='json',
        )

        response = self.client.get(self.list_url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 2)

        response = self.client.get(self.list_url, {'search': 'slic'})
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['insurance_company'], "SLIC")

    def test_retrieve_returns_the_sections(self):
        created = self.client.post(self.create_url, self._payload(), format='json')
        response = self.client.get(reverse('get_estimate', kwargs={'pk': created.data['id']}))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['sections']['removing']), 1)
        self.assertEqual(response.data['vehicle_details']['vehicle_number'], "DEA-0778")

    def test_update_recomputes_total_and_repoints_the_vehicle(self):
        created = self.client.post(self.create_url, self._payload(), format='json')
        url = reverse('update_estimate', kwargs={'pk': created.data['id']})

        response = self.client.patch(url, {
            "vehicle_number": "cab-1122",
            "sections": {"removing": [{"description": "Remove bumper", "hours": "2", "rate": "2000"}]},
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        estimate = Estimate.objects.get(pk=created.data['id'])
        self.assertEqual(estimate.vehicle, self.existing_vehicle)
        self.assertEqual(estimate.vehicle_number, "CAB-1122")
        self.assertEqual(estimate.total_amount, 4000)
        # Untouched fields survive the partial update, and the reference is stable.
        self.assertEqual(estimate.insurance_company, "Amana Takaful")
        self.assertEqual(estimate.estimate_number, "EST-0001")

    def test_delete(self):
        created = self.client.post(self.create_url, self._payload(), format='json')
        response = self.client.delete(
            reverse('delete_estimate', kwargs={'pk': created.data['id']})
        )
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(Estimate.objects.count(), 0)

    def test_vehicle_estimates_endpoint_is_scoped_to_that_vehicle(self):
        self.client.post(self.create_url, self._payload(), format='json')
        self.client.post(self.create_url, self._payload(vehicle_number="CAB-1122"), format='json')

        response = self.client.get(
            reverse('get_vehicle_estimates', kwargs={'pk': self.existing_vehicle.pk})
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['vehicle_number'], "CAB-1122")

    def test_deleting_a_vehicle_keeps_its_estimates(self):
        created = self.client.post(
            self.create_url, self._payload(vehicle_number="CAB-1122"), format='json'
        )
        self.existing_vehicle.delete()

        estimate = Estimate.objects.get(pk=created.data['id'])
        self.assertIsNone(estimate.vehicle)
        self.assertEqual(estimate.vehicle_number, "CAB-1122")


class VehiclePlateRenameTest(TestCase):
    """
    The plate is the join key for everything that stores it as free text, so a
    correction on the registry has to follow through to sales, estimates and
    in-progress carts — otherwise the service history silently empties out.
    """
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.vehicle = CustomerVehicle.objects.create(
            vehicle_number="KT-8352", make="Perodua", model="Viva Elite",
        )
        self.url = reverse('update_customer_vehicle', kwargs={'vehicle_pk': self.vehicle.pk})

        self.sale = Sale.objects.create(total_amount=1000, vehicle_number="KT-8352")
        # Lower-cased on purpose: matching is case-insensitive everywhere else.
        self.old_sale = Sale.objects.create(total_amount=500, vehicle_number="kt-8352")
        self.other_sale = Sale.objects.create(total_amount=750, vehicle_number="CAB-1122")
        self.estimate = Estimate.objects.create(
            estimate_number="EST-9001", vehicle=self.vehicle, vehicle_number="KT-8352",
            insurance_company="Amana Takaful", date="2026-08-10",
        )
        self.cart = ActiveCart.objects.create(id="cart-1", vehicle_number="KT-8352")

    def test_plate_can_be_renamed(self):
        response = self.client.patch(self.url, {"vehicle_number": "kt-8532"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.vehicle_number, "KT-8532")

    def test_rename_follows_through_to_sales_estimates_and_carts(self):
        self.client.patch(self.url, {"vehicle_number": "KT-8532"}, format='json')

        self.sale.refresh_from_db()
        self.old_sale.refresh_from_db()
        self.other_sale.refresh_from_db()
        self.estimate.refresh_from_db()
        self.cart.refresh_from_db()

        self.assertEqual(self.sale.vehicle_number, "KT-8532")
        self.assertEqual(self.old_sale.vehicle_number, "KT-8532")
        self.assertEqual(self.estimate.vehicle_number, "KT-8532")
        self.assertEqual(self.cart.vehicle_number, "KT-8532")
        # A different vehicle's records must be left alone.
        self.assertEqual(self.other_sale.vehicle_number, "CAB-1122")

    def test_renamed_vehicle_keeps_its_service_history(self):
        self.client.patch(self.url, {"vehicle_number": "KT-8532"}, format='json')

        response = self.client.get(
            reverse('get_vehicle_history', kwargs={'pk': self.vehicle.pk})
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 2)

    def test_rename_onto_an_existing_plate_is_rejected(self):
        CustomerVehicle.objects.create(vehicle_number="CAB-1122")

        # Different case, same plate — the DB's unique=True would miss this.
        response = self.client.patch(self.url, {"vehicle_number": "cab-1122"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn('vehicle_number', response.data)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.vehicle_number, "KT-8352")
        self.sale.refresh_from_db()
        self.assertEqual(self.sale.vehicle_number, "KT-8352")

    def test_blank_plate_is_rejected(self):
        response = self.client.patch(self.url, {"vehicle_number": "  "}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.vehicle_number, "KT-8352")

    def test_resubmitting_the_same_plate_is_not_a_clash(self):
        response = self.client.patch(
            self.url, {"vehicle_number": "KT-8352", "color": "Pearl White"}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.vehicle.refresh_from_db()
        self.assertEqual(self.vehicle.color, "Pearl White")


class CustomerRenameTest(TestCase):
    """
    A sale keeps the customer's name as free text taken at checkout, so a
    correction on the customer record has to follow through — otherwise the
    sales history reads as a different person.
    """
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.customer = Customer.objects.create(name="Jehan Silva", phone="0765722909")
        self.other = Customer.objects.create(name="Shiwarne Silva", phone="0771234567")
        self.url = reverse('update_customer', kwargs={'pk': self.customer.pk})

        self.sale = Sale.objects.create(
            customer=self.customer, customer_name="Jehan Silva", total_amount=5150,
        )
        self.other_sale = Sale.objects.create(
            customer=self.other, customer_name="Shiwarne Silva", total_amount=16856,
        )
        # No customer FK — a walk-in who happens to share the name may be someone else.
        self.walkin_sale = Sale.objects.create(customer_name="Jehan Silva", total_amount=12000)
        self.cart = ActiveCart.objects.create(
            id="cart-1", customer=self.customer, customer_name="Jehan Silva",
        )

    def test_rename_follows_through_to_that_customers_sales(self):
        response = self.client.put(self.url, {"name": "Jehan shenil Silva"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.customer.refresh_from_db()
        self.sale.refresh_from_db()
        self.assertEqual(self.customer.name, "Jehan shenil Silva")
        self.assertEqual(self.sale.customer_name, "Jehan shenil Silva")

    def test_rename_follows_through_to_an_open_cart(self):
        self.client.put(self.url, {"name": "Jehan shenil Silva"}, format='json')
        self.cart.refresh_from_db()
        self.assertEqual(self.cart.customer_name, "Jehan shenil Silva")

    def test_another_customers_sales_are_left_alone(self):
        self.client.put(self.url, {"name": "Jehan shenil Silva"}, format='json')
        self.other_sale.refresh_from_db()
        self.assertEqual(self.other_sale.customer_name, "Shiwarne Silva")

    def test_unlinked_walkin_sale_keeps_its_typed_name(self):
        self.client.put(self.url, {"name": "Jehan shenil Silva"}, format='json')
        self.walkin_sale.refresh_from_db()
        self.assertEqual(self.walkin_sale.customer_name, "Jehan Silva")

    def test_editing_only_the_phone_does_not_touch_the_sales(self):
        response = self.client.put(self.url, {"phone": "0700000000"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        self.customer.refresh_from_db()
        self.sale.refresh_from_db()
        self.assertEqual(self.customer.phone, "0700000000")
        self.assertEqual(self.sale.customer_name, "Jehan Silva")

    def test_invalid_payload_changes_nothing(self):
        response = self.client.put(self.url, {"name": "x" * 200}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        self.customer.refresh_from_db()
        self.sale.refresh_from_db()
        self.assertEqual(self.customer.name, "Jehan Silva")
        self.assertEqual(self.sale.customer_name, "Jehan Silva")


class SaleCustomerNameSnapshotTest(TestCase):
    """
    A linked sale prints the customer as they are now. The POS cart keeps its
    own copy of the name for the repair tabs, and that copy can predate a
    rename — so the customer record, not the posted text, settles the name of
    any sale that names an actual customer.
    """
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)

        self.customer = Customer.objects.create(name_prefix="Mr.", name="Kalpana", phone="0768987543")
        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-200", buy_price=500, sell_price=1000, stock_qty=10,
        )

    def _payload(self, **overrides):
        payload = {
            "customer_name": "Mr. Damsara",  # the stale copy a POS cart would send
            "vehicle_number": "KS-6360",
            "items": [
                {"part_id": str(self.part.id), "quantity": 1, "unit_price": 1000, "discount": 0}
            ],
        }
        payload.update(overrides)
        return payload

    def test_a_linked_sale_takes_the_customers_current_name(self):
        response = self.client.post(
            reverse('create_sale'), self._payload(customer=str(self.customer.pk)), format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        sale = Sale.objects.get(pk=response.data['id'])
        self.assertEqual(sale.customer, self.customer)
        self.assertEqual(sale.customer_name, "Mr. Kalpana")
        # And the invoice reads it straight off the response it was handed.
        self.assertEqual(response.data['customer_name'], "Mr. Kalpana")

    def test_an_unlinked_walkin_keeps_the_typed_name(self):
        response = self.client.post(reverse('create_sale'), self._payload(), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        sale = Sale.objects.get(pk=response.data['id'])
        self.assertIsNone(sale.customer)
        self.assertEqual(sale.customer_name, "Mr. Damsara")

    def test_an_unknown_customer_id_does_not_fail_the_checkout(self):
        for bad_id in (self.customer.pk + 9999, "not-an-id"):
            with self.subTest(customer=bad_id):
                response = self.client.post(
                    reverse('create_sale'), self._payload(customer=bad_id), format='json'
                )
                self.assertEqual(response.status_code, status.HTTP_201_CREATED)

                sale = Sale.objects.get(pk=response.data['id'])
                self.assertIsNone(sale.customer)
                self.assertEqual(sale.customer_name, "Mr. Damsara")


class ResyncSaleCustomerNamesCommandTest(TestCase):
    """The one-off repair for sales saved before this rule existed."""
    def setUp(self):
        self.customer = Customer.objects.create(name_prefix="Mr.", name="Kalpana")
        self.stale = Sale.objects.create(
            customer=self.customer, customer_name="Mr. Damsara", total_amount=11300,
        )
        self.walkin = Sale.objects.create(customer_name="Mr. Damsara", total_amount=5000)

    def test_a_linked_sale_is_restamped(self):
        call_command('resync_sale_customer_names', stdout=io.StringIO())
        self.stale.refresh_from_db()
        self.assertEqual(self.stale.customer_name, "Mr. Kalpana")

    def test_an_unlinked_walkin_is_left_alone(self):
        call_command('resync_sale_customer_names', stdout=io.StringIO())
        self.walkin.refresh_from_db()
        self.assertEqual(self.walkin.customer_name, "Mr. Damsara")

    def test_dry_run_writes_nothing(self):
        out = io.StringIO()
        call_command('resync_sale_customer_names', '--dry-run', stdout=out)
        self.stale.refresh_from_db()
        self.assertEqual(self.stale.customer_name, "Mr. Damsara")
        self.assertIn("Mr. Kalpana", out.getvalue())


class CustomerNamePrefixTest(TestCase):
    """The honorific is stored apart from the name but shown joined to it."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="prefixuser", password="password")
        self.client.force_authenticate(user=self.user)

    def test_prefix_is_optional(self):
        response = self.client.post(reverse('add_customer'), {"name": "Jehan Silva"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['name_prefix'], "")
        self.assertEqual(response.data['display_name'], "Jehan Silva")

    def test_display_name_joins_prefix_and_name(self):
        response = self.client.post(
            reverse('add_customer'), {"name_prefix": "Mr.", "name": "Jehan Silva"}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['display_name'], "Mr. Jehan Silva")
        # The bare name is kept intact — search, sorting and initials use it.
        self.assertEqual(response.data['name'], "Jehan Silva")

    def test_a_free_text_prefix_is_accepted(self):
        response = self.client.post(
            reverse('add_customer'), {"name_prefix": "Ven.", "name": "Rathanapala Thero"},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['display_name'], "Ven. Rathanapala Thero")

    def test_searching_by_name_still_matches(self):
        Customer.objects.create(name_prefix="Dr.", name="Jehan Silva")
        response = self.client.get(reverse('get_customers'), {"search": "silva"})
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['display_name'], "Dr. Jehan Silva")

    def test_adding_a_prefix_follows_through_to_linked_sales(self):
        """Adding "Dr." is a correction like any other rename."""
        customer = Customer.objects.create(name="Jehan Silva")
        sale = Sale.objects.create(customer=customer, customer_name="Jehan Silva", total_amount=5150)
        cart = ActiveCart.objects.create(id="cart-prefix", customer=customer, customer_name="Jehan Silva")

        response = self.client.put(
            reverse('update_customer', kwargs={'pk': customer.pk}),
            {"name_prefix": "Dr."}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        sale.refresh_from_db()
        cart.refresh_from_db()
        self.assertEqual(sale.customer_name, "Dr. Jehan Silva")
        self.assertEqual(cart.customer_name, "Dr. Jehan Silva")

    def test_prefix_is_carried_on_the_nested_vehicle_owner(self):
        customer = Customer.objects.create(name_prefix="Mr.", name="Jehan Silva")
        CustomerVehicle.objects.create(vehicle_number="KT-8352", customer=customer)
        response = self.client.get(reverse('lookup_vehicle'), {"vehicle_number": "KT-8352"})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['vehicle']['customer_details']['display_name'], "Mr. Jehan Silva")


class SupplierBankDetailsTest(TestCase):
    """Where to pay a supplier is kept on the supplier record, and is optional."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="bankuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.bank = {
            "bank_name": "Commercial Bank",
            "bank_branch": "Kollupitiya",
            "bank_account_number": "8001234567",
            "bank_account_name": "Wurth Lanka (Pvt) Ltd",
        }

    def test_bank_details_saved_on_create(self):
        response = self.client.post(
            reverse('add_supplier'), {"name": "Wurth Lanka", **self.bank}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        supplier = Supplier.objects.get(name="Wurth Lanka")
        self.assertEqual(supplier.bank_name, "Commercial Bank")
        self.assertEqual(supplier.bank_branch, "Kollupitiya")
        self.assertEqual(supplier.bank_account_number, "8001234567")
        self.assertEqual(supplier.bank_account_name, "Wurth Lanka (Pvt) Ltd")

    def test_bank_details_updated_on_edit(self):
        supplier = Supplier.objects.create(name="Wurth Lanka", **self.bank)
        response = self.client.put(
            reverse('update_supplier', args=[supplier.id]),
            {
                "name": "Wurth Lanka",
                **self.bank,
                "bank_branch": "Nugegoda",
                "bank_account_number": "8009999999",
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        supplier.refresh_from_db()
        self.assertEqual(supplier.bank_branch, "Nugegoda")
        self.assertEqual(supplier.bank_account_number, "8009999999")
        self.assertEqual(supplier.bank_name, "Commercial Bank")

    def test_bank_details_are_exposed_by_the_list_endpoint(self):
        Supplier.objects.create(name="Wurth Lanka", **self.bank)
        response = self.client.get(reverse('get_suppliers'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data[0]["bank_account_number"], "8001234567")
        self.assertEqual(response.data[0]["bank_account_name"], "Wurth Lanka (Pvt) Ltd")

    def test_supplier_paid_in_cash_needs_no_bank_details(self):
        response = self.client.post(
            reverse('add_supplier'), {"name": "Cash Only Supplier"}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        supplier = Supplier.objects.get(name="Cash Only Supplier")
        self.assertEqual(supplier.bank_name, "")
        self.assertEqual(supplier.bank_branch, "")
        self.assertEqual(supplier.bank_account_number, "")
        self.assertEqual(supplier.bank_account_name, "")


class RepairPriceHistoryTest(TestCase):
    """
    Repair/labour charges are billed from memory, so the POS recalls what the
    same job was charged before. These cover the grouping and the catalog that
    grows out of it.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.supplier = Supplier.objects.create(name="Test Supplier")
        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-001", supplier=self.supplier,
            buy_price=500, sell_price=1000, stock_qty=10,
        )

    def _bill_labor(self, description, price, vehicle_number="CAB-1234", sale_status='COMPLETED'):
        sale = Sale.objects.create(
            customer_name="Test", vehicle_number=vehicle_number,
            total_amount=price, status=sale_status,
        )
        SaleItem.objects.create(
            sale=sale, item_type='LABOR', description=description,
            quantity=1, unit_price=price,
        )
        return sale

    # --- create_sale: first coverage of the LABOR path ---

    def test_labor_sale_creates_saleitem_with_description(self):
        payload = {
            "customer_name": "John Doe",
            "vehicle_number": "CAB-1234",
            "items": [
                {"item_type": "LABOR", "description": "Bearing replacement",
                 "quantity": 2, "unit_price": 400, "discount": 0},
                {"item_type": "PART", "part_id": str(self.part.id),
                 "quantity": 1, "unit_price": 1000, "discount": 0},
            ],
        }
        response = self.client.post(reverse('create_sale'), payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

        sale = Sale.objects.get(pk=response.data['id'])
        labor = sale.items.get(item_type='LABOR')
        self.assertEqual(labor.description, "Bearing replacement")
        self.assertIsNone(labor.part)
        self.assertEqual(labor.total_price, 800)
        # Labour is billed but never stocked, so only the part moves stock.
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 9)
        self.assertEqual(sale.total_amount, 1800)

    def test_labor_item_without_a_description_is_rejected(self):
        payload = {
            "customer_name": "John Doe",
            "items": [{"item_type": "LABOR", "description": "  ", "quantity": 1, "unit_price": 400}],
        }
        response = self.client.post(reverse('create_sale'), payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Sale.objects.count(), 0)

    # --- suggestions ---

    def test_descriptions_differing_only_by_case_or_spacing_are_one_suggestion(self):
        self._bill_labor("Bearing replacement", 400)
        self._bill_labor("  bearing   REPLACEMENT ", 500)

        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)

        suggestion = response.data[0]
        self.assertEqual(suggestion['times_billed'], 2)
        self.assertEqual(float(suggestion['last_price']), 500)
        self.assertEqual(float(suggestion['min_price']), 400)
        self.assertEqual(float(suggestion['max_price']), 500)
        # Internal whitespace is collapsed in whatever spelling is offered back.
        self.assertNotIn("  ", suggestion['description'])

    def test_cancelled_sales_are_not_counted_as_prices_charged(self):
        self._bill_labor("Bearing replacement", 400)
        self._bill_labor("Bearing replacement", 9999, sale_status='CANCELLED')

        response = self.client.get(reverse('get_repair_suggestions'))
        suggestion = response.data[0]
        self.assertEqual(suggestion['times_billed'], 1)
        self.assertEqual(float(suggestion['max_price']), 400)

    def test_this_vehicles_own_bills_are_flagged_and_listed_first(self):
        self._bill_labor("Bearing replacement", 500, vehicle_number="KX-9981")
        self._bill_labor("Bearing replacement", 400, vehicle_number="CAB-1234")
        self._bill_labor("Bearing replacement", 550, vehicle_number="ZZ-0001")

        # Plate matching is case-insensitive, as it is everywhere else.
        response = self.client.get(reverse('get_repair_suggestions'), {'vehicle_number': 'cab-1234'})
        recent = response.data[0]['recent']
        self.assertTrue(recent[0]['is_this_vehicle'])
        self.assertEqual(recent[0]['vehicle_number'], "CAB-1234")
        self.assertEqual(float(recent[0]['unit_price']), 400)
        self.assertFalse(any(r['is_this_vehicle'] for r in recent[1:]))

    def test_without_a_plate_nothing_is_flagged_as_this_vehicle(self):
        self._bill_labor("Bearing replacement", 400, vehicle_number="CAB-1234")
        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertFalse(any(r['is_this_vehicle'] for r in response.data[0]['recent']))

    def test_only_the_most_recent_bills_are_listed(self):
        for i in range(8):
            self._bill_labor("Bearing replacement", 400 + i, vehicle_number="KX-9981")
        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertEqual(response.data[0]['times_billed'], 8)
        self.assertEqual(len(response.data[0]['recent']), 5)
        # Newest first.
        self.assertEqual(float(response.data[0]['recent'][0]['unit_price']), 407)

    # --- catalog ---

    def test_a_catalog_service_is_suggested_before_it_has_ever_been_billed(self):
        RepairService.objects.create(name="Wheel alignment", default_price=1500)
        response = self.client.get(reverse('get_repair_suggestions'))

        self.assertEqual(len(response.data), 1)
        suggestion = response.data[0]
        self.assertTrue(suggestion['is_catalog'])
        self.assertEqual(suggestion['times_billed'], 0)
        self.assertEqual(suggestion['recent'], [])
        self.assertEqual(float(suggestion['catalog_price']), 1500)

    def test_the_catalog_price_rides_alongside_the_history_it_matches(self):
        self._bill_labor("bearing replacement", 400)
        RepairService.objects.create(name="Bearing replacement", default_price=450)

        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertEqual(len(response.data), 1)
        suggestion = response.data[0]
        self.assertTrue(suggestion['is_catalog'])
        # The catalog's own spelling and price win; history is still reported.
        self.assertEqual(suggestion['description'], "Bearing replacement")
        self.assertEqual(float(suggestion['catalog_price']), 450)
        self.assertEqual(float(suggestion['last_price']), 400)
        self.assertEqual(suggestion['times_billed'], 1)

    def test_catalog_services_are_suggested_ahead_of_plain_history(self):
        self._bill_labor("Oil change", 800)
        RepairService.objects.create(name="Wheel alignment", default_price=1500)

        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertEqual(response.data[0]['description'], "Wheel alignment")
        self.assertEqual(response.data[1]['description'], "Oil change")

    def test_retired_services_are_not_suggested(self):
        RepairService.objects.create(name="Wheel alignment", default_price=1500, is_active=False)
        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertEqual(len(response.data), 0)

    def test_a_service_cannot_be_added_twice_under_different_capitalisation(self):
        first = self.client.post(
            reverse('add_repair_service'),
            {"name": "Bearing replacement", "default_price": 400}, format='json',
        )
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)

        second = self.client.post(
            reverse('add_repair_service'),
            {"name": "  bearing REPLACEMENT  ", "default_price": 999}, format='json',
        )
        self.assertEqual(second.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(RepairService.objects.count(), 1)
        # The name is stored trimmed, as typed.
        self.assertEqual(RepairService.objects.get().name, "Bearing replacement")


class LabourInReportsTest(TestCase):
    """
    Labour lines have no part, and reports used to assume every SaleItem had one.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        supplier = Supplier.objects.create(name="Test Supplier")
        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-001", supplier=supplier,
            buy_price=600, sell_price=1000, stock_qty=10,
        )
        sale = Sale.objects.create(customer_name="Test", vehicle_number="CAB-1234", total_amount=1400)
        SaleItem.objects.create(sale=sale, part=self.part, item_type='PART',
                                quantity=1, unit_price=1000, discount=0)
        SaleItem.objects.create(sale=sale, item_type='LABOR', description="Bearing replacement",
                                quantity=1, unit_price=400, discount=0)

    def test_daily_report_survives_a_labour_line(self):
        response = self.client.get(reverse('daily_report'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        # Part profit is 1000-600=400; labour has no cost of goods, so its full
        # 400 is profit. Cost of goods counts only the part.
        self.assertEqual(float(response.data['today_profit']), 800)
        self.assertEqual(float(response.data['total_investment']), 600)

        names = [i['part_name'] for i in response.data['items']]
        self.assertIn("Bearing replacement", names)
        labour_row = next(i for i in response.data['items'] if i['part_name'] == "Bearing replacement")
        self.assertEqual(labour_row['part_number'], "")
        self.assertEqual(float(labour_row['profit']), 400)

    def test_dashboard_profit_includes_labour(self):
        response = self.client.get(reverse('dashboard_stats'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(float(response.data['total_profit']), 800)


class RepairChargeHistoryAPITest(TestCase):
    """Past Charges: what a repair has actually been billed at, and to whom."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="historyuser", password="password")
        self.client.force_authenticate(user=self.user)
        now = timezone.now()
        for days_ago, price, plate, spelling in [
            (30, 2000, "KT-0001", "Replace Brake pads"),
            (20, 2500, "KT-0002", "replace  brake PADS"),
            (10, 2800, "KT-0003", "Replace Brake pads"),
        ]:
            self._bill(spelling, price, plate, now - timedelta(days=days_ago))
        self._bill("Replace Brake pads", 9999, "KT-0004", now, sale_status='CANCELLED')
        self._bill("Oil change", 1200, "KT-0001", now)

    def _bill(self, description, price, plate, when, sale_status='COMPLETED'):
        sale = Sale.objects.create(customer_name=f"Owner {plate}", vehicle_number=plate,
                                   total_amount=price, status=sale_status)
        Sale.objects.filter(pk=sale.pk).update(created_at=when)
        SaleItem.objects.create(sale=sale, item_type='LABOR', description=description,
                                quantity=1, unit_price=price)

    def _history(self, q):
        response = self.client.get(reverse('get_repair_charge_history'), {'q': q})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_groups_every_completed_bill_with_stats(self):
        groups = self._history("brake pad")
        self.assertEqual(len(groups), 1)
        group = groups[0]
        self.assertEqual(group['description'], "Replace Brake pads")
        self.assertEqual(group['times_billed'], 3)
        self.assertEqual(float(group['last_price']), 2800)
        self.assertEqual(float(group['min_price']), 2000)
        self.assertEqual(float(group['max_price']), 2800)
        self.assertAlmostEqual(float(group['average_price']), 2433.33, places=2)
        self.assertEqual([b['vehicle_number'] for b in group['bills']], ["KT-0003", "KT-0002", "KT-0001"])
        self.assertEqual(group['bills'][0]['customer_name'], "Owner KT-0003")
        self.assertIsNone(group['catalog_price'])

    def test_words_match_in_any_order_and_case(self):
        self.assertEqual(self._history("PADS brake")[0]['times_billed'], 3)

    def test_words_match_from_the_start_of_a_word(self):
        self._bill("Changing Ignition coil", 4000, "KT-0005", timezone.now())
        self.assertEqual([g['description'] for g in self._history("oil")], ["Oil change"])
        self.assertEqual(self._history("co")[0]['description'], "Changing Ignition coil")

    def test_catalog_price_is_included_when_saved(self):
        RepairService.objects.create(name="replace brake pads", default_price=2600)
        self.assertEqual(float(self._history("brake")[0]['catalog_price']), 2600)

    def test_too_short_query_returns_nothing(self):
        self.assertEqual(self._history("x"), [])
        self.assertEqual(self._history(""), [])


class BulkAddRepairServicesTest(TestCase):
    """Pasting a whole price list into the catalog page."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.url = reverse('bulk_add_repair_services')

    def test_a_list_of_services_is_created_in_one_go(self):
        response = self.client.post(self.url, {"services": [
            {"name": "Bearing replacement", "default_price": 400},
            {"name": "Wheel alignment", "default_price": 1500},
            {"name": "Oil change", "default_price": "800.50"},
        ]}, format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data, {"created": 3, "updated": 0})
        self.assertEqual(RepairService.objects.count(), 3)
        self.assertEqual(float(RepairService.objects.get(name="Oil change").default_price), 800.50)

    def test_pasting_over_an_existing_list_reprices_instead_of_duplicating(self):
        RepairService.objects.create(name="Bearing replacement", default_price=400)

        response = self.client.post(self.url, {"services": [
            {"name": "  bearing REPLACEMENT  ", "default_price": 450},
            {"name": "Wheel alignment", "default_price": 1500},
        ]}, format='json')

        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data, {"created": 1, "updated": 1})
        self.assertEqual(RepairService.objects.count(), 2)
        self.assertEqual(float(RepairService.objects.get(name="Bearing replacement").default_price), 450)

    def test_repricing_brings_a_retired_service_back(self):
        RepairService.objects.create(name="Oil change", default_price=800, is_active=False)
        self.client.post(self.url, {"services": [{"name": "Oil change", "default_price": 900}]}, format='json')
        self.assertTrue(RepairService.objects.get(name="Oil change").is_active)

    def test_one_bad_row_saves_nothing(self):
        response = self.client.post(self.url, {"services": [
            {"name": "Bearing replacement", "default_price": 400},
            {"name": "Broken row", "default_price": "not a number"},
            {"name": "Wheel alignment", "default_price": 1500},
        ]}, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        # A half-applied price list is worse than a rejected one.
        self.assertEqual(RepairService.objects.count(), 0)
        self.assertEqual(response.data['rows'][0]['row'], 2)
        self.assertIn("not a number", response.data['rows'][0]['error'].lower())

    def test_a_name_listed_twice_in_the_paste_is_rejected(self):
        response = self.client.post(self.url, {"services": [
            {"name": "Bearing replacement", "default_price": 400},
            {"name": "bearing  replacement", "default_price": 999},
        ]}, format='json')

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(RepairService.objects.count(), 0)
        self.assertIn("row 1", response.data['rows'][0]['error'].lower())

    def test_blank_names_and_negative_prices_are_rejected(self):
        for bad in ({"name": "   ", "default_price": 400},
                    {"name": "Negative", "default_price": -5}):
            response = self.client.post(self.url, {"services": [bad]}, format='json')
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, bad)
        self.assertEqual(RepairService.objects.count(), 0)

    def test_an_empty_paste_is_rejected(self):
        response = self.client.post(self.url, {"services": []}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_bulk_added_services_are_suggested_at_the_pos(self):
        self.client.post(self.url, {"services": [
            {"name": "Bearing replacement", "default_price": 400},
        ]}, format='json')

        response = self.client.get(reverse('get_repair_suggestions'))
        self.assertEqual(len(response.data), 1)
        self.assertTrue(response.data[0]['is_catalog'])
        self.assertEqual(float(response.data[0]['catalog_price']), 400)


class MinSellPriceTest(TestCase):
    """
    The per-part discount floor: cashiers shouldn't have to remember how far
    they may go on each part, so the part carries its own minimum selling price
    and the POS derives the allowance from it.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="minprice", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Brake Pad", part_number="BP-900",
            buy_price=500, sell_price=1000, stock_qty=10,
        )

    def test_min_sell_price_defaults_to_no_limit(self):
        self.assertIsNone(self.part.min_sell_price)

    def test_min_sell_price_is_set_on_creation_and_returned_by_the_api(self):
        response = self.client.post(reverse('add_part'), {
            'name': 'Oil Filter',
            'part_number': 'OF-900',
            'buy_price': 600,
            'sell_price': 1200,
            'min_sell_price': 1050,
            'stock_qty': 3,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(float(response.data['min_sell_price']), 1050.00)

        part = Part.objects.get(part_number='OF-900')
        self.assertEqual(float(part.min_sell_price), 1050.00)

        listed = self.client.get(reverse('get_parts')).data
        row = next(p for p in listed if p['part_number'] == 'OF-900')
        self.assertEqual(float(row['min_sell_price']), 1050.00)

    def test_blank_min_sell_price_is_stored_as_no_limit(self):
        # The add/edit form posts multipart FormData, so an empty number input
        # arrives as "" rather than being omitted.
        response = self.client.post(reverse('add_part'), {
            'name': 'Air Filter',
            'part_number': 'AF-900',
            'buy_price': 300,
            'sell_price': 500,
            'min_sell_price': '',
            'stock_qty': 1,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertIsNone(Part.objects.get(part_number='AF-900').min_sell_price)

    def test_update_part_can_set_and_then_clear_the_limit(self):
        url = reverse('update_part', args=[self.part.id])
        payload = {
            'name': 'Brake Pad', 'part_number': 'BP-900',
            'buy_price': 500, 'sell_price': 1000, 'stock_qty': 10,
        }

        response = self.client.put(url, {**payload, 'min_sell_price': 850}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(float(self.part.min_sell_price), 850.00)

        response = self.client.put(url, {**payload, 'min_sell_price': ''}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertIsNone(self.part.min_sell_price)

    def test_add_part_with_duplicate_part_number_updates_the_limit(self):
        # Re-submitting an existing part number takes the "smart update" branch,
        # which names each price field explicitly.
        response = self.client.post(reverse('add_part'), {
            'part_number': 'BP-900',
            'stock_qty': 5,
            'min_sell_price': 900,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(float(self.part.min_sell_price), 900.00)
        self.assertEqual(self.part.stock_qty, 15)

    def test_minimal_parts_endpoint_carries_the_pricing_the_pos_needs(self):
        self.part.min_sell_price = 800
        self.part.save()
        row = self.client.get(reverse('get_parts_minimal')).data[0]
        self.assertEqual(float(row['sell_price']), 1000.00)
        self.assertEqual(float(row['min_sell_price']), 800.00)


class PartInvestmentAndProfitTest(TestCase):
    """
    Per-part lifetime money figures shown in the Part Details modal:
    `total_invested` (what was actually paid for this part, from purchase
    history, net of returns) and the profit the sold units produced.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="investuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.supplier = Supplier.objects.create(name="SSA Parts")
        self.part = Part.objects.create(
            name="Radiator Cap", part_number="DN-RC004",
            buy_price=800, sell_price=1200, stock_qty=0,
        )

    def _row(self):
        response = self.client.get(reverse('get_parts'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return next(p for p in response.data if p['part_number'] == 'DN-RC004')

    def test_a_part_never_restocked_reports_zero_invested(self):
        row = self._row()
        self.assertEqual(float(row['total_invested']), 0.0)
        self.assertEqual(row['total_purchased'], 0)

    def test_invested_sums_each_restock_at_the_price_paid_at_the_time(self):
        RestockRecord.objects.create(part=self.part, supplier=self.supplier, quantity=10, buy_price=700)
        RestockRecord.objects.create(part=self.part, supplier=self.supplier, quantity=5, buy_price=900)

        row = self._row()
        # 10 * 700 + 5 * 900 — not 15 * the current average buy price.
        self.assertEqual(float(row['total_invested']), 11500.0)
        self.assertEqual(row['total_purchased'], 15)

    def test_returned_units_are_not_counted_as_invested(self):
        RestockRecord.objects.create(
            part=self.part, supplier=self.supplier, quantity=10, buy_price=700,
            returned_quantity=4, status=RestockRecord.STATUS_PARTIALLY_RETURNED,
        )
        RestockRecord.objects.create(
            part=self.part, supplier=self.supplier, quantity=5, buy_price=900,
            returned_quantity=5, status=RestockRecord.STATUS_FULLY_RETURNED,
        )

        row = self._row()
        # Only the 6 units kept from the first batch were really paid for.
        self.assertEqual(float(row['total_invested']), 4200.0)
        self.assertEqual(row['total_purchased'], 6)

    def test_profit_counts_completed_sales_and_ignores_cancelled_ones(self):
        RestockRecord.objects.create(part=self.part, supplier=self.supplier, quantity=20, buy_price=800)

        completed = Sale.objects.create(total_amount=0)
        SaleItem.objects.create(sale=completed, part=self.part, quantity=3, unit_price=1200, discount=100)

        cancelled = Sale.objects.create(total_amount=0, status='CANCELLED')
        SaleItem.objects.create(sale=cancelled, part=self.part, quantity=7, unit_price=1200, discount=0)

        row = self._row()
        self.assertEqual(row['total_sold'], 3)
        # (1200 - 100) * 3 revenue, against 800 * 3 cost -> 900 profit.
        self.assertEqual(float(row['total_revenue']), 3300.0)
        self.assertEqual(float(row['total_cost']), 2400.0)
        self.assertEqual(float(row['total_revenue']) - float(row['total_cost']), 900.0)
        # The cancelled sale's 7 units touch none of it.
        self.assertEqual(float(row['total_invested']), 16000.0)

    def test_restocking_through_the_api_builds_up_the_invested_total(self):
        url = reverse('restock_part', args=[self.part.id])
        response = self.client.post(url, {
            'entries': [{'supplier_id': self.supplier.id, 'quantity': 6, 'buy_price': 750}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        row = self._row()
        self.assertEqual(float(row['total_invested']), 4500.0)
        self.assertEqual(row['total_purchased'], 6)


class ActiveCartSaleDateTest(TestCase):
    """
    A backdate picked in the POS Payment modal belongs to the job card, so it
    has to survive leaving the page, a reload, and switching repair tabs.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="cartdate", password="password")
        self.client.force_authenticate(user=self.user)
        self.sync_url = reverse('sync_active_carts')
        self.list_url = reverse('get_active_carts')

    def _sync(self, carts):
        response = self.client.post(self.sync_url, carts, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_a_backdate_survives_a_round_trip(self):
        self._sync([{
            "id": "cart_a", "customer_name": "Nimal", "vehicle_number": "WP-1234",
            "items": [], "mileage": None, "notes": "", "sale_date": "2026-09-09",
        }])

        cart = ActiveCart.objects.get(id="cart_a")
        self.assertEqual(str(cart.sale_date), "2026-09-09")

        # What the POS reads back when the page is revisited.
        listed = self.client.get(self.list_url).data
        self.assertEqual(listed[0]['sale_date'], "2026-09-09")

    def test_each_repair_tab_keeps_its_own_date(self):
        self._sync([
            {"id": "cart_a", "items": [], "sale_date": "2026-09-09"},
            {"id": "cart_b", "items": [], "sale_date": "2026-08-01"},
            {"id": "cart_c", "items": [], "sale_date": None},
        ])

        by_id = {c['id']: c['sale_date'] for c in self.client.get(self.list_url).data}
        self.assertEqual(by_id["cart_a"], "2026-09-09")
        self.assertEqual(by_id["cart_b"], "2026-08-01")
        self.assertIsNone(by_id["cart_c"])

    def test_no_date_and_a_cleared_date_both_mean_today(self):
        # Omitted entirely by an older client...
        self._sync([{"id": "cart_a", "items": []}])
        self.assertIsNone(ActiveCart.objects.get(id="cart_a").sale_date)

        # ...and the "Today" button sends "" rather than dropping the key.
        self._sync([{"id": "cart_a", "items": [], "sale_date": "2026-09-09"}])
        self.assertIsNotNone(ActiveCart.objects.get(id="cart_a").sale_date)
        self._sync([{"id": "cart_a", "items": [], "sale_date": ""}])
        self.assertIsNone(ActiveCart.objects.get(id="cart_a").sale_date)


# --- VEHICLE INSPECTION ---

# A one-pixel PNG, enough for ImageField's dimension check to accept the upload.
TINY_PNG = (
    b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06'
    b'\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05'
    b'\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82'
)


class InspectionRatingTest(TestCase):
    """inspection_overall_rating is a pure function over the ratings blob, so
    it is tested without touching the database at all."""

    def test_the_overall_figure_is_the_mean_of_the_categories(self):
        self.assertEqual(inspection_overall_rating({'engine': 80, 'braking': 90}), 85.0)

    def test_a_category_left_unrated_is_skipped_not_counted_as_zero(self):
        # Three systems at 90 and one never looked at is a 90, not a 67.5.
        rated = inspection_overall_rating({'a': 90, 'b': 90, 'c': 90, 'd': ''})
        self.assertEqual(rated, 90.0)

    def test_an_empty_sheet_rates_zero_rather_than_dividing_by_zero(self):
        self.assertEqual(inspection_overall_rating({}), 0)
        self.assertEqual(inspection_overall_rating(None), 0)

    def test_out_of_range_and_junk_figures_are_clamped_or_ignored(self):
        self.assertEqual(inspection_overall_rating({'a': 150, 'b': -20}), 50.0)
        self.assertEqual(inspection_overall_rating({'a': 'abc', 'b': 60}), 60.0)


class VehicleInspectionAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='inspector', password='pw')
        self.client.force_authenticate(user=self.user)
        # This shop continues a paper book that ended at 3794.
        shop = ShopSettings.load()
        shop.inspection_number_start = 3794
        shop.save()

    def _payload(self, **overrides):
        payload = {
            'inspector_name': 'Naveen Nimesh',
            'customer_name': 'Mr. Nipuni Chandrasena',
            'date': '2026-07-31',
            'time': '14:37',
            'vehicle_number': 'wp cal-3421',
            'chassis_number': 'GP5-3074330',
            'make_model': 'Honda Fit',
            'year': 2014,
            'fuel_type': 'Hybrid',
            'mileage': 163710,
            'checklist': {'engine': {'oil_leaks': 'Yes', 'turbo': 'None'}},
            'ratings': {'engine': 84, 'braking': 86},
            'system_scan': {'ecm_cpf': 'Normal', 'abs': 'Fault Detected'},
            'dtc_codes': [
                {'code': 'P0300', 'module': 'ECM',
                 'description': 'Random/Multiple Cylinder Misfire Detected', 'status': 'Active'},
            ],
            'recommendations': {'engine': 'Engine tune up service needs to be done.'},
        }
        payload.update(overrides)
        return payload

    def test_create_registers_an_unknown_plate_and_links_it(self):
        response = self.client.post(reverse('create_inspection'), self._payload(), format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        # The plate is normalized on the way in, the way every other plate is.
        self.assertEqual(response.data['vehicle_number'], 'WP CAL-3421')
        vehicle = CustomerVehicle.objects.get(vehicle_number='WP CAL-3421')
        self.assertEqual(response.data['vehicle'], vehicle.id)
        self.assertEqual(vehicle.make, 'Honda')
        self.assertEqual(vehicle.model, 'Fit')

    def test_create_reuses_a_plate_already_in_the_registry(self):
        existing = CustomerVehicle.objects.create(vehicle_number='WP CAL-3421', make='Honda')
        self.client.post(reverse('create_inspection'), self._payload(), format='json')
        self.assertEqual(CustomerVehicle.objects.filter(vehicle_number='WP CAL-3421').count(), 1)
        self.assertEqual(existing.inspections.count(), 1)

    def test_a_new_business_starts_at_one(self):
        shop = ShopSettings.load()
        shop.inspection_number_start = 0
        shop.save()
        first = self.client.post(reverse('create_inspection'), self._payload(), format='json')
        self.assertEqual(first.data['inspection_number'], '00001')

    def test_the_number_continues_the_paper_series(self):
        first = self.client.post(reverse('create_inspection'), self._payload(), format='json')
        self.assertEqual(first.data['inspection_number'], '03795')
        second = self.client.post(
            reverse('create_inspection'), self._payload(vehicle_number='WP ABC-1111'), format='json'
        )
        self.assertEqual(second.data['inspection_number'], '03796')

    def test_the_overall_rating_is_averaged_and_never_taken_from_the_client(self):
        response = self.client.post(
            reverse('create_inspection'),
            self._payload(overall_rating=100),
            format='json',
        )
        # 84 and 86 average to 85 — the 100 the client asked for is ignored.
        self.assertEqual(float(response.data['overall_rating']), 85.0)

    def test_the_json_blobs_round_trip_intact(self):
        created = self.client.post(reverse('create_inspection'), self._payload(), format='json')
        fetched = self.client.get(reverse('get_inspection', args=[created.data['id']]))
        self.assertEqual(fetched.data['checklist'], {'engine': {'oil_leaks': 'Yes', 'turbo': 'None'}})
        self.assertEqual(fetched.data['system_scan'], {'ecm_cpf': 'Normal', 'abs': 'Fault Detected'})
        self.assertEqual(fetched.data['dtc_codes'][0]['code'], 'P0300')

    def test_blank_dtc_rows_are_dropped_and_extra_columns_stripped(self):
        response = self.client.post(
            reverse('create_inspection'),
            self._payload(dtc_codes=[
                {'code': 'P0420', 'module': 'ECM', 'description': 'Catalyst', 'status': 'History',
                 'injected': 'should not persist'},
                {'code': '', 'module': '', 'description': '', 'status': 'Active'},
            ]),
            format='json',
        )
        rows = response.data['dtc_codes']
        # The editor always keeps one empty row on screen; it must not be saved.
        self.assertEqual(len(rows), 1)
        self.assertEqual(set(rows[0]), {'code', 'module', 'description', 'status'})

    def test_a_blank_category_rating_is_not_stored_as_zero(self):
        response = self.client.post(
            reverse('create_inspection'),
            self._payload(ratings={'engine': 84, 'braking': ''}),
            format='json',
        )
        self.assertEqual(response.data['ratings'], {'engine': 84})
        self.assertEqual(float(response.data['overall_rating']), 84.0)

    def test_search_matches_number_plate_customer_and_inspector(self):
        self.client.post(reverse('create_inspection'), self._payload(), format='json')
        for term in ('03795', 'CAL-3421', 'Nipuni', 'Naveen', 'GP5-3074330'):
            found = self.client.get(reverse('get_inspections'), {'search': term})
            self.assertEqual(len(found.data), 1, f"search failed for {term!r}")
        self.assertEqual(len(self.client.get(reverse('get_inspections'), {'search': 'zzz'}).data), 0)

    def test_changing_the_plate_repoints_the_vehicle_link(self):
        created = self.client.post(reverse('create_inspection'), self._payload(), format='json')
        updated = self.client.patch(
            reverse('update_inspection', args=[created.data['id']]),
            {'vehicle_number': 'WP XYZ-9999'},
            format='json',
        )
        self.assertEqual(updated.data['vehicle_number'], 'WP XYZ-9999')
        self.assertEqual(
            updated.data['vehicle'],
            CustomerVehicle.objects.get(vehicle_number='WP XYZ-9999').id,
        )

    def test_a_higher_reading_refreshes_the_registry_and_a_lower_one_does_not(self):
        vehicle = CustomerVehicle.objects.create(vehicle_number='WP CAL-3421', current_mileage=150000)
        self.client.post(reverse('create_inspection'), self._payload(), format='json')
        vehicle.refresh_from_db()
        self.assertEqual(vehicle.current_mileage, 163710)

        self.client.post(
            reverse('create_inspection'),
            self._payload(mileage=90000, vehicle_number='WP CAL-3421'),
            format='json',
        )
        vehicle.refresh_from_db()
        # A mistyped lower figure must not rewrite the vehicle's mileage history.
        self.assertEqual(vehicle.current_mileage, 163710)

    def test_a_vehicle_lists_its_own_inspections(self):
        self.client.post(reverse('create_inspection'), self._payload(), format='json')
        vehicle = CustomerVehicle.objects.get(vehicle_number='WP CAL-3421')
        listed = self.client.get(reverse('get_vehicle_inspections', args=[vehicle.id]))
        self.assertEqual(len(listed.data), 1)

    def test_deleting_an_inspection_leaves_the_vehicle_registered(self):
        created = self.client.post(reverse('create_inspection'), self._payload(), format='json')
        response = self.client.delete(reverse('delete_inspection', args=[created.data['id']]))
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(VehicleInspection.objects.count(), 0)
        self.assertTrue(CustomerVehicle.objects.filter(vehicle_number='WP CAL-3421').exists())


@override_settings(
    # settings.py points STORAGES["default"] at Cloudinary and sets no
    # MEDIA_ROOT, so an unpatched test here would upload to the live media
    # account over the network — and django_cleanup would then delete from it.
    # Send the files to a throwaway directory instead.
    MEDIA_ROOT=tempfile.mkdtemp(),
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "django.core.files.storage.StaticFilesStorage"},
    },
)
class InspectionMultipartSaveTest(TestCase):
    """
    The editor saves the whole sheet in one multipart request: the two photos
    as files, the five JSON blobs as JSON strings alongside them. These tests
    pin that contract down, because the entire client design rests on DRF's
    JSONField parsing a JSON string when the input came from a form.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='inspector', password='pw')
        self.client.force_authenticate(user=self.user)

    def _form(self, **overrides):
        form = {
            'inspector_name': 'Naveen Nimesh',
            'vehicle_number': 'WP CAL-3421',
            'make_model': 'Honda Fit',
            'checklist': json.dumps({'engine': {'oil_leaks': 'Yes'}}),
            'ratings': json.dumps({'engine': 84}),
            'system_scan': json.dumps({'abs': 'Normal'}),
            'dtc_codes': json.dumps([{'code': 'P0300', 'module': 'ECM',
                                      'description': 'Misfire', 'status': 'Active'}]),
            'recommendations': json.dumps({'engine': 'Tune up.'}),
        }
        form.update(overrides)
        return form

    def _png(self, name):
        return SimpleUploadedFile(name, TINY_PNG, content_type='image/png')

    def test_json_string_fields_are_parsed_out_of_a_multipart_save(self):
        response = self.client.post(
            reverse('create_inspection'), self._form(), format='multipart'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        # Parsed into real structures, not stored as the strings they arrived as.
        self.assertEqual(response.data['checklist'], {'engine': {'oil_leaks': 'Yes'}})
        self.assertEqual(response.data['ratings'], {'engine': 84})
        self.assertEqual(response.data['dtc_codes'][0]['code'], 'P0300')
        self.assertEqual(float(response.data['overall_rating']), 84.0)

    def test_blank_scalars_in_a_multipart_save_arrive_as_null(self):
        # Empty date/time/year/mileage inputs post as "" from a form; the
        # columns are nullable and must not choke on that.
        response = self.client.post(
            reverse('create_inspection'),
            self._form(date='', time='', year='', mileage=''),
            format='multipart',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        for field in ('date', 'time', 'year', 'mileage'):
            self.assertIsNone(response.data[field], f"{field} should be null")

    def test_both_photos_are_stored_from_one_multipart_post(self):
        response = self.client.post(
            reverse('create_inspection'),
            self._form(front_image=self._png('front.png'), rear_image=self._png('rear.png')),
            format='multipart',
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertTrue(response.data['front_image'])
        self.assertTrue(response.data['rear_image'])
        inspection = VehicleInspection.objects.get(pk=response.data['id'])
        self.assertIn('inspections/', inspection.front_image.name)

    def test_a_later_save_without_photo_fields_keeps_the_stored_ones(self):
        """
        The editor omits a photo field entirely unless the inspector picked a
        new File — on edit the value in state is a URL string, not a File. This
        is the server side of that contract: a PATCH that doesn't mention the
        photos must leave them alone.
        """
        created = self.client.post(
            reverse('create_inspection'),
            self._form(front_image=self._png('front.png'), rear_image=self._png('rear.png')),
            format='multipart',
        )
        stored_front = VehicleInspection.objects.get(pk=created.data['id']).front_image.name

        updated = self.client.patch(
            reverse('update_inspection', args=[created.data['id']]),
            {'inspector_name': 'Someone Else', 'ratings': json.dumps({'engine': 60})},
            format='multipart',
        )
        self.assertEqual(updated.status_code, status.HTTP_200_OK)
        inspection = VehicleInspection.objects.get(pk=created.data['id'])
        self.assertEqual(inspection.front_image.name, stored_front)
        self.assertEqual(inspection.inspector_name, 'Someone Else')
        # And the blobs still parse on a PATCH, not just on create.
        self.assertEqual(inspection.ratings, {'engine': 60})

    def test_a_photo_can_be_replaced_by_sending_a_new_file(self):
        created = self.client.post(
            reverse('create_inspection'),
            self._form(front_image=self._png('front.png')),
            format='multipart',
        )
        original = VehicleInspection.objects.get(pk=created.data['id']).front_image.name
        self.client.patch(
            reverse('update_inspection', args=[created.data['id']]),
            {'front_image': self._png('replacement.png')},
            format='multipart',
        )
        inspection = VehicleInspection.objects.get(pk=created.data['id'])
        self.assertNotEqual(inspection.front_image.name, original)
        self.assertIn('replacement', inspection.front_image.name)


class InspectionCustomFieldTest(TestCase):
    """Ad-hoc rows the inspector adds for a vehicle the catalog doesn't cover."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='inspector', password='pw')
        self.client.force_authenticate(user=self.user)

    def _create(self, **overrides):
        payload = {
            'vehicle_number': 'WP CAL-3421',
            'checklist': {'engine': {'oil_leaks': 'Yes'}},
        }
        payload.update(overrides)
        return self.client.post(reverse('create_inspection'), payload, format='json')

    def test_custom_fields_round_trip(self):
        response = self._create(custom_fields={
            'engine': [
                {'label': 'Hybrid Battery Health', 'value': '78%', 'free': True},
                {'label': 'Spare Tyre', 'value': 'Good', 'free': False},
            ],
        })
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        fetched = self.client.get(reverse('get_inspection', args=[response.data['id']]))
        rows = fetched.data['custom_fields']['engine']
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0], {'label': 'Hybrid Battery Health', 'value': '78%', 'free': True})
        # Order is preserved — the rows print as the inspector added them.
        self.assertEqual(rows[1]['label'], 'Spare Tyre')

    def test_a_row_with_no_label_is_dropped_but_a_blank_value_survives(self):
        """
        The editor keeps an empty row on screen to type into, so an unlabelled
        row must not be saved. A labelled row whose value isn't filled in yet
        must survive, or it would vanish from the screen the moment it is saved.
        """
        response = self._create(custom_fields={
            'engine': [
                {'label': '', 'value': 'Good'},
                {'label': 'Not Yet Assessed', 'value': ''},
            ],
        })
        rows = response.data['custom_fields']['engine']
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['label'], 'Not Yet Assessed')
        self.assertEqual(rows[0]['value'], '')

    def test_extra_row_keys_are_stripped(self):
        response = self._create(custom_fields={
            'engine': [{'label': 'Spare Tyre', 'value': 'Good', 'injected': 'nope'}],
        })
        self.assertEqual(set(response.data['custom_fields']['engine'][0]), {'label', 'value', 'free'})

    def test_a_section_whose_rows_are_all_unlabelled_is_dropped_entirely(self):
        response = self._create(custom_fields={'engine': [{'label': '', 'value': ''}]})
        self.assertEqual(response.data['custom_fields'], {})

    def test_custom_fields_do_not_leak_into_the_checklist(self):
        # The two are separate columns; the checklist stays exactly the catalog.
        response = self._create(custom_fields={'engine': [{'label': 'Spare Tyre', 'value': 'Good'}]})
        self.assertEqual(response.data['checklist'], {'engine': {'oil_leaks': 'Yes'}})


class InspectionExcludedSectionTest(TestCase):
    """Sections switched off because they don't apply to this vehicle."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='inspector', password='pw')
        self.client.force_authenticate(user=self.user)

    def _create(self, **overrides):
        payload = {
            'vehicle_number': 'WP CAL-3421',
            'checklist': {'engine': {'oil_leaks': 'Yes'}},
            'ratings': {'engine': 90, 'braking': 90, 'transmission': 30},
        }
        payload.update(overrides)
        return self.client.post(reverse('create_inspection'), payload, format='json')

    def test_an_excluded_section_is_left_out_of_the_overall_rating(self):
        # Without the exclusion the average is 70; with it, 90.
        included = self._create()
        self.assertEqual(float(included.data['overall_rating']), 70.0)

        excluded = self._create(vehicle_number='WP ABC-1111', excluded_sections=['transmission'])
        self.assertEqual(float(excluded.data['overall_rating']), 90.0)

    def test_excluding_an_unrated_section_changes_nothing(self):
        response = self._create(excluded_sections=['exhaust'])
        self.assertEqual(float(response.data['overall_rating']), 70.0)

    def test_the_excluded_list_round_trips_deduplicated(self):
        response = self._create(excluded_sections=['transmission', 'scan', 'transmission'])
        self.assertEqual(response.data['excluded_sections'], ['transmission', 'scan'])

    def test_re_including_a_section_restores_it_to_the_average(self):
        created = self._create(excluded_sections=['transmission'])
        self.assertEqual(float(created.data['overall_rating']), 90.0)

        updated = self.client.patch(
            reverse('update_inspection', args=[created.data['id']]),
            {'excluded_sections': []},
            format='json',
        )
        # The rating was kept while excluded, so re-including it brings it back.
        self.assertEqual(float(updated.data['overall_rating']), 70.0)
        self.assertEqual(updated.data['ratings']['transmission'], 30)

    def test_an_inspection_saved_without_the_field_prints_everything(self):
        """Backward compatibility: absent means nothing is excluded."""
        response = self._create()
        self.assertEqual(response.data['excluded_sections'], [])


class InspectionRegistrySyncTest(TestCase):
    """
    The inspection sheet and the vehicle registry feed each other: typing a
    known plate fills the sheet from the registry, and inspecting an unknown
    one files the vehicle properly rather than leaving a bare plate behind.
    """

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='inspector', password='pw')
        self.client.force_authenticate(user=self.user)

    def _create(self, **overrides):
        payload = {
            'vehicle_number': 'WP CAL-3421',
            'make_model': 'Honda Fit',
            'year': 2014,
            'chassis_number': 'GP5-3074330',
            'fuel_type': 'Hybrid',
            'mileage': 163710,
            'checklist': {'engine': {'oil_leaks': 'Yes'}},
        }
        payload.update(overrides)
        return self.client.post(reverse('create_inspection'), payload, format='json')

    def test_an_unknown_plate_is_filed_with_everything_the_sheet_carries(self):
        self._create()
        vehicle = CustomerVehicle.objects.get(vehicle_number='WP CAL-3421')
        self.assertEqual(vehicle.make, 'Honda')
        self.assertEqual(vehicle.model, 'Fit')
        self.assertEqual(vehicle.year, 2014)
        self.assertEqual(vehicle.chassis_number, 'GP5-3074330')
        self.assertEqual(vehicle.fuel_type, 'Hybrid')
        # Mileage still travels through _refresh_vehicle_mileage.
        self.assertEqual(vehicle.current_mileage, 163710)

    def test_an_existing_vehicle_keeps_the_details_it_already_had(self):
        """The registry is the curated record; one inspection must not rewrite it."""
        CustomerVehicle.objects.create(
            vehicle_number='WP CAL-3421', make='Toyota', model='Aqua',
            year=2016, chassis_number='OLD-CHASSIS', fuel_type='Petrol',
        )
        self._create()
        vehicle = CustomerVehicle.objects.get(vehicle_number='WP CAL-3421')
        self.assertEqual(vehicle.make, 'Toyota')
        self.assertEqual(vehicle.model, 'Aqua')
        self.assertEqual(vehicle.year, 2016)
        self.assertEqual(vehicle.chassis_number, 'OLD-CHASSIS')
        self.assertEqual(vehicle.fuel_type, 'Petrol')

    def test_an_existing_vehicle_gains_only_what_it_was_missing(self):
        CustomerVehicle.objects.create(vehicle_number='WP CAL-3421', make='Honda')
        self._create()
        vehicle = CustomerVehicle.objects.get(vehicle_number='WP CAL-3421')
        # Had a make already, so that stands; the blanks are filled in.
        self.assertEqual(vehicle.make, 'Honda')
        self.assertEqual(vehicle.model, 'Fit')
        self.assertEqual(vehicle.chassis_number, 'GP5-3074330')
        self.assertEqual(vehicle.fuel_type, 'Hybrid')
        self.assertEqual(vehicle.year, 2014)

    def test_filling_blanks_does_not_disturb_the_mileage_reading_stamp(self):
        """
        CustomerVehicle.save() stamps mileage_updated_at whenever the number
        moves, so a save that only fills in a chassis number must not look
        like a fresh odometer reading.
        """
        vehicle = CustomerVehicle.objects.create(
            vehicle_number='WP CAL-3421', current_mileage=200000,
        )
        stamped = vehicle.mileage_updated_at
        self._create(mileage=100)  # lower, so the mileage rule ignores it
        vehicle.refresh_from_db()
        self.assertEqual(vehicle.current_mileage, 200000)
        self.assertEqual(vehicle.mileage_updated_at, stamped)

    def test_a_sheet_with_no_extra_details_still_registers_the_plate(self):
        self._create(make_model='', year=None, chassis_number='', fuel_type='', mileage=None)
        self.assertTrue(CustomerVehicle.objects.filter(vehicle_number='WP CAL-3421').exists())

    def test_a_sheet_with_only_a_plate_saves(self):
        """
        An inspector opens the job, records the vehicle, and works through the
        207 components afterwards — so a sheet carrying nothing but a plate is
        a normal starting point and must save.
        """
        response = self.client.post(
            reverse('create_inspection'), {'vehicle_number': 'WP CAL-3421'}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        self.assertEqual(response.data['checklist'], {})
        self.assertEqual(float(response.data['overall_rating']), 0.0)
        self.assertTrue(response.data['inspection_number'])
        # The plate is still filed, so the sheet has a vehicle to hang off.
        self.assertTrue(CustomerVehicle.objects.filter(vehicle_number='WP CAL-3421').exists())


class VehicleLookupAPITest(TestCase):
    """The endpoint the inspection and estimate forms auto-fill from."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username='u', password='pw')
        self.client.force_authenticate(user=self.user)
        self.vehicle = CustomerVehicle.objects.create(
            vehicle_number='WP CAL-3421', make='Honda', model='Fit', year=2014,
            chassis_number='GP5-3074330', fuel_type='Hybrid', current_mileage=163710,
        )

    def test_lookup_returns_every_field_the_auto_fill_needs(self):
        response = self.client.get(reverse('lookup_vehicle'), {'vehicle_number': 'WP CAL-3421'})
        self.assertTrue(response.data['found'])
        v = response.data['vehicle']
        for field in ('make', 'model', 'year', 'chassis_number', 'fuel_type', 'current_mileage'):
            self.assertIn(field, v, f"{field} missing from the lookup payload")
        self.assertEqual(v['chassis_number'], 'GP5-3074330')
        self.assertEqual(v['fuel_type'], 'Hybrid')

    def test_lookup_is_case_and_whitespace_insensitive(self):
        response = self.client.get(reverse('lookup_vehicle'), {'vehicle_number': '  wp cal-3421 '})
        self.assertTrue(response.data['found'])

    def test_an_unknown_plate_reports_not_found_rather_than_erroring(self):
        response = self.client.get(reverse('lookup_vehicle'), {'vehicle_number': 'NOT-HERE'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertFalse(response.data['found'])

    def test_a_blank_plate_is_rejected(self):
        response = self.client.get(reverse('lookup_vehicle'), {'vehicle_number': ''})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


class PurchaseOrderAPITest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="testuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.toyota = Supplier.objects.create(name="Toyota Lanka")
        self.denso = Supplier.objects.create(name="Denso Distributors")
        self.pads = Part.objects.create(
            name="Brake pads", part_number="BP-1", brand="Toyota",
            buy_price=1000, sell_price=2000, stock_qty=10, supplier=self.toyota,
        )
        self.filter = Part.objects.create(
            name="Air Filter", part_number="AF-1", brand="Toyota",
            buy_price=500, sell_price=900, stock_qty=2, supplier=self.toyota,
        )
        self.coil = Part.objects.create(
            name="Ignition Coil", part_number="IC-1", brand="Denso",
            buy_price=6000, sell_price=12000, stock_qty=0, supplier=self.denso,
        )
        self.add_url = reverse('add_purchase_order_item')

    def _add(self, part, supplier, quantity):
        return self.client.post(
            self.add_url,
            {"part_id": str(part.id), "supplier_id": supplier.id, "quantity": quantity},
            format='json',
        )

    def test_items_are_grouped_into_one_draft_per_supplier(self):
        first = self._add(self.pads, self.toyota, 4)
        self.assertEqual(first.status_code, status.HTTP_201_CREATED)
        self.assertTrue(first.data['created'])
        self._add(self.filter, self.toyota, 2)
        self._add(self.coil, self.denso, 1)

        self.assertEqual(PurchaseOrder.objects.count(), 2)
        toyota_po = PurchaseOrder.objects.get(supplier=self.toyota)
        self.assertEqual(toyota_po.items.count(), 2)
        self.assertEqual(toyota_po.status, PurchaseOrder.STATUS_DRAFT)
        self.assertEqual(PurchaseOrder.objects.get(supplier=self.denso).items.count(), 1)
        self.assertEqual(
            sorted(PurchaseOrder.objects.values_list('po_number', flat=True)),
            ["PO-0001", "PO-0002"],
        )

    def test_adding_same_part_again_increases_quantity(self):
        self._add(self.pads, self.toyota, 4)
        response = self._add(self.pads, self.toyota, 3)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        items = response.data['purchase_order']['items']
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['quantity'], 7)

    def test_supplier_is_required(self):
        response = self.client.post(
            self.add_url, {"part_id": str(self.pads.id), "quantity": 1}, format='json'
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_ordered_draft_is_closed_and_next_item_starts_a_new_one(self):
        po_id = self._add(self.pads, self.toyota, 4).data['purchase_order']['id']
        response = self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))
        self.assertEqual(response.data['status'], PurchaseOrder.STATUS_ORDERED)

        second = self._add(self.filter, self.toyota, 1)
        self.assertTrue(second.data['created'])
        self.assertNotEqual(second.data['purchase_order']['id'], po_id)

    def test_receiving_adds_stock_and_restock_history(self):
        po_id = self._add(self.pads, self.toyota, 10).data['purchase_order']['id']
        self._add(self.filter, self.toyota, 5)
        self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))
        po = PurchaseOrder.objects.get(pk=po_id)
        pads_item = po.items.get(part=self.pads)
        filter_item = po.items.get(part=self.filter)

        response = self.client.post(
            reverse('receive_purchase_order', args=[po_id]),
            {
                "invoice_number": "INV-77",
                "items": [
                    # Delivered in full at a higher price than expected.
                    {"id": pads_item.id, "received_quantity": 10, "unit_price": "1200", "sell_price": "2400"},
                    # Not delivered at all.
                    {"id": filter_item.id, "received_quantity": 0, "unit_price": "500"},
                ],
            },
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], PurchaseOrder.STATUS_RECEIVED)

        self.pads.refresh_from_db()
        self.filter.refresh_from_db()
        self.assertEqual(self.pads.stock_qty, 20)
        # (10 x 1000 + 10 x 1200) / 20
        self.assertEqual(float(self.pads.buy_price), 1100.0)
        self.assertEqual(self.filter.stock_qty, 2)
        # A new selling price is applied; a line without one keeps its own.
        self.assertEqual(float(self.pads.sell_price), 2400.0)
        self.assertEqual(float(self.filter.sell_price), 900.0)

        record = RestockRecord.objects.get(part=self.pads)
        self.assertEqual(record.supplier, self.toyota)
        self.assertEqual(record.invoice_number, "INV-77")
        self.assertFalse(RestockRecord.objects.filter(part=self.filter).exists())

        # A received order is closed: it can't be received twice or deleted.
        again = self.client.post(reverse('receive_purchase_order', args=[po_id]), {}, format='json')
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)
        delete = self.client.delete(reverse('delete_purchase_order', args=[po_id]))
        self.assertEqual(delete.status_code, status.HTTP_400_BAD_REQUEST)

    def test_receiving_nothing_is_rejected(self):
        po_id = self._add(self.pads, self.toyota, 3).data['purchase_order']['id']
        self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))
        item_id = PurchaseOrder.objects.get(pk=po_id).items.get().id
        response = self.client.post(
            reverse('receive_purchase_order', args=[po_id]),
            {"items": [{"id": item_id, "received_quantity": 0}]},
            format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.pads.refresh_from_db()
        self.assertEqual(self.pads.stock_qty, 10)

    def test_order_still_lists_a_part_deleted_after_ordering(self):
        po_id = self._add(self.coil, self.denso, 2).data['purchase_order']['id']
        self.coil.delete()
        response = self.client.get(reverse('get_purchase_order', args=[po_id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        item = response.data['items'][0]
        self.assertEqual(item['part_name'], "Ignition Coil")
        self.assertEqual(item['part_number'], "IC-1")
        self.assertIsNone(item['current_stock'])

    def _ordered_po(self):
        po_id = self._add(self.pads, self.toyota, 10).data['purchase_order']['id']
        self._add(self.filter, self.toyota, 5)
        self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))
        return PurchaseOrder.objects.get(pk=po_id)

    def _receive(self, po, pads_qty=10, pads_price="1200", pads_sell="2400", filter_qty=5):
        return self.client.post(
            reverse('receive_purchase_order', args=[po.id]),
            {
                "invoice_number": "INV-1",
                "items": [
                    {"id": po.items.get(part=self.pads).id, "received_quantity": pads_qty,
                     "unit_price": pads_price, "sell_price": pads_sell},
                    {"id": po.items.get(part=self.filter).id, "received_quantity": filter_qty, "unit_price": "500"},
                ],
            },
            format='json',
        )

    def test_revert_restores_stock_prices_and_history(self):
        po = self._ordered_po()
        self.assertEqual(self._receive(po).status_code, status.HTTP_200_OK)

        response = self.client.post(reverse('revert_purchase_order', args=[po.id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['status'], PurchaseOrder.STATUS_ORDERED)
        self.assertEqual(response.data['invoice_number'], "")
        self.assertTrue(all(i['received_quantity'] == 0 for i in response.data['items']))

        self.pads.refresh_from_db()
        self.filter.refresh_from_db()
        self.assertEqual(self.pads.stock_qty, 10)
        self.assertEqual(float(self.pads.buy_price), 1000.0)
        self.assertEqual(float(self.pads.sell_price), 2000.0)
        self.assertEqual(self.filter.stock_qty, 2)
        self.assertEqual(float(self.filter.buy_price), 500.0)
        self.assertFalse(RestockRecord.objects.exists())

        # Corrected and received again.
        self.assertEqual(self._receive(po, pads_qty=8, pads_price="1100", pads_sell="").status_code, status.HTTP_200_OK)
        self.pads.refresh_from_db()
        self.assertEqual(self.pads.stock_qty, 18)
        # (10 x 1000 + 8 x 1100) / 18
        self.assertAlmostEqual(float(self.pads.buy_price), 1044.44, places=2)
        self.assertEqual(float(self.pads.sell_price), 2000.0)

    def test_revert_refused_when_stock_already_sold(self):
        po = self._ordered_po()
        self._receive(po)
        Part.objects.filter(pk=self.filter.pk).update(stock_qty=3)  # 4 of the 7 sold

        response = self.client.post(reverse('revert_purchase_order', args=[po.id]))
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("Air Filter", response.data['error'])
        po.refresh_from_db()
        self.pads.refresh_from_db()
        self.assertEqual(po.status, PurchaseOrder.STATUS_RECEIVED)
        self.assertEqual(self.pads.stock_qty, 20)  # untouched
        self.assertEqual(RestockRecord.objects.count(), 2)

    def test_revert_refused_unless_received(self):
        po = self._ordered_po()
        response = self.client.post(reverse('revert_purchase_order', args=[po.id]))
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_revert_finds_records_of_orders_received_before_linking(self):
        po = self._ordered_po()
        self._receive(po, pads_sell="")
        # Simulate an order received before lines were linked to their record.
        po.items.update(restock_record=None)

        response = self.client.post(reverse('revert_purchase_order', args=[po.id]))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.pads.refresh_from_db()
        self.assertEqual(self.pads.stock_qty, 10)
        self.assertFalse(RestockRecord.objects.exists())

    def _to_draft(self, po_id):
        return self.client.post(reverse('revert_purchase_order_to_draft', args=[po_id]))

    def test_ordered_order_can_go_back_to_draft_and_take_new_items(self):
        po_id = self._add(self.pads, self.toyota, 4).data['purchase_order']['id']
        self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))

        response = self._to_draft(po_id)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['purchase_order']['status'], PurchaseOrder.STATUS_DRAFT)
        self.assertIsNone(response.data['purchase_order']['ordered_at'])
        self.assertEqual(response.data['merged_from'], [])

        added = self._add(self.filter, self.toyota, 1)
        self.assertEqual(added.data['purchase_order']['id'], po_id)

    def test_going_back_to_draft_merges_the_newer_draft(self):
        po_id = self._add(self.pads, self.toyota, 4).data['purchase_order']['id']
        self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))
        newer = self._add(self.pads, self.toyota, 3).data['purchase_order']
        self._add(self.filter, self.toyota, 2)
        self.assertNotEqual(newer['id'], po_id)
        # Another supplier's draft is left alone.
        denso_id = self._add(self.coil, self.denso, 1).data['purchase_order']['id']

        response = self._to_draft(po_id)
        self.assertEqual(response.data['merged_from'], [newer['po_number']])
        quantities = {i['part_name']: i['quantity'] for i in response.data['purchase_order']['items']}
        self.assertEqual(quantities, {"Brake Pads": 7, "Air Filter": 2})
        self.assertFalse(PurchaseOrder.objects.filter(pk=newer['id']).exists())
        self.assertTrue(PurchaseOrder.objects.filter(pk=denso_id, status=PurchaseOrder.STATUS_DRAFT).exists())

    def test_only_an_ordered_order_can_go_back_to_draft(self):
        po_id = self._add(self.pads, self.toyota, 2).data['purchase_order']['id']
        self.assertEqual(self._to_draft(po_id).status_code, status.HTTP_400_BAD_REQUEST)

        po = self._ordered_po()
        self._receive(po)
        self.assertEqual(self._to_draft(po.id).status_code, status.HTTP_400_BAD_REQUEST)

    def test_cancelled_order_can_go_back_to_draft_and_merges_open_draft(self):
        po_id = self._add(self.pads, self.toyota, 4).data['purchase_order']['id']
        self.client.post(reverse('mark_purchase_order_ordered', args=[po_id]))
        self.client.post(reverse('cancel_purchase_order', args=[po_id]))
        newer = self._add(self.pads, self.toyota, 1).data['purchase_order']

        response = self._to_draft(po_id)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['purchase_order']['status'], PurchaseOrder.STATUS_DRAFT)
        self.assertEqual(response.data['merged_from'], [newer['po_number']])
        self.assertEqual(response.data['purchase_order']['items'][0]['quantity'], 5)

    def test_a_draft_cannot_be_received(self):
        po_id = self._add(self.pads, self.toyota, 3).data['purchase_order']['id']
        response = self.client.post(reverse('receive_purchase_order', args=[po_id]), {}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("ordered", response.data['error'])
        self.pads.refresh_from_db()
        self.assertEqual(self.pads.stock_qty, 10)

    def _lines(self, part):
        return self.client.get(reverse('get_part_purchase_order_lines', args=[part.id])).data

    def test_part_lines_list_every_supplier_order_it_is_on(self):
        toyota_po = self._add(self.pads, self.toyota, 4).data['purchase_order']
        denso_po = self._add(self.pads, self.denso, 2).data['purchase_order']

        lines = self._lines(self.pads)
        by_supplier = {line['supplier_name']: line for line in lines}
        self.assertEqual(set(by_supplier), {"Toyota Lanka", "Denso Distributors"})
        self.assertEqual(by_supplier["Toyota Lanka"]['quantity'], 4)
        self.assertEqual(by_supplier["Toyota Lanka"]['po_number'], toyota_po['po_number'])
        self.assertEqual(by_supplier["Denso Distributors"]['quantity'], 2)
        self.assertEqual(by_supplier["Denso Distributors"]['purchase_order_id'], denso_po['id'])

    def test_part_lines_leave_out_received_and_cancelled_orders(self):
        po = self._ordered_po()
        self._receive(po)
        cancelled_id = self._add(self.pads, self.denso, 1).data['purchase_order']['id']
        self.client.post(reverse('mark_purchase_order_ordered', args=[cancelled_id]))
        self.client.post(reverse('cancel_purchase_order', args=[cancelled_id]))
        self.assertEqual(self._lines(self.pads), [])

        self._add(self.pads, self.toyota, 3)
        lines = self._lines(self.pads)
        self.assertEqual(len(lines), 1)
        self.assertEqual(lines[0]['status'], PurchaseOrder.STATUS_DRAFT)



class CompatiblePartsAPITest(TestCase):
    """Interchangeable-part groups: link, join, merge, unlink, delete."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="compatuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.a, self.b, self.c, self.d = [
            Part.objects.create(name=f"Filter {x}", part_number=f"F-{x}", buy_price=100, sell_price=200, stock_qty=1)
            for x in "ABCD"
        ]

    def _link(self, part, other):
        return self.client.post(reverse('link_compatible_part', args=[part.pk]), {"part_id": str(other.pk)}, format='json')

    def _unlink(self, part):
        return self.client.post(reverse('unlink_compatible_part', args=[part.pk]))

    def _group(self, part):
        part.refresh_from_db()
        return part.interchange_group_id

    def test_linking_two_parts_creates_a_group(self):
        response = self._link(self.a, self.b)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIsNotNone(self._group(self.a))
        self.assertEqual(self._group(self.a), self._group(self.b))
        self.assertEqual([p['part_number'] for p in response.data['compatible']], ["F-B"])

    def test_joining_an_existing_group_links_to_every_member(self):
        self._link(self.b, self.c)
        response = self._link(self.a, self.b)
        self.assertEqual(self._group(self.a), self._group(self.c))
        self.assertEqual(sorted(p['part_number'] for p in response.data['compatible']), ["F-B", "F-C"])

    def test_linking_two_groups_merges_them(self):
        self._link(self.a, self.b)
        self._link(self.c, self.d)
        self._link(self.a, self.c)
        groups = {self._group(p) for p in (self.a, self.b, self.c, self.d)}
        self.assertEqual(len(groups), 1)
        self.assertEqual(InterchangeGroup.objects.count(), 1)

    def test_unlinking_down_to_one_part_dissolves_the_group(self):
        self._link(self.a, self.b)
        self._link(self.a, self.c)
        self._unlink(self.c)
        self.assertIsNone(self._group(self.c))
        self.assertEqual(self._group(self.a), self._group(self.b))
        self._unlink(self.b)
        self.assertIsNone(self._group(self.a))
        self.assertEqual(InterchangeGroup.objects.count(), 0)

    def test_deleting_a_part_dissolves_a_two_part_group(self):
        self._link(self.a, self.b)
        self.client.delete(reverse('delete_part', args=[self.b.pk]))
        self.assertIsNone(self._group(self.a))
        self.assertEqual(InterchangeGroup.objects.count(), 0)

    def test_cannot_link_a_part_to_itself(self):
        self.assertEqual(self._link(self.a, self.a).status_code, status.HTTP_400_BAD_REQUEST)

    def test_editing_a_part_keeps_its_links(self):
        self._link(self.a, self.b)
        group = self._group(self.a)
        response = self.client.put(reverse('update_part', args=[self.a.pk]), {
            "name": "Filter A2", "part_number": "F-A", "buy_price": 100, "sell_price": 250,
            "stock_qty": 1, "interchange_group": None,
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(self._group(self.a), group)
        self.assertEqual(response.data['interchange_group'], group)


class PayrollCalculationTest(TestCase):
    """inventory/payroll.py rules, on February 2026 (20 weekdays, starts Sunday)."""

    def setUp(self):
        from datetime import date
        self.d = lambda day: date(2026, 2, day)
        self.today = date(2026, 3, 1)
        self.weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]
        # Poya on Mon 2nd (paid for daily staff), shop closed Tue 3rd (unpaid).
        self.holidays = {
            self.d(2): Holiday.objects.create(date=self.d(2), name="Navam Poya", holiday_type="POYA", is_paid=True),
            self.d(3): Holiday.objects.create(date=self.d(3), name="Closed", holiday_type="SHOP_CLOSED", is_paid=False),
        }

    def _emp(self, **kw):
        from datetime import date
        defaults = dict(first_name="E", last_name="X", role="Mechanic", working_days=self.weekdays,
                        date_joined=date(2025, 1, 1), salary_type="DAILY", salary_rate=1000)
        defaults.update(kw)
        return Employee.objects.create(**defaults)

    def _mark(self, emp, day, status_, paid=False, informed=None):
        return Attendance.objects.create(employee=emp, date=self.d(day), status=status_, is_paid=paid, informed=informed)

    def _calc(self, emp, holidays=None):
        from .payroll import calculate_payroll
        marks = {a.date: a for a in emp.attendances.all()}
        return calculate_payroll(emp, 2026, 2, marks, self.holidays if holidays is None else holidays, today=self.today)

    def test_daily_paid_month(self):
        emp = self._emp()
        self._mark(emp, 4, "HALF_DAY", paid=False)
        self._mark(emp, 5, "ABSENT", paid=True, informed=True)
        self._mark(emp, 6, "SHORT_LEAVE", paid=False, informed=False)
        self._mark(emp, 7, "PRESENT")  # Saturday, a day off -> extra day
        r = self._calc(emp)
        self.assertEqual(r['scheduled_days'], 18)
        self.assertEqual(r['holidays'], 2)
        self.assertEqual(r['paid_holidays'], 1)
        self.assertEqual(r['days_worked'], Decimal('16.25'))   # 15 unmarked + 0.5 + 0.75
        self.assertEqual(r['paid_leave_days'], Decimal('1'))
        self.assertEqual(r['unpaid_leave_days'], Decimal('0.75'))
        self.assertEqual(r['uninformed_absences'], Decimal('0.25'))
        self.assertEqual(r['extra_days'], Decimal('1'))
        self.assertEqual(r['unmarked_days'], 15)
        # 1000 x (16.25 worked + 1 paid leave + 1 extra + 1 paid Poya)
        self.assertEqual(r['earnings'], Decimal('19250.00'))

    def test_monthly_full_month_is_exactly_the_salary(self):
        emp = self._emp(salary_type="MONTHLY", salary_rate=40000)
        self.assertEqual(self._calc(emp)['earnings'], Decimal('40000.00'))

    def test_monthly_unpaid_leave_and_extra_day(self):
        emp = self._emp(salary_type="MONTHLY", salary_rate=40000)
        self._mark(emp, 4, "ABSENT", paid=False)
        self._mark(emp, 5, "SHORT_LEAVE", paid=False)
        r = self._calc(emp)
        self.assertEqual(r['day_value'], Decimal('2222.22'))     # 40000 / 18
        self.assertEqual(r['earnings'], Decimal('37222.22'))     # minus 1.25 days
        self._mark(emp, 7, "PRESENT")                            # worked a Saturday
        self.assertEqual(self._calc(emp)['earnings'], Decimal('39444.44'))

    def test_monthly_holidays_and_paid_leave_cost_nothing(self):
        emp = self._emp(salary_type="MONTHLY", salary_rate=40000)
        self._mark(emp, 4, "ABSENT", paid=True)
        self.assertEqual(self._calc(emp)['earnings'], Decimal('40000.00'))

    def test_monthly_joined_mid_month_is_prorated(self):
        from datetime import date
        emp = self._emp(salary_type="MONTHLY", salary_rate=40000, date_joined=date(2026, 2, 16))
        r = self._calc(emp, holidays={})
        self.assertEqual(r['scheduled_days'], 10)
        self.assertEqual(r['earnings'], Decimal('20000.00'))     # 10 of 20 days

    def test_epf_only_for_registered(self):
        emp = self._emp(epf_registered=True)
        r = self._calc(emp, holidays={})
        self.assertEqual(r['earnings'], Decimal('20000.00'))
        self.assertEqual(r['epf_employee'], Decimal('1600.00'))
        self.assertEqual(r['epf_employer'], Decimal('2400.00'))
        self.assertEqual(r['etf_employer'], Decimal('600.00'))
        self.assertEqual(self._calc(self._emp(), holidays={})['epf_employee'], Decimal('0.00'))


class AttendanceAPITest(TestCase):
    def setUp(self):
        from datetime import date
        self.client = APIClient()
        self.user = User.objects.create_user(username="attuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.john = Employee.objects.create(first_name="John", last_name="Doe", role="Mechanic", date_joined=date(2025, 1, 1))
        self.jane = Employee.objects.create(first_name="Jane", last_name="Smith", role="Cashier", date_joined=date(2025, 1, 1),
                                            working_days=["Monday"])

    def _mark(self, *rows, day="2026-05-26"):
        return self.client.post(reverse('mark_attendance_sheet'), {"date": day, "attendances": list(rows)}, format='json')

    def _mark_many(self, marks):
        return self.client.post(reverse('mark_attendance_many'), {"marks": marks}, format='json')

    def test_mark_many_across_days_and_employees(self):
        response = self._mark_many([
            {"employee": self.john.id, "date": "2026-05-25", "status": "PRESENT"},
            {"employee": self.john.id, "date": "2026-05-26", "status": "PRESENT"},
            {"employee": self.john.id, "date": "2026-05-27", "status": "ABSENT"},
            {"employee": self.jane.id, "date": "2026-05-25", "status": "ABSENT"},
        ])
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(len(response.data['saved']), 4)
        john = dict(Attendance.objects.filter(employee=self.john).values_list('date', 'status'))
        self.assertEqual([john[date(2026, 5, d)] for d in (25, 26, 27)], ["PRESENT", "PRESENT", "ABSENT"])
        absent = Attendance.objects.get(employee=self.jane)
        self.assertEqual((absent.status, absent.is_paid, absent.informed), ("ABSENT", False, None))

    def test_mark_many_is_all_or_nothing(self):
        response = self._mark_many([
            {"employee": self.john.id, "date": "2026-05-25", "status": "PRESENT"},
            {"employee": self.john.id, "date": "2026-05-26", "status": "NAPPING"},
        ])
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Attendance.objects.exists())
        self.assertEqual(self._mark_many([{"employee": 99999, "date": "2026-05-25", "status": "PRESENT"}]).status_code, 400)
        self.assertEqual(self._mark_many([{"employee": self.john.id, "date": "soon", "status": "PRESENT"}]).status_code, 400)
        self.assertEqual(self._mark_many([]).status_code, 400)

    def test_mark_many_present_clears_booked_leave(self):
        Attendance.objects.create(employee=self.john, date=date(2026, 5, 25), status="ABSENT",
                                  informed=True, is_paid=True, booked_at=timezone.now())
        self._mark_many([{"employee": self.john.id, "date": "2026-05-25", "status": "PRESENT"}])
        att = Attendance.objects.get(employee=self.john)
        self.assertEqual((att.status, att.booked_at, att.is_paid), ("PRESENT", None, False))

    def test_sheet_lists_everyone_with_no_marks_yet(self):
        Holiday.objects.create(date="2026-05-26", name="Test Poya", holiday_type="POYA")
        data = self.client.get(reverse('get_attendance_sheet'), {"date": "2026-05-26"}).data
        self.assertEqual(data['holiday']['name'], "Test Poya")
        rows = {r['employee_name']: r for r in data['rows']}
        self.assertIsNone(rows["John Doe"]['attendance'])
        self.assertTrue(rows["John Doe"]['is_working_day'])     # Tuesday
        self.assertFalse(rows["Jane Smith"]['is_working_day'])  # only Mondays

    def test_marking_leave_details_and_clearing(self):
        response = self._mark(
            {"employee": self.john.id, "status": "ABSENT", "leave_reason": "SICK", "informed": True, "is_paid": True, "notes": "Fever"},
            {"employee": self.jane.id, "status": "PRESENT", "leave_reason": "SICK", "is_paid": True},
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        john = Attendance.objects.get(employee=self.john)
        self.assertEqual((john.status, john.leave_reason, john.informed, john.is_paid, john.notes),
                         ("ABSENT", "SICK", True, True, "Fever"))
        jane = Attendance.objects.get(employee=self.jane)
        self.assertEqual((jane.leave_reason, jane.informed, jane.is_paid), ("", None, False))  # present clears leave

        self._mark({"employee": self.john.id, "clear": True})
        self.assertFalse(Attendance.objects.filter(employee=self.john).exists())

    def test_rejects_unknown_status(self):
        self.assertEqual(self._mark({"employee": self.john.id, "status": "PAID_LEAVE"}).status_code, status.HTTP_400_BAD_REQUEST)

    def test_month_view(self):
        self._mark({"employee": self.john.id, "status": "HALF_DAY", "is_paid": False})
        data = self.client.get(reverse('get_attendance_month'), {"month": 5, "year": 2026}).data
        self.assertEqual(len(data['days']), 31)
        john = next(e for e in data['employees'] if e['id'] == self.john.id)
        self.assertEqual(john['records']['2026-05-26']['status'], "HALF_DAY")


class PayrollAPITest(TestCase):
    def setUp(self):
        from datetime import date
        self.client = APIClient()
        self.user = User.objects.create_user(username="payuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.emp = Employee.objects.create(first_name="John", last_name="Doe", role="Mechanic", salary_type="DAILY",
                                           salary_rate=1000, date_joined=date(2025, 1, 1),
                                           working_days=["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"])
        self.generate = lambda: self.client.post(reverse('generate_payroll_drafts'), {"month": 2, "year": 2026}, format='json')

    def test_generate_keeps_manual_amounts_and_skips_paid(self):
        self.assertEqual(self.generate().status_code, status.HTTP_200_OK)
        payroll = Payroll.objects.get(employee=self.emp, month=2, year=2026)
        self.assertEqual(payroll.earnings, Decimal('20000.00'))

        response = self.client.put(reverse('update_payroll_record', args=[payroll.pk]),
                                   {"allowances": 1000, "advances": 3000, "deductions": 500, "notes": "Bonus"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        payroll.refresh_from_db()
        self.assertEqual(payroll.net_salary, Decimal('17500.00'))   # 20000 + 1000 - 3000 - 500

        # New absence, recalculate: amounts typed in survive.
        Attendance.objects.create(employee=self.emp, date="2026-02-02", status="ABSENT", is_paid=False)
        self.generate()
        payroll.refresh_from_db()
        self.assertEqual(payroll.earnings, Decimal('19000.00'))
        self.assertEqual((payroll.allowances, payroll.advances, payroll.notes), (Decimal('1000.00'), Decimal('3000.00'), "Bonus"))

        self.client.post(reverse('pay_payroll_record', args=[payroll.pk]))
        Attendance.objects.create(employee=self.emp, date="2026-02-03", status="ABSENT", is_paid=False)
        self.generate()
        payroll.refresh_from_db()
        self.assertEqual(payroll.status, 'PAID')
        self.assertEqual(payroll.earnings, Decimal('19000.00'))     # frozen once paid
        self.assertEqual(self.client.put(reverse('update_payroll_record', args=[payroll.pk]),
                                         {"allowances": 5}, format='json').status_code, status.HTTP_400_BAD_REQUEST)


class SupplierInvoiceChequeAPITest(TestCase):
    """Supplier invoices, split cheque payments, balances and the monthly report."""

    def setUp(self):
        from .models import SupplierInvoice
        self.SupplierInvoice = SupplierInvoice
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="payuser", password="password"))
        self.supplier = Supplier.objects.create(name="Lanka Parts")
        self.other = Supplier.objects.create(name="Other Parts")

    def _invoice(self, number, amount, supplier=None, invoice_date="2026-10-01", credit_days=None):
        payload = {
            "supplier": (supplier or self.supplier).pk, "invoice_number": number,
            "invoice_date": invoice_date, "amount": str(amount),
        }
        if credit_days is not None:
            payload["credit_days"] = credit_days
        response = self.client.post(reverse('add_supplier_invoice'), payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        return response.data

    def _cheque(self, number, amount, allocations, cheque_date="2026-11-10", supplier=None, expect=201):
        response = self.client.post(reverse('add_supplier_cheque'), {
            "supplier": (supplier or self.supplier).pk, "cheque_number": number, "bank": "BOC",
            "cheque_date": cheque_date, "amount": str(amount),
            "allocations": [{"invoice": inv["id"], "amount": str(a)} for inv, a in allocations],
        }, format='json')
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def _get_invoice(self, inv):
        rows = self.client.get(reverse('get_supplier_invoices'), {"supplier": self.supplier.pk}).data
        return next(r for r in rows if r["id"] == inv["id"])

    def _pay_cash(self, inv, amount, date="2026-11-12", expect=201):
        response = self.client.post(reverse('pay_supplier_invoice_cash', args=[inv["id"]]),
                                    {"amount": str(amount), "date": date}, format='json')
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def test_cash_payment_pays_invoice_and_stays_out_of_cheque_list(self):
        inv = self._invoice("INV-C", 5000)
        self._cheque("C1", 2000, [(inv, 2000)], cheque_date="2026-12-10")
        data = self._pay_cash(inv, 3000)
        self.assertEqual(data["payment_status"], "PAID")
        cash = next(p for p in data["payments"] if p["method"] == "CASH")
        self.assertEqual(cash["cheque_status"], "CLEARED")
        cheques = self.client.get(reverse('get_supplier_cheques')).data
        self.assertEqual([c["cheque_number"] for c in cheques], ["C1"])

    def test_cash_payment_cannot_overpay_or_be_future_dated(self):
        inv = self._invoice("INV-C", 5000)
        self._pay_cash(inv, 5000.01, expect=400)
        tomorrow = (timezone.localdate() + timedelta(days=1)).isoformat()
        self._pay_cash(inv, 100, date=tomorrow, expect=400)
        self._pay_cash(inv, 5000)
        self._pay_cash(inv, 1, expect=400)   # nothing left

    def test_removing_cash_payment_reopens_invoice(self):
        inv = self._invoice("INV-C", 5000)
        cash = self._pay_cash(inv, 5000)["payments"][0]
        self.assertEqual(self.client.put(reverse('update_supplier_cheque', args=[cash["cheque"]]), {"amount": "1"}, format='json').status_code, 400)
        self.client.delete(reverse('delete_supplier_cheque', args=[cash["cheque"]]))
        self.assertEqual(self._get_invoice(inv)["payment_status"], "UNPAID")

    def test_due_date_with_and_without_credit_period(self):
        a = self._invoice("INV-1", 1000, credit_days=60)
        b = self._invoice("INV-2", 1000)
        self.assertEqual(str(a["due_date"]), "2026-11-30")
        self.assertEqual(str(b["due_date"]), "2026-10-01")

    def test_duplicate_invoice_number_rejected_per_supplier(self):
        self._invoice("INV-1", 1000)
        response = self.client.post(reverse('add_supplier_invoice'), {
            "supplier": self.supplier.pk, "invoice_number": "inv-1", "invoice_date": "2026-10-02", "amount": "5",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self._invoice("INV-1", 1000, supplier=self.other)

    def test_invoice_paid_by_two_cheques(self):
        inv = self._invoice("INV-1", 10000)
        self._cheque("C1", 4000, [(inv, 4000)])
        row = self._get_invoice(inv)
        self.assertEqual(row["payment_status"], "PARTIAL")
        self.assertEqual(Decimal(row["outstanding"]), Decimal("6000"))
        self._cheque("C2", 6000, [(inv, 6000)])
        row = self._get_invoice(inv)
        self.assertEqual(row["payment_status"], "PAID")
        self.assertEqual(len(row["payments"]), 2)

    def test_one_cheque_split_across_invoices(self):
        a = self._invoice("INV-A", 60000)
        b = self._invoice("INV-B", 50000)
        cheque = self._cheque("C1", 100000, [(a, 60000), (b, 40000)])
        self.assertEqual(len(cheque["allocations"]), 2)
        self.assertEqual(self._get_invoice(a)["payment_status"], "PAID")
        self.assertEqual(Decimal(self._get_invoice(b)["outstanding"]), Decimal("10000"))

    def test_rejects_bad_allocations(self):
        inv = self._invoice("INV-1", 1000)
        foreign = self._invoice("INV-X", 1000, supplier=self.other)
        self._cheque("C1", 1500, [(inv, 1500)], expect=400)          # more than outstanding
        self._cheque("C2", 900, [(inv, 800)], expect=400)            # total mismatch
        self._cheque("C3", 1000, [(foreign, 1000)], expect=400)      # other supplier's invoice
        self.assertFalse(self.supplier.cheques.exists())

    def test_cancelled_cheque_restores_outstanding(self):
        inv = self._invoice("INV-1", 1000)
        cheque = self._cheque("C1", 1000, [(inv, 1000)])
        response = self.client.post(reverse('set_supplier_cheque_status', args=[cheque["id"]]), {"status": "CANCELLED"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(self._get_invoice(inv)["payment_status"], "UNPAID")
        # Paid again by another cheque, so the cancelled one can't come back.
        self._cheque("C2", 1000, [(inv, 1000)])
        response = self.client.post(reverse('set_supplier_cheque_status', args=[cheque["id"]]), {"status": "PENDING"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_edit_cheque_reallocates(self):
        a = self._invoice("INV-A", 1000)
        b = self._invoice("INV-B", 1000)
        cheque = self._cheque("C1", 1000, [(a, 1000)])
        response = self.client.put(reverse('update_supplier_cheque', args=[cheque["id"]]), {
            "allocations": [{"invoice": a["id"], "amount": "500"}, {"invoice": b["id"], "amount": "500"}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(self._get_invoice(a)["payment_status"], "PARTIAL")
        self.assertEqual(self._get_invoice(b)["payment_status"], "PARTIAL")

    def test_invoice_with_payments_cannot_be_deleted_or_reduced(self):
        inv = self._invoice("INV-1", 1000)
        self._cheque("C1", 600, [(inv, 600)])
        self.assertEqual(self.client.delete(reverse('delete_supplier_invoice', args=[inv["id"]])).status_code, 400)
        response = self.client.put(reverse('update_supplier_invoice', args=[inv["id"]]), {"amount": "500"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self.client.delete(reverse('delete_supplier', args=[self.supplier.pk])).status_code, 400)

    def test_balances(self):
        overdue = self._invoice("INV-OLD", 3000, invoice_date="2020-01-01", credit_days=30)
        self._invoice("INV-NEW", 2000, invoice_date=timezone.localdate().isoformat(), credit_days=60)
        future = (timezone.localdate() + timedelta(days=10)).isoformat()   # not yet auto-cleared
        self._cheque("C1", 1000, [(overdue, 1000)], cheque_date=future)
        rows = {r["supplier"]: r for r in self.client.get(reverse('get_supplier_balances')).data}
        row = rows[self.supplier.pk]
        self.assertEqual(row["total_invoiced"], Decimal("5000"))
        self.assertEqual(row["total_paid"], Decimal("1000"))
        self.assertEqual(row["outstanding"], Decimal("4000"))
        self.assertEqual(row["overdue_amount"], Decimal("2000"))
        self.assertEqual(row["pending_cheques_amount"], Decimal("1000"))
        self.assertEqual(rows[self.other.pk]["outstanding"], Decimal("0"))

    def _bulk(self, cheques, expect=201):
        response = self.client.post(reverse('add_supplier_cheques_bulk'), {
            "supplier": self.supplier.pk, "bank": "BOC", "issued_date": "2026-11-01",
            "cheques": [
                {"cheque_number": n, "cheque_date": d, "amount": str(a),
                 "allocations": [{"invoice": inv["id"], "amount": str(x)} for inv, x in allocs]}
                for n, d, a, allocs in cheques
            ],
        }, format='json')
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def test_bulk_weekly_series_pays_invoice(self):
        inv = self._invoice("INV-1", 100000)
        dates = ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23"]
        data = self._bulk([(f"00024{5 + i}", d, 25000, [(inv, 25000)]) for i, d in enumerate(dates)])
        self.assertEqual([str(c["cheque_date"]) for c in data], dates)
        self.assertTrue(all(c["bank"] == "BOC" and c["status"] == "PENDING" for c in data))
        row = self._get_invoice(inv)
        self.assertEqual(row["payment_status"], "PAID")
        self.assertEqual(len(row["payments"]), 4)

    def test_bulk_series_across_two_invoices(self):
        a = self._invoice("INV-A", 30000)
        b = self._invoice("INV-B", 20000)
        self._bulk([
            ("1", "2026-11-02", 25000, [(a, 25000)]),
            ("2", "2026-11-09", 25000, [(a, 5000), (b, 20000)]),
        ])
        self.assertEqual(self._get_invoice(a)["payment_status"], "PAID")
        self.assertEqual(self._get_invoice(b)["payment_status"], "PAID")

    def test_bulk_overpay_rolls_back_everything(self):
        inv = self._invoice("INV-1", 50000)
        data = self._bulk([
            ("1", "2026-11-02", 30000, [(inv, 30000)]),
            ("2", "2026-11-09", 30000, [(inv, 30000)]),
        ], expect=400)
        self.assertIn("Cheque 2 (#2)", data["error"])
        self.assertFalse(self.supplier.cheques.exists())

    def test_bulk_rejects_duplicate_numbers(self):
        inv = self._invoice("INV-1", 50000)
        self._bulk([
            ("7", "2026-11-02", 10000, [(inv, 10000)]),
            ("7", "2026-11-09", 10000, [(inv, 10000)]),
        ], expect=400)
        self._bulk([], expect=400)
        self.assertFalse(self.supplier.cheques.exists())

    def test_cheque_number_cannot_be_reused(self):
        inv = self._invoice("INV-1", 100000)
        first = self._cheque("352051", 25000, [(inv, 25000)])
        data = self._cheque("352051", 25000, [(inv, 25000)], expect=400)
        self.assertIn("already used", str(data))
        # Also across suppliers, in a batch, and when editing another cheque onto it.
        other_inv = self._invoice("INV-X", 1000, supplier=self.other)
        self._cheque(" 352051 ", 1000, [(other_inv, 1000)], supplier=self.other, expect=400)
        data = self._bulk([("352052", "2026-11-02", 1000, [(inv, 1000)]), ("352051", "2026-11-09", 1000, [(inv, 1000)])], expect=400)
        self.assertIn("Cheque 2 (#352051)", data["error"])
        self.assertEqual(self.supplier.cheques.count(), 1)
        second = self._cheque("352053", 1000, [(inv, 1000)])
        response = self.client.put(reverse('update_supplier_cheque', args=[second["id"]]), {"cheque_number": "352051"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        # Saving a cheque under its own number is fine.
        response = self.client.put(reverse('update_supplier_cheque', args=[first["id"]]), {"bank": "HNB"}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)

    def _month_with_sale(self):
        # Revenue 10,000, parts cost 6,000, profit 4,000; no employees.
        part = Part.objects.create(name="Filter", part_number="F-CHQ", buy_price=600, sell_price=1000, stock_qty=50)
        from datetime import datetime
        sale = Sale.objects.create(
            customer_name="C", total_amount=10000, amount_paid=10000,
            created_at=timezone.make_aware(datetime(2026, 11, 3, 10)),
        )
        SaleItem.objects.create(sale=sale, part=part, quantity=10, unit_price=1000, discount=0)

    def _monthly(self):
        response = self.client.get(reverse('monthly_report'), {"month": 11, "year": 2026})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_monthly_report_counts_cash_payments(self):
        self._month_with_sale()
        inv = self._invoice("INV-1", 50000)
        self._cheque("C1", 2500, [(inv, 2500)], cheque_date="2026-11-20")
        self._pay_cash(inv, 1000, date="2026-11-05")
        data = self._monthly()
        self.assertEqual(data["cheque_cost"], Decimal("3500"))
        self.assertEqual(sorted(r["method"] for r in data["cheque_breakdown"]), ["CASH", "CHEQUE"])

    def test_monthly_report_cheques_within_parts_cost(self):
        self._month_with_sale()
        inv = self._invoice("INV-1", 50000)
        self._cheque("C1", 2500, [(inv, 2500)], cheque_date="2026-11-20")
        self._cheque("C2", 3000, [(inv, 3000)], cheque_date="2026-12-05")   # next month
        cancelled = self._cheque("C3", 4000, [(inv, 4000)], cheque_date="2026-11-21")
        self.client.post(reverse('set_supplier_cheque_status', args=[cancelled["id"]]), {"status": "CANCELLED"}, format='json')
        data = self._monthly()
        self.assertEqual(data["cheque_cost"], Decimal("2500"))
        self.assertEqual(data["cheque_count"], 1)

        self.assertEqual(data["cheques_from_parts_cost"], Decimal("2500"))
        self.assertEqual(data["cheques_from_profit"], Decimal("0"))
        self.assertEqual(data["parts_cost_remaining"], Decimal("3500"))
        self.assertEqual(data["profit_after_cheques"], data["profit_after_salaries"])

    def test_monthly_report_cheques_beyond_parts_cost_come_from_profit(self):
        self._month_with_sale()
        inv = self._invoice("INV-1", 50000)
        self._cheque("C1", 7000, [(inv, 7000)], cheque_date="2026-11-20")
        data = self._monthly()
        self.assertEqual(data["cheques_from_parts_cost"], Decimal("6000"))
        self.assertEqual(data["cheques_from_profit"], Decimal("1000"))
        self.assertEqual(data["parts_cost_remaining"], Decimal("0"))
        self.assertEqual(data["profit_after_cheques"], data["profit_after_salaries"] - Decimal("1000"))

    def _list_status(self, cheque):
        rows = self.client.get(reverse('get_supplier_cheques')).data
        return next(r for r in rows if r["id"] == cheque["id"])

    def test_past_cheques_auto_clear(self):
        today = timezone.localdate()
        # A week back has reached its clearing day whatever weekday today is.
        past = self._cheque("C1", 100, [], cheque_date=(today - timedelta(days=7)).isoformat())
        due_today = self._cheque("C2", 100, [], cheque_date=today.isoformat())
        future = self._cheque("C3", 100, [], cheque_date=(today + timedelta(days=3)).isoformat())
        self.assertEqual(self._list_status(past)["status"], "CLEARED")
        self.assertEqual(self._list_status(due_today)["status"], "PENDING")
        self.assertEqual(self._list_status(future)["status"], "PENDING")

    def test_clearing_day_is_the_next_banking_day(self):
        from inventory.models import cheque_clearing_date
        d = lambda day: date(2026, 12, day)   # Mon 21 ... Sun 27 Dec 2026
        self.assertEqual(cheque_clearing_date(d(21)), d(22))   # Mon -> Tue
        self.assertEqual(cheque_clearing_date(d(24)), d(25))   # Thu -> Fri
        for weekend_ish in (25, 26, 27):                         # Fri / Sat / Sun -> Mon
            self.assertEqual(cheque_clearing_date(d(weekend_ish)), d(28))
        # A bank holiday on Monday pushes it to Tuesday.
        self.assertEqual(cheque_clearing_date(d(25), {d(28)}), d(29))

    def test_auto_clear_waits_for_the_clearing_day(self):
        from inventory.models import SupplierCheque
        friday = self._cheque("C1", 100, [], cheque_date="2026-12-25")
        thursday = self._cheque("C2", 100, [], cheque_date="2026-12-24")
        SupplierCheque.objects.filter(pk__in=[friday["id"], thursday["id"]]).update(status="PENDING")
        status_of = lambda c: SupplierCheque.objects.get(pk=c["id"]).status
        # Thursday's cheque clears on Friday; it's marked cleared once Friday is over.
        SupplierCheque.auto_clear(date(2026, 12, 25))           # Friday: its clearing day
        self.assertEqual((status_of(thursday), status_of(friday)), ("PENDING", "PENDING"))
        SupplierCheque.auto_clear(date(2026, 12, 26))           # Saturday
        self.assertEqual((status_of(thursday), status_of(friday)), ("CLEARED", "PENDING"))
        SupplierCheque.auto_clear(date(2026, 12, 28))           # Monday: Friday's clearing day, still pending
        self.assertEqual(status_of(friday), "PENDING")
        SupplierCheque.auto_clear(date(2026, 12, 29))           # Tuesday: Monday is over
        self.assertEqual(status_of(friday), "CLEARED")

    def test_poya_and_public_holidays_delay_clearing_but_shop_closed_does_not(self):
        Holiday.objects.create(date=date(2026, 12, 28), holiday_type='POYA')
        Holiday.objects.create(date=date(2026, 12, 29), holiday_type='SHOP_CLOSED')
        cheque = self._cheque("C1", 100, [], cheque_date="2026-12-25")
        row = next(r for r in self.client.get(reverse('get_supplier_cheques')).data if r["id"] == cheque["id"])
        self.assertEqual(str(row["clearing_date"]), "2026-12-29")

    def test_marked_not_cleared_stays_pending(self):
        today = timezone.localdate()
        cheque = self._cheque("C1", 100, [], cheque_date=(today - timedelta(days=7)).isoformat())
        self.assertEqual(self._list_status(cheque)["status"], "CLEARED")
        response = self.client.post(reverse('set_supplier_cheque_status', args=[cheque["id"]]), {"status": "PENDING"}, format='json')
        self.assertTrue(response.data["hold_pending"])
        row = self._list_status(cheque)
        self.assertEqual((row["status"], row["hold_pending"]), ("PENDING", True))
        # Moving it to a new date drops the hold; it clears again once that date passes.
        new_date = (today - timedelta(days=8)).isoformat()
        self.client.put(reverse('update_supplier_cheque', args=[cheque["id"]]), {"cheque_date": new_date}, format='json')
        self.assertEqual(self._list_status(cheque)["status"], "CLEARED")

    def test_not_cleared_with_a_retry_date_clears_on_that_day(self):
        from inventory.models import SupplierCheque
        today = timezone.localdate()
        cheque = self._cheque("C1", 100, [], cheque_date=(today - timedelta(days=7)).isoformat())
        url = reverse('set_supplier_cheque_status', args=[cheque["id"]])
        past = self.client.post(url, {"status": "PENDING", "retry_clear_date": (today - timedelta(days=1)).isoformat()}, format='json')
        self.assertEqual(past.status_code, 400)
        retry = today + timedelta(days=2)
        row = self.client.post(url, {"status": "PENDING", "retry_clear_date": retry.isoformat()}, format='json').data
        self.assertEqual((row["status"], row["hold_pending"], str(row["retry_clear_date"])), ("PENDING", True, retry.isoformat()))
        SupplierCheque.auto_clear(today + timedelta(days=1))
        self.assertEqual(SupplierCheque.objects.get(pk=cheque["id"]).status, "PENDING")
        SupplierCheque.auto_clear(retry)                        # the retry day itself: still pending
        self.assertEqual(SupplierCheque.objects.get(pk=cheque["id"]).status, "PENDING")
        SupplierCheque.auto_clear(retry + timedelta(days=1))
        obj = SupplierCheque.objects.get(pk=cheque["id"])
        self.assertEqual((obj.status, obj.hold_pending, obj.retry_clear_date), ("CLEARED", False, None))

    def test_not_cleared_without_a_date_waits_for_a_manual_clear(self):
        from inventory.models import SupplierCheque
        today = timezone.localdate()
        cheque = self._cheque("C1", 100, [], cheque_date=(today - timedelta(days=7)).isoformat())
        self.client.post(reverse('set_supplier_cheque_status', args=[cheque["id"]]), {"status": "PENDING"}, format='json')
        SupplierCheque.auto_clear(today + timedelta(days=60))
        obj = SupplierCheque.objects.get(pk=cheque["id"])
        self.assertEqual((obj.status, obj.retry_clear_date), ("PENDING", None))

    def test_supplier_cheque_without_invoice(self):
        cheque = self._cheque("C1", 5000, [])
        self.assertEqual(cheque["allocations"], [])
        self.assertEqual(cheque["supplier_name"], "Lanka Parts")

    def test_cheque_to_payee_without_supplier(self):
        response = self.client.post(reverse('add_supplier_cheque'), {
            "supplier": None, "payee": "  Sunil (rent) ", "cheque_number": "P1",
            "cheque_date": "2026-11-15", "amount": "20000",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertIsNone(response.data["supplier"])
        self.assertEqual(response.data["supplier_name"], "Sunil (rent)")
        # Shows in the cheque list and in the monthly report like any other cheque.
        listed = self.client.get(reverse('get_supplier_cheques'), {"month": 11, "year": 2026}).data
        self.assertEqual([c["cheque_number"] for c in listed], ["P1"])
        data = self._monthly()
        self.assertEqual(data["cheque_cost"], Decimal("20000"))
        self.assertEqual(data["cheque_breakdown"][0]["supplier_name"], "Sunil (rent)")
        # Balances skip it rather than crash.
        self.assertEqual(self.client.get(reverse('get_supplier_balances')).status_code, status.HTTP_200_OK)

    def test_cheque_needs_supplier_or_payee(self):
        response = self.client.post(reverse('add_supplier_cheque'), {
            "supplier": "", "payee": " ", "cheque_number": "P1", "cheque_date": "2026-11-15", "amount": "100",
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("supplier", response.data)

    def test_payee_cheque_cannot_pay_invoices(self):
        inv = self._invoice("INV-1", 1000)
        response = self.client.post(reverse('add_supplier_cheque'), {
            "payee": "Someone", "cheque_number": "P1", "cheque_date": "2026-11-15", "amount": "1000",
            "allocations": [{"invoice": inv["id"], "amount": "1000"}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_switch_cheque_from_supplier_to_payee(self):
        inv = self._invoice("INV-1", 1000)
        cheque = self._cheque("C1", 1000, [(inv, 1000)])
        response = self.client.put(reverse('update_supplier_cheque', args=[cheque["id"]]), {
            "supplier": None, "payee": "Kamal", "allocations": [],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["supplier_name"], "Kamal")
        self.assertEqual(self._get_invoice(inv)["payment_status"], "UNPAID")

    def test_bulk_cheques_to_payee(self):
        response = self.client.post(reverse('add_supplier_cheques_bulk'), {
            "payee": "Landlord", "cheques": [
                {"cheque_number": "R1", "cheque_date": "2026-11-01", "amount": "15000"},
                {"cheque_number": "R2", "cheque_date": "2026-12-01", "amount": "15000"},
            ],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual([c["supplier_name"] for c in response.data], ["Landlord", "Landlord"])


class ChequeBankAPITest(TestCase):
    """Bank accounts, the cheque books received for them, and how much of each book is used."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="bankuser", password="password"))
        self.supplier = Supplier.objects.create(name="Lanka Parts")

    def _bank(self, expect=201, **fields):
        response = self.client.post(reverse('add_cheque_bank'), fields, format='json')
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def _book(self, bank, first, last, received="2026-11-01", expect=201):
        response = self.client.post(reverse('add_cheque_book'), {
            "bank": bank["id"], "first_leaf": first, "last_leaf": last, "received_date": received,
        }, format='json')
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def _cheque(self, bank, number, issued="2026-11-05"):
        response = self.client.post(reverse('add_supplier_cheque'), {
            "supplier": self.supplier.pk, "cheque_bank": bank["id"], "cheque_number": number,
            "cheque_date": issued, "issued_date": issued, "amount": "1000",
        }, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        return response.data

    def _books(self):
        return {b["id"]: b for b in self.client.get(reverse('get_cheque_books')).data}


    def test_show_on_invoice_toggle(self):
        from .models import ChequeBank
        bank = ChequeBank.objects.create(name="HNB", account_number="555")
        response = self.client.put(reverse('update_cheque_bank', args=[bank.id]), {"show_on_invoice": True}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertTrue(response.data["show_on_invoice"])
        bank.refresh_from_db()
        self.assertTrue(bank.show_on_invoice)
    def test_bank_account_fields_and_label(self):
        full = self._bank(
            name=" Commercial  Bank ", bank_code="7056", branch="Ja-Ela", branch_code="123",
            account_name="Perera Auto Spares", account_number="1234567", notes="Main account",
        )
        self.assertEqual(full["name"], "Commercial Bank")
        self.assertEqual(full["label"], "Commercial Bank – Ja-Ela (A/C 1234567)")
        only_name = self._bank(name="BOC")
        self.assertEqual(only_name["label"], "BOC")
        self._bank(name="Commercial Bank", branch="Negombo")      # another branch is fine
        self._bank(expect=400, name="commercial bank", branch="ja-ela", account_number="1234567")
        self._bank(expect=400, name="  ")

    def test_book_validation(self):
        bank = self._bank(name="BOC")
        self._book(bank, "00A1", "0050", expect=400)
        self._book(bank, "000150", "000101", expect=400)
        self._book(bank, "000101", "000150")
        self._book(bank, "000140", "000190", expect=400)            # overlaps
        other = self._bank(name="HNB")
        self._book(other, "000140", "000190")                       # other account: fine

    def test_usage_replaced_and_finished(self):
        bank = self._bank(name="BOC", branch="Gampaha")
        old = self._book(bank, "000101", "000150", received="2026-10-01")
        self.assertEqual((old["used"], old["remaining"], old["status"]), (0, 50, "IN_USE"))

        self._cheque(bank, "000101")
        cancelled = self._cheque(bank, "000102")
        self.client.post(reverse('set_supplier_cheque_status', args=[cancelled["id"]]), {"status": "CANCELLED"}, format='json')
        self._cheque(bank, "000104", issued="2026-11-07")
        row = self._books()[old["id"]]
        self.assertEqual((row["used"], row["remaining"], row["next_leaf"]), (3, 47, "000103"))
        self.assertEqual(str(row["last_used_date"]), "2026-11-07")

        new = self._book(bank, "000151", "000152", received="2026-11-10")
        books = self._books()
        self.assertEqual(books[old["id"]]["status"], "REPLACED")
        self.assertEqual(books[old["id"]]["untracked"], 47)
        self.assertEqual(str(books[old["id"]]["finished_date"]), "2026-11-10")
        self.assertEqual(books[new["id"]]["status"], "IN_USE")

        self._cheque(bank, "000151", issued="2026-11-11")
        self._cheque(bank, "000152", issued="2026-11-12")
        row = self._books()[new["id"]]
        self.assertEqual((row["status"], row["remaining"], row["next_leaf"]), ("FINISHED", 0, None))
        self.assertEqual(str(row["finished_date"]), "2026-11-12")

        banks = self.client.get(reverse('get_cheque_banks')).data
        self.assertEqual(banks[0]["book_count"], 2)

    def test_cheque_keeps_account_label(self):
        bank = self._bank(name="BOC", account_number="998877")
        cheque = self._cheque(bank, "5001")
        self.assertEqual(cheque["bank"], "BOC (A/C 998877)")
        self.assertEqual(cheque["cheque_bank"], bank["id"])

    def test_delete_guards(self):
        bank = self._bank(name="BOC")
        book = self._book(bank, "1", "10")
        self.assertEqual(self.client.delete(reverse('delete_cheque_bank', args=[bank["id"]])).status_code, 400)
        self._cheque(bank, "1")
        self.assertEqual(self.client.delete(reverse('delete_cheque_book', args=[book["id"]])).status_code, 400)
        empty = self._book(bank, "11", "20")
        self.assertEqual(self.client.delete(reverse('delete_cheque_book', args=[empty["id"]])).status_code, 204)


class LabourCostTest(TestCase):
    """A repair/labour line can carry what the shop paid for it; that comes off profit."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="labourcost", password="password"))
        self.part = Part.objects.create(name="Filter", part_number="F-LC", buy_price=600, sell_price=1000, stock_qty=10)

    def _sell(self, labour, expect=201):
        response = self.client.post(reverse('create_sale'), {
            "customer_name": "C", "vehicle_number": "CAB-9",
            "items": [
                {"item_type": "PART", "part_id": str(self.part.id), "quantity": 1, "unit_price": 1000, "discount": 0},
                {"item_type": "LABOR", "description": "Alternator rewind", "quantity": 1, "unit_price": 5000, "discount": 0, **labour},
            ],
        }, format='json')
        self.assertEqual(response.status_code, expect, response.data)
        return response.data

    def _today(self):
        return self.client.get(reverse('daily_report'), {"date": timezone.localdate().isoformat()}).data

    def test_cost_comes_off_profit_not_parts_cost(self):
        self._sell({"unit_cost": "3000"})
        data = self._today()
        self.assertEqual(Decimal(str(data["today_profit"])), Decimal("400") + Decimal("2000"))
        self.assertEqual(Decimal(str(data["labor_cost"])), Decimal("3000"))
        self.assertEqual(Decimal(str(data["total_investment"])), Decimal("600"))
        labour = SaleItem.objects.get(item_type='LABOR')
        self.assertEqual(labour.unit_cost, Decimal("3000"))

    def test_no_cost_is_all_profit(self):
        self._sell({})
        data = self._today()
        self.assertEqual(Decimal(str(data["today_profit"])), Decimal("5400"))
        self.assertEqual(Decimal(str(data["labor_cost"])), Decimal("0"))

    def test_rejects_bad_cost(self):
        self._sell({"unit_cost": "-5"}, expect=400)
        self._sell({"unit_cost": "abc"}, expect=400)
        self.assertFalse(Sale.objects.exists())

    def test_monthly_matches_daily(self):
        self._sell({"unit_cost": "3000"})
        today = timezone.localdate()
        month = self.client.get(reverse('monthly_report'), {"month": today.month, "year": today.year}).data
        day = self._today()
        for key in ("today_profit", "labor_cost", "total_investment"):
            self.assertEqual(Decimal(str(month[key])), Decimal(str(day[key])), key)

    def test_price_pending_repair_blocks_sale(self):
        data = self._sell({"price_pending": True}, expect=400)
        self.assertIn("still needs a price", data["error"])
        self.assertFalse(Sale.objects.exists())
        self._sell({"price_pending": False})

    def test_reverse_keeps_cost(self):
        sale = self._sell({"unit_cost": "3000"})
        cart = self.client.post(reverse('reverse_sale', args=[sale["id"]])).data
        labour = next(i for i in cart["items"] if i.get("item_type") == "LABOR")
        self.assertEqual(labour["cost"], 3000.0)


class PartSupplierComparisonAPITest(TestCase):
    """Suppliers page "By part": who supplies parts matching a name, and how they compare."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="cmpuser", password="password"))
        self.lanka = Supplier.objects.create(name="Lanka Parts")
        self.motor = Supplier.objects.create(name="Motor Tech")
        self.idle = Supplier.objects.create(name="Idle Supplier")
        self.bosch = Part.objects.create(name="Air Filter", part_number="AF-B", brand="Bosch",
                                         buy_price=500, sell_price=800, supplier=self.idle)
        self.denso = Part.objects.create(name="Air Filter", part_number="AF-D", brand="Denso",
                                         buy_price=450, sell_price=750)
        self.other = Part.objects.create(name="Oil Filter", part_number="OF-1", buy_price=300, sell_price=500)
        now = timezone.now()

        def restock(part, supplier, qty, price, days_ago, returned=0, status_=RestockRecord.STATUS_ACTIVE):
            RestockRecord.objects.create(
                part=part, supplier=supplier, quantity=qty, buy_price=price,
                restocked_at=now - timedelta(days=days_ago), returned_quantity=returned, status=status_,
            )

        restock(self.bosch, self.lanka, 20, 520, 30)
        restock(self.bosch, self.lanka, 10, 540, 5, returned=2, status_=RestockRecord.STATUS_PARTIALLY_RETURNED)
        # Cheapest ever, but fully returned: counts as a return, not a price.
        restock(self.denso, self.motor, 5, 300, 20, returned=5, status_=RestockRecord.STATUS_FULLY_RETURNED)
        restock(self.denso, self.motor, 8, 460, 10)
        restock(self.denso, self.motor, 6, 480, 2)
        restock(self.other, self.motor, 50, 100, 1)  # not an air filter

    def _get(self, q):
        response = self.client.get(reverse('part_supplier_comparison'), {"q": q})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def test_compares_suppliers_across_matching_parts(self):
        data = self._get("air filter")
        self.assertEqual({p["part_number"] for p in data["parts"]}, {"AF-B", "AF-D"})
        rows = {r["name"]: r for r in data["suppliers"]}
        self.assertEqual([r["name"] for r in data["suppliers"]], ["Lanka Parts", "Motor Tech", "Idle Supplier"])

        lanka = rows["Lanka Parts"]
        self.assertEqual(lanka["units_supplied"], 28)
        self.assertEqual(lanka["units_returned"], 2)
        self.assertEqual(lanka["deliveries"], 2)
        self.assertEqual(lanka["total_spent"], "14720.00")  # 20*520 + 8*540
        self.assertEqual(lanka["lowest_price"]["price"], "520.00")
        self.assertEqual(lanka["latest_price"]["price"], "540.00")
        self.assertEqual(lanka["latest_price"]["brand"], "Bosch")

        motor = rows["Motor Tech"]
        self.assertEqual(motor["units_supplied"], 14)  # 0 + 8 + 6; oil filter excluded
        self.assertEqual(motor["units_returned"], 5)
        self.assertEqual(motor["lowest_price"]["price"], "460.00")  # 300 batch was fully returned
        self.assertEqual(motor["latest_price"]["price"], "480.00")
        self.assertEqual(len(motor["parts"]), 1)

        idle = rows["Idle Supplier"]
        self.assertEqual(idle["units_supplied"], 0)
        self.assertEqual(idle["current_for"], [str(self.bosch.pk)])
        self.assertIsNone(idle["lowest_price"])

        self.assertEqual(data["highlights"], {
            "most_supplied": self.lanka.pk,
            "cheapest_ever": self.motor.pk,
            "cheapest_latest": self.motor.pk,
        })

    def test_matches_part_number_and_ignores_short_queries(self):
        self.assertEqual([p["part_number"] for p in self._get("AF-D")["parts"]], ["AF-D"])
        self.assertEqual(self._get("a")["suppliers"], [])
        self.assertEqual(self._get("no such part")["parts"], [])


class NewPartInvoiceNumberTest(TestCase):
    """A new part's initial stock can carry an invoice number, added right after creating it."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="invuser", password="password"))

    def _create(self, **extra):
        response = self.client.post(reverse('add_part'), {
            'name': 'Spark Plug', 'part_number': 'SP-1', 'buy_price': 400,
            'sell_price': 700, 'stock_qty': 6, **extra,
        }, format='json')
        self.assertIn(response.status_code, (status.HTTP_200_OK, status.HTTP_201_CREATED), response.data)
        return response.data

    def test_create_returns_initial_record_and_invoice_can_be_added_after(self):
        data = self._create()
        record = RestockRecord.objects.get(pk=data['restock_record_id'])
        self.assertEqual(record.invoice_number, '')

        response = self.client.put(
            reverse('edit_restock_record', args=[data['id'], record.pk]),
            {'invoice_number': ' INV-77 '}, format='json',
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        record.refresh_from_db()
        part = Part.objects.get(pk=data['id'])
        self.assertEqual(record.invoice_number, 'INV-77')
        self.assertEqual((record.quantity, part.stock_qty, part.buy_price), (6, 6, Decimal('400.00')))

    def test_invoice_number_sent_with_the_part_is_stored(self):
        data = self._create(invoice_number='INV-9')
        self.assertEqual(RestockRecord.objects.get(pk=data['restock_record_id']).invoice_number, 'INV-9')

    def test_no_stock_means_no_record(self):
        self.assertIsNone(self._create(stock_qty=0)['restock_record_id'])


class ServerTimeAPITest(TestCase):
    """The clock the frontend syncs to, so a wrong device clock can't date records."""

    def test_returns_now_and_colombo_today_without_login(self):
        response = APIClient().get(reverse('server_time'))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        from django.utils.dateparse import parse_datetime
        server_now = parse_datetime(response.data['now'])
        self.assertLess(abs((timezone.now() - server_now).total_seconds()), 5)
        self.assertEqual(response.data['timezone'], 'Asia/Colombo')
        self.assertEqual(response.data['today'], timezone.localdate().isoformat())


class RestockMinSellPriceTest(TestCase):
    """Quick Restock can set or clear the part's minimum selling price (max discount)."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="rsmin", password="password"))
        self.part = Part.objects.create(name="Wiper", part_number="WP-1", buy_price=900,
                                        sell_price=1950, min_sell_price=1700, stock_qty=2)
        self.url = reverse('restock_part', args=[self.part.id])

    def _restock(self, **extra):
        return self.client.post(self.url, {
            "entries": [{"quantity": 3, "buy_price": 1000}], **extra,
        }, format='json')

    def test_sets_min_price_with_new_sell_price(self):
        response = self._restock(sell_price=2200, min_sell_price=1980)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.part.refresh_from_db()
        self.assertEqual((self.part.sell_price, self.part.min_sell_price, self.part.stock_qty),
                         (Decimal('2200.00'), Decimal('1980.00'), 5))

    def test_blank_clears_and_absent_keeps(self):
        self.assertEqual(self._restock().status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertEqual(self.part.min_sell_price, Decimal('1700.00'))
        self.assertEqual(self._restock(min_sell_price='').status_code, status.HTTP_200_OK)
        self.part.refresh_from_db()
        self.assertIsNone(self.part.min_sell_price)

    def test_min_above_sell_price_is_refused_and_nothing_changes(self):
        response = self._restock(sell_price=1500, min_sell_price=1600)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.part.refresh_from_db()
        self.assertEqual((self.part.stock_qty, self.part.sell_price), (2, Decimal('1950.00')))


class BookLeaveAPITest(TestCase):
    """Leave requested in advance is booked over a range, so those days need no marking."""

    def setUp(self):
        from datetime import date
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="leaveuser", password="password"))
        self.emp = Employee.objects.create(first_name="Sunil", last_name="Perera", role="Mechanic",
                                           date_joined=date(2025, 1, 1))  # Mon–Sat
        Holiday.objects.create(date="2026-12-16", name="Poya", holiday_type="POYA")
        # Already marked before booking: must be left alone.
        Attendance.objects.create(employee=self.emp, date="2026-12-17", status="PRESENT")

    def _book(self, **extra):
        return self.client.post(reverse('book_leave'), {
            "employee": self.emp.id, "start_date": "2026-12-14", "end_date": "2026-12-20",
            "status": "ABSENT", "leave_reason": "ANNUAL", "is_paid": True, "notes": "Trip", **extra,
        }, format='json')

    def test_books_working_days_and_skips_the_rest(self):
        response = self._book()
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        booked = sorted(a['date'] for a in response.data['saved'])
        # Mon 14, Tue 15, Fri 18, Sat 19 — Wed 16 holiday, Thu 17 marked, Sun 20 off.
        self.assertEqual(booked, ["2026-12-14", "2026-12-15", "2026-12-18", "2026-12-19"])
        self.assertEqual(
            {s['date']: s['reason'] for s in response.data['skipped']},
            {"2026-12-16": "holiday", "2026-12-17": "already marked", "2026-12-20": "day off"},
        )
        mark = Attendance.objects.get(employee=self.emp, date="2026-12-14")
        self.assertEqual((mark.status, mark.leave_reason, mark.informed, mark.is_paid, mark.notes),
                         ("ABSENT", "ANNUAL", True, True, "Trip"))
        self.assertEqual(Attendance.objects.get(employee=self.emp, date="2026-12-17").status, "PRESENT")

        # Booked days show as already marked on that day's sheet.
        sheet = self.client.get(reverse('get_attendance_sheet'), {"date": "2026-12-15"}).data
        self.assertEqual(sheet['rows'][0]['attendance']['status'], "ABSENT")

    def test_half_day_single_date(self):
        response = self._book(end_date="", start_date="2026-12-21", status="HALF_DAY")
        self.assertEqual([a['status'] for a in response.data['saved']], ["HALF_DAY"])

    def test_rejects_present_bad_range_and_unknown_employee(self):
        self.assertEqual(self._book(status="PRESENT").status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self._book(end_date="2026-12-01").status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self._book(employee=99999).status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(Attendance.objects.filter(status="ABSENT").exists())


class LeaveBookedEarlierTest(TestCase):
    """Leave marked before the day is flagged as booked earlier (booked_at)."""

    def setUp(self):
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="bookedat", password="password"))
        self.emp = Employee.objects.create(first_name="Kamal", last_name="Silva", role="Mechanic",
                                           working_days=WEEK, date_joined="2025-01-01")
        self.today = timezone.localdate()

    def _mark(self, day, **mark):
        response = self.client.post(reverse('mark_attendance_sheet'), {
            "date": day.isoformat(), "attendances": [{"employee": self.emp.id, **mark}],
        }, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return response.data['saved'][0]

    def test_future_leave_from_calendar_is_booked_and_stays_booked(self):
        day = self.today + timedelta(days=3)
        first = self._mark(day, status="ABSENT", informed=True)
        self.assertIsNotNone(first['booked_at'])
        # Editing it later (e.g. adding a reason) keeps the original booking time.
        again = self._mark(day, status="HALF_DAY", leave_reason="ANNUAL", informed=True)
        self.assertEqual(again['booked_at'], first['booked_at'])
        # Marked present after all: no longer booked leave.
        self.assertIsNone(self._mark(day, status="PRESENT")['booked_at'])

    def test_leave_marked_on_the_day_is_not_booked_earlier(self):
        self.assertIsNone(self._mark(self.today, status="ABSENT")['booked_at'])

    def test_book_leave_range_stamps_only_days_to_come(self):
        response = self.client.post(reverse('book_leave'), {
            "employee": self.emp.id, "status": "ABSENT",
            "start_date": (self.today - timedelta(days=1)).isoformat(),
            "end_date": (self.today + timedelta(days=1)).isoformat(),
        }, format='json')
        booked = {a['date']: a['booked_at'] for a in response.data['saved']}
        self.assertIsNone(booked[(self.today - timedelta(days=1)).isoformat()])
        self.assertIsNone(booked[self.today.isoformat()])
        self.assertIsNotNone(booked[(self.today + timedelta(days=1)).isoformat()])


WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


class OutsidePartSaleTest(TestCase):
    """A part bought in for one job: sold like a part, never touches stock."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="outsideuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(
            name="Oil Filter", part_number="OF-1", buy_price=500, sell_price=800, stock_qty=5,
        )

    def _sell(self, extra=None):
        items = [
            {"item_type": "PART", "part_id": str(self.part.id), "quantity": 1, "unit_price": 800, "discount": 0},
            {"item_type": "OUTSIDE", "description": "Alternator", "quantity": 2,
             "unit_price": 15000, "unit_cost": 10000, "discount": 500, "warranty": 3},
            {"item_type": "LABOR", "description": "Fit alternator", "quantity": 1, "unit_price": 2000, "unit_cost": 0},
        ] + (extra or [])
        return self.client.post(reverse('create_sale'), {"customer_name": "Walk-in", "items": items}, format='json')

    def test_sale_saves_outside_line_without_stock(self):
        res = self._sell()
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        line = SaleItem.objects.get(item_type='OUTSIDE')
        self.assertIsNone(line.part_id)
        self.assertEqual(line.description, "Alternator")
        self.assertEqual(line.unit_cost, Decimal('10000'))
        self.assertEqual(line.total_price, Decimal('29000'))
        self.assertEqual(line.warranty_period_months, 3)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 4)
        self.assertEqual(Sale.objects.get().total_amount, Decimal('31800'))

    def test_validation(self):
        bad_name = self._sell([{"item_type": "OUTSIDE", "description": " ", "quantity": 1, "unit_price": 10, "unit_cost": 5}])
        self.assertEqual(bad_name.status_code, status.HTTP_400_BAD_REQUEST)
        bad_cost = self._sell([{"item_type": "OUTSIDE", "description": "Belt", "quantity": 1, "unit_price": 10, "unit_cost": -1}])
        self.assertEqual(bad_cost.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Sale.objects.count(), 0)

    def test_reports_count_it_as_parts(self):
        self._sell()
        today = timezone.localdate()
        daily = self.client.get(reverse('daily_report'), {'date': today.isoformat()}).data
        self.assertEqual(Decimal(str(daily['parts_revenue'])), Decimal('29800'))
        self.assertEqual(Decimal(str(daily['labor_revenue'])), Decimal('2000'))
        self.assertEqual(Decimal(str(daily['labor_cost'])), Decimal('0'))
        self.assertEqual(Decimal(str(daily['total_investment'])), Decimal('20500'))
        self.assertEqual(daily['units_sold'], 3)
        self.assertEqual(Decimal(str(daily['today_profit'])), Decimal('11300'))
        outside = [i for s in daily['sales'] for i in s['items'] if i['item_type'] == 'OUTSIDE']
        self.assertEqual(outside[0]['part_name'], "Alternator")

        monthly = self.client.get(reverse('monthly_report'), {'year': today.year, 'month': today.month}).data
        names = {p['part_name']: p for p in monthly['top_parts']}
        self.assertEqual(names['Alternator']['quantity'], 2)
        self.assertEqual(names['Alternator']['part_number'], "Outside part")

    def test_reverse_returns_outside_line_to_cart(self):
        sale_id = self._sell().data['id']
        res = self.client.post(reverse('reverse_sale', args=[sale_id]))
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.data)
        items = ActiveCart.objects.get().items
        outside = [i for i in items if i.get('item_type') == 'OUTSIDE']
        self.assertEqual(len(outside), 1)
        self.assertEqual(outside[0]['name'], "Alternator")
        self.assertEqual(outside[0]['buy_price'], 10000.0)
        self.assertEqual(outside[0]['sell_price'], 15000.0)


class ReportProfitSplitTest(OutsidePartSaleTest):
    """Gross profit is reported split into parts and labour."""

    def test_split_adds_up(self):
        self._sell([{"item_type": "LABOR", "description": "Wiring", "quantity": 1, "unit_price": 3000, "unit_cost": 1000}])
        today = timezone.localdate()
        for name, params in (('daily_report', {'date': today.isoformat()}),
                             ('monthly_report', {'year': today.year, 'month': today.month})):
            r = self.client.get(reverse(name), params).data
            # Parts: 800 + 29000 revenue, 500 + 20000 cost. Labour: 2000 + 3000, 1000 cost.
            self.assertEqual(Decimal(str(r['parts_profit'])), Decimal('9300'), name)
            self.assertEqual(Decimal(str(r['labor_profit'])), Decimal('4000'), name)
            self.assertEqual(Decimal(str(r['parts_profit'])) + Decimal(str(r['labor_profit'])),
                             Decimal(str(r['today_profit'])), name)


class ReverseRedoKeepsInvoiceNumberTest(OutsidePartSaleTest):
    """Reverse & Redo: the redone sale comes back under the original id."""

    def test_redo_reuses_original_id(self):
        sale_id = self._sell().data['id']
        self.client.post(reverse('reverse_sale', args=[sale_id]))
        cart = ActiveCart.objects.get()
        self.assertEqual(str(cart.original_sale_id), sale_id)

        # The POS syncs the cart back (with the id) before checking out.
        res = self.client.post(reverse('sync_active_carts'), [{
            'id': cart.id, 'items': cart.items, 'original_sale_id': sale_id,
        }], format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(str(ActiveCart.objects.get().original_sale_id), sale_id)

        redo = self.client.post(reverse('create_sale'), {
            'customer_name': 'Walk-in', 'original_sale_id': sale_id,
            'items': [{"item_type": "PART", "part_id": str(self.part.id), "quantity": 1, "unit_price": 800}],
        }, format='json')
        self.assertEqual(redo.status_code, status.HTTP_201_CREATED, redo.data)
        self.assertEqual(redo.data['id'], sale_id)

    def test_taken_or_bad_id_gets_a_new_one(self):
        existing = self._sell().data['id']
        for original in (existing, 'not-a-uuid'):
            res = self.client.post(reverse('create_sale'), {
                'customer_name': 'Walk-in', 'original_sale_id': original,
                'items': [{"item_type": "PART", "part_id": str(self.part.id), "quantity": 1, "unit_price": 800}],
            }, format='json')
            self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
            self.assertNotEqual(res.data['id'], existing)


class CustomerListStatsTest(TestCase):
    """The customer list carries visits / spend / owed per customer and plate."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="statsuser", password="password")
        self.client.force_authenticate(user=self.user)
        self.customer = Customer.objects.create(name="Kamal Perera", phone="0771234567")
        self.car = CustomerVehicle.objects.create(customer=self.customer, vehicle_number="CAB-1234")
        CustomerVehicle.objects.create(customer=self.customer, vehicle_number="KT-9999")
        Customer.objects.create(name="Nobody Yet")

        def sale(total, paid, payment_status='PAID', plate="CAB-1234", status_='COMPLETED'):
            return Sale.objects.create(customer=self.customer, customer_name="Kamal", vehicle_number=plate,
                                       total_amount=total, amount_paid=paid, payment_status=payment_status, status=status_)
        sale(5000, 5000)
        sale(3000, 1000, 'PARTIAL', plate="cab-1234")   # lower-case plate still counts
        sale(2000, 0, 'CREDIT', plate="")
        sale(9999, 9999, status_='CANCELLED')            # ignored

    def test_stats(self):
        res = self.client.get(reverse('get_customers'))
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        by_name = {c['name']: c for c in res.data}
        stats = by_name['Kamal Perera']['stats']
        self.assertEqual(stats['visits'], 3)
        self.assertEqual(Decimal(str(stats['spent'])), Decimal('10000'))
        self.assertEqual(Decimal(str(stats['owed'])), Decimal('4000'))
        self.assertEqual(by_name['Kamal Perera']['total_sales'], 3)

        vehicles = {v['vehicle_number']: v['stats'] for v in by_name['Kamal Perera']['vehicles']}
        self.assertEqual(vehicles['CAB-1234']['visits'], 2)
        self.assertEqual(Decimal(str(vehicles['CAB-1234']['spent'])), Decimal('8000'))
        self.assertEqual(vehicles['KT-9999']['visits'], 0)

        self.assertEqual(by_name['Nobody Yet']['stats']['visits'], 0)
        self.assertIsNone(by_name['Nobody Yet']['stats']['last_visit'])

    def test_search_does_not_inflate_stats(self):
        res = self.client.get(reverse('get_customers'), {'search': 'CAB'})
        self.assertEqual(len(res.data), 1)
        self.assertEqual(Decimal(str(res.data[0]['stats']['spent'])), Decimal('10000'))


class VehicleRegistryStatsTest(TestCase):
    """The vehicle registry carries per-plate visits, spend and km/month."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="vstats", password="password")
        self.client.force_authenticate(user=self.user)
        CustomerVehicle.objects.create(vehicle_number="CAB-1234")
        CustomerVehicle.objects.create(vehicle_number="NEW-0001")
        now = timezone.now()
        Sale.objects.create(customer_name="A", vehicle_number="CAB-1234", total_amount=4000, amount_paid=4000,
                            mileage=50000, created_at=now - timedelta(days=61))
        Sale.objects.create(customer_name="A", vehicle_number="cab-1234", total_amount=6000, amount_paid=1000,
                            payment_status='PARTIAL', mileage=52000, created_at=now)

    def test_stats(self):
        res = self.client.get(reverse('get_customer_vehicles'))
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        stats = {v['vehicle_number']: v['stats'] for v in res.data}
        cab = stats['CAB-1234']
        self.assertEqual(cab['visits'], 2)
        self.assertEqual(Decimal(str(cab['spent'])), Decimal('10000'))
        self.assertEqual(Decimal(str(cab['owed'])), Decimal('5000'))
        # 2,000 km over 61 days ≈ 998 km a month.
        self.assertAlmostEqual(cab['km_per_month'], 998, delta=5)
        self.assertEqual(stats['NEW-0001']['visits'], 0)
        self.assertIsNone(stats['NEW-0001']['km_per_month'])


class QuotationAPITest(TestCase):
    """Spare-parts quotations: numbering, totals, validation, sending to the POS."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="quoter", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(name="Brake Pads", part_number="BP-1", brand="Bosch",
                                        buy_price=2000, sell_price=3000, stock_qty=1)
        self.customer = Customer.objects.create(name="Nimal Perera", phone="0771112223")

    def _create(self, **extra):
        payload = {
            "customer": self.customer.id, "vehicle_number": "CAB-1234", "validity_days": 7, "discount": "100",
            "items": [
                {"part": str(self.part.id), "quantity": 2, "unit_price": "2800", "discount": "0", "availability": "In stock"},
                {"description": "Alternator", "quantity": 1, "unit_price": "15000", "discount": "500", "unit_cost": "11000", "availability": "To order"},
            ],
            **extra,
        }
        return self.client.post(reverse('create_quotation'), payload, format='json')

    def test_create_numbers_and_totals(self):
        res = self._create()
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        self.assertEqual(res.data['quotation_number'], 'QT-0001')
        self.assertEqual(res.data['customer_name'], 'Nimal Perera')
        self.assertEqual(Decimal(res.data['subtotal']), Decimal('20100'))   # 2×2800 + 14500
        self.assertEqual(Decimal(res.data['total_amount']), Decimal('20000'))
        first = res.data['items'][0]
        self.assertEqual(first['description'], 'Brake Pads')            # filled from the part
        self.assertEqual(first['part_number'], 'BP-1')
        self.assertEqual(first['brand'], 'Bosch')
        self.assertEqual(res.data['status'], 'DRAFT')
        self.assertFalse(res.data['is_expired'])
        self.assertEqual(self._create().data['quotation_number'], 'QT-0002')
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock_qty, 1)                         # a quote never moves stock

    def test_validation(self):
        self.assertEqual(self._create(items=[]).status_code, status.HTTP_400_BAD_REQUEST)
        bad = self._create(items=[{"description": "X", "quantity": 1, "unit_price": "100", "discount": "200"}])
        self.assertEqual(bad.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(Quotation.objects.count(), 0)

    def test_update_replaces_items_and_status(self):
        qid = self._create().data['id']
        res = self.client.patch(reverse('update_quotation', args=[qid]), {
            "status": "SENT", "items": [{"description": "Wiper", "quantity": 3, "unit_price": "500"}],
        }, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.data)
        self.assertEqual(res.data['status'], 'SENT')
        self.assertEqual(len(res.data['items']), 1)
        self.assertEqual(Decimal(res.data['total_amount']), Decimal('1400'))  # 1500 − 100 overall
        # A header-only edit keeps the lines.
        res = self.client.patch(reverse('update_quotation', args=[qid]), {"notes": "Call first"}, format='json')
        self.assertEqual(len(res.data['items']), 1)

    def test_search(self):
        self._create()
        self.assertEqual(len(self.client.get(reverse('get_quotations'), {'search': 'alternator'}).data), 1)
        self.assertEqual(len(self.client.get(reverse('get_quotations'), {'search': 'zzz'}).data), 0)

    def test_to_pos(self):
        qid = self._create().data['id']
        res = self.client.post(reverse('quotation_to_pos', args=[qid]))
        self.assertEqual(res.status_code, status.HTTP_200_OK, res.data)
        cart = ActiveCart.objects.get()
        self.assertEqual(cart.customer_id, self.customer.id)
        self.assertEqual(cart.vehicle_number, 'CAB-1234')
        part_line = next(i for i in cart.items if i.get('item_type') != 'OUTSIDE')
        # Quoted 2800 under a 3000 catalogue price: a 200 discount.
        self.assertEqual(part_line['sell_price'], 3000.0)
        self.assertEqual(part_line['discountAmount'], 200.0)
        outside = next(i for i in cart.items if i.get('item_type') == 'OUTSIDE')
        self.assertEqual(outside['sell_price'], 14500.0)
        self.assertEqual(outside['buy_price'], 11000.0)
        self.assertTrue(any('in stock' in w for w in res.data['warnings']))
        self.assertTrue(any('overall discount' in w for w in res.data['warnings']))
        self.assertEqual(Quotation.objects.get().status, 'CONVERTED')


@override_settings(
    MEDIA_ROOT=tempfile.mkdtemp(),
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "django.core.files.storage.StaticFilesStorage"},
    },
)
class BusinessProfileTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.url = reverse('business_profile')
        self.logo_url = reverse('business_logo')

    def _sign_in(self):
        self.client.force_authenticate(user=User.objects.create_user(username="owner", password="pw"))

    def test_read_without_signing_in(self):
        # The login page shows the name and logo before anyone signs in.
        response = self.client.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['business_name'], '')
        self.assertIsNone(response.data['logo_url'])
        self.assertIn('time_zone', response.data)

    def test_changing_it_needs_sign_in(self):
        response = self.client.patch(self.url, {"business_name": "Hijack"}, format='json')
        self.assertEqual(response.status_code, 401)
        self.assertEqual(ShopSettings.load().business_name, '')
        self.assertEqual(self.client.post(self.logo_url, {}).status_code, 401)

    def test_update_fields(self):
        self._sign_in()
        response = self.client.patch(self.url, {
            "business_name": "  Perera Auto Engineers ",
            "phone": "+94 71 234 5678",
            "invoice_terms": "Thanks.\nNo refunds.",
            "inspection_number_start": "120",
            "not_a_field": "ignored",
        }, format='json')
        self.assertEqual(response.status_code, 200, response.data)
        shop = ShopSettings.load()
        self.assertEqual(shop.business_name, "Perera Auto Engineers")
        self.assertEqual(shop.phone, "+94 71 234 5678")
        self.assertEqual(shop.invoice_terms, "Thanks.\nNo refunds.")
        self.assertEqual(shop.inspection_number_start, 120)
        # Fields not sent are left alone.
        self.client.patch(self.url, {"email": "a@b.lk"}, format='json')
        self.assertEqual(ShopSettings.load().business_name, "Perera Auto Engineers")

    def test_attendance_on_home_toggle(self):
        self.assertFalse(self.client.get(self.url).data['attendance_on_home'])  # off by default
        self._sign_in()
        on = self.client.patch(self.url, {"attendance_on_home": True}, format='json')
        self.assertTrue(on.data['attendance_on_home'])
        self.assertTrue(ShopSettings.load().attendance_on_home)
        self.assertEqual(self.client.patch(self.url, {"attendance_on_home": "yes"}, format='json').status_code, 400)

    def test_rejects_bad_values(self):
        self._sign_in()
        self.assertEqual(self.client.patch(self.url, {"short_name": "x" * 50}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(self.url, {"inspection_number_start": "abc"}, format='json').status_code, 400)
        self.assertEqual(self.client.patch(self.url, {"inspection_number_start": -1}, format='json').status_code, 400)

    def test_logo_upload_and_remove(self):
        self._sign_in()
        bad = self.client.post(self.logo_url, {"logo": SimpleUploadedFile("x.txt", b"hi", content_type="text/plain")}, format='multipart')
        self.assertEqual(bad.status_code, 400)
        up = self.client.post(self.logo_url, {"logo": SimpleUploadedFile("logo.png", TINY_PNG, content_type="image/png")}, format='multipart')
        self.assertEqual(up.status_code, 200, up.data)
        self.assertIn('/branding/', up.data['logo_url'])
        self.assertIn('/branding/', self.client.get(self.url).data['logo_url'])
        gone = self.client.delete(self.logo_url)
        self.assertIsNone(gone.data['logo_url'])


@override_settings(
    # Same as InspectionMultipartSaveTest: never upload to the live Cloudinary account.
    MEDIA_ROOT=tempfile.mkdtemp(),
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "django.core.files.storage.StaticFilesStorage"},
    },
)
class AuthorisedSignatureTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="sig", password="password")
        self.client.force_authenticate(user=self.user)
        self.url = reverse('authorised_signature')

    def _png(self, name="sig.png"):
        return SimpleUploadedFile(name, TINY_PNG, content_type='image/png')

    def test_starts_empty(self):
        self.assertIsNone(self.client.get(self.url).data['url'])

    def test_upload_replace_and_remove(self):
        first = self.client.post(self.url, {"signature": self._png()}, format='multipart')
        self.assertEqual(first.status_code, 200, first.data)
        self.assertIn('/signatures/', first.data['url'])
        second = self.client.post(self.url, {"signature": self._png("new.png")}, format='multipart')
        self.assertIn('new', second.data['url'])
        self.assertEqual(self.client.get(self.url).data['url'], second.data['url'])
        self.assertIsNone(self.client.delete(self.url).data['url'])
        self.assertIsNone(self.client.get(self.url).data['url'])

    def test_can_be_switched_off_and_on(self):
        self.assertTrue(self.client.get(self.url).data['enabled'])
        off = self.client.patch(self.url, {"enabled": False}, format='json')
        self.assertEqual(off.status_code, 200)
        self.assertFalse(self.client.get(self.url).data['enabled'])
        self.assertTrue(self.client.patch(self.url, {"enabled": True}, format='json').data['enabled'])
        self.assertEqual(self.client.patch(self.url, {"enabled": "yes"}, format='json').status_code, 400)

    def test_rejects_non_images_and_missing_file(self):
        text = SimpleUploadedFile("sig.txt", b"hello", content_type='text/plain')
        self.assertEqual(self.client.post(self.url, {"signature": text}, format='multipart').status_code, 400)
        self.assertEqual(self.client.post(self.url, {}, format='multipart').status_code, 400)


@override_settings(
    # Never upload to the live Cloudinary account.
    MEDIA_ROOT=tempfile.mkdtemp(),
    STORAGES={
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "django.core.files.storage.StaticFilesStorage"},
    },
)
class BulkPartImageTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="img", password="password")
        self.client.force_authenticate(user=self.user)
        self.url = reverse('bulk_set_part_image')
        self.a = Part.objects.create(name="Pad A", part_number="PA-1", buy_price=1, sell_price=2, stock_qty=1)
        self.b = Part.objects.create(name="Pad B", part_number="PB-1", buy_price=1, sell_price=2, stock_qty=1)
        self.c = Part.objects.create(name="Pad C", part_number="PC-1", buy_price=1, sell_price=2, stock_qty=1)

    def _png(self):
        return SimpleUploadedFile("pad.png", TINY_PNG, content_type='image/png')

    def test_same_image_to_several_parts_each_own_copy(self):
        res = self.client.post(self.url, {"image": self._png(), "part_ids": [str(self.a.id), str(self.b.id)]}, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(len(res.data['updated']), 2)
        self.a.refresh_from_db(); self.b.refresh_from_db(); self.c.refresh_from_db()
        self.assertTrue(self.a.image and self.b.image)
        self.assertFalse(self.c.image)
        self.assertNotEqual(self.a.image.name, self.b.image.name)
        # Replacing one part's picture must not blank the other.
        self.a.image.delete(save=True)
        self.b.refresh_from_db()
        self.assertTrue(self.b.image.storage.exists(self.b.image.name))

    def test_comma_separated_ids(self):
        res = self.client.post(self.url, {"image": self._png(), "part_ids": f"{self.a.id},{self.c.id}"}, format='multipart')
        self.assertEqual(len(res.data['updated']), 2)

    def test_rejects_non_image_and_missing_selection(self):
        bad = SimpleUploadedFile("x.txt", b"hello", content_type='text/plain')
        self.assertEqual(self.client.post(self.url, {"image": bad, "part_ids": [str(self.a.id)]}, format='multipart').status_code, 400)
        self.assertEqual(self.client.post(self.url, {"image": self._png()}, format='multipart').status_code, 400)


class SaleWriteOffTest(TestCase):
    """Writing off what a customer owes: no money recorded, balance reduced."""

    def setUp(self):
        self.client = APIClient()
        self.user = User.objects.create_user(username="wo", password="password")
        self.client.force_authenticate(user=self.user)
        self.part = Part.objects.create(name="Brake Pad", part_number="BP-WO", buy_price=500, sell_price=1000, stock_qty=10)

    def _credit_sale(self, **extra):
        payload = {
            "customer_name": "Jane", "vehicle_number": "WO-1111", "payment_status": "CREDIT",
            "items": [{"part_id": str(self.part.id), "quantity": 2, "unit_price": 1000, "discount": 0}],
        }
        payload.update(extra)
        response = self.client.post(reverse('create_sale'), payload, format='json')
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        return Sale.objects.get(pk=response.data['id'])

    def _write_off(self, sale, **body):
        return self.client.post(reverse('write_off_sale', args=[sale.id]), body, format='json')

    def test_full_write_off_settles_without_money(self):
        sale = self._credit_sale()
        response = self._write_off(sale, reason="BAD_DEBT")
        self.assertEqual(response.status_code, 200, response.data)
        sale.refresh_from_db()
        self.assertEqual(sale.payment_status, "PAID")
        self.assertEqual(sale.amount_paid, 0)
        self.assertEqual(sale.written_off, 2000)
        self.assertEqual(sale.balance_due, 0)
        self.assertIsNotNone(sale.credit_settled_at)
        entry = sale.payments.get()
        self.assertEqual((entry.kind, entry.reason), ("WRITE_OFF", "BAD_DEBT"))
        self.assertEqual(response.data['balance_due'], "0.00")

    def test_partial_write_off_then_payment_capped(self):
        sale = self._credit_sale()
        self.assertEqual(self._write_off(sale, amount=500, reason="DISPUTE", note="scratched").status_code, 200)
        sale.refresh_from_db()
        self.assertEqual((sale.payment_status, sale.balance_due), ("CREDIT", 1500))
        too_much = self.client.post(reverse('mark_sale_paid', args=[sale.id]), {"amount": 1600, "payment_method": "CASH"}, format='json')
        self.assertEqual(too_much.status_code, 400)
        paid = self.client.post(reverse('mark_sale_paid', args=[sale.id]), {"payment_method": "CASH"}, format='json')
        self.assertEqual(paid.status_code, 200, paid.data)
        sale.refresh_from_db()
        self.assertEqual((sale.payment_status, sale.amount_paid, sale.written_off), ("PAID", 1500, 500))

    def test_rejects_bad_requests(self):
        sale = self._credit_sale()
        self.assertEqual(self._write_off(sale, amount=2500, reason="DISPUTE").status_code, 400)
        self.assertEqual(self._write_off(sale, amount=100).status_code, 400)
        self.assertEqual(self._write_off(sale, amount=100, reason="OTHER").status_code, 400)
        self.assertEqual(self._write_off(sale, amount=0, reason="DISPUTE").status_code, 400)
        paid = self.client.post(reverse('create_sale'), {
            "customer_name": "Paid", "payment_status": "PAID",
            "items": [{"part_id": str(self.part.id), "quantity": 1, "unit_price": 1000, "discount": 0}],
        }, format='json')
        self.assertEqual(self._write_off(Sale.objects.get(pk=paid.data['id']), reason="DISPUTE").status_code, 400)

    def test_undo_reopens_sale(self):
        sale = self._credit_sale(amount_paid=500, payment_status="PARTIAL", payment_method="CASH")
        self._write_off(sale, reason="GOODWILL")
        sale.refresh_from_db()
        self.assertEqual(sale.payment_status, "PAID")
        entry = sale.payments.get(kind="WRITE_OFF")
        response = self.client.delete(reverse('undo_sale_write_off', args=[sale.id, entry.id]))
        self.assertEqual(response.status_code, 200)
        sale.refresh_from_db()
        self.assertEqual((sale.payment_status, sale.written_off, sale.balance_due), ("PARTIAL", 0, 1500))
        self.assertIsNone(sale.credit_settled_at)

    def test_owed_excludes_written_off(self):
        from inventory.views import _sale_stats_rows
        sale = self._credit_sale()
        self._write_off(sale, amount=800, reason="DISPUTE")
        rows = _sale_stats_rows(Sale.objects.all(), 'vehicle_number')
        self.assertEqual(rows["WO-1111"]["owed"], 1200)

    def test_monthly_report_counts_write_off_in_its_month(self):
        from datetime import datetime
        sale = self._credit_sale()
        Sale.objects.filter(pk=sale.id).update(created_at=timezone.make_aware(datetime(2026, 10, 15, 10, 0)))
        self._write_off(sale, amount=700, reason="BAD_DEBT")
        from inventory.models import SalePayment
        SalePayment.objects.filter(sale=sale).update(received_at=timezone.make_aware(datetime(2026, 11, 3, 10, 0)))
        october = self.client.get(reverse('monthly_report'), {"month": 10, "year": 2026}).data
        november = self.client.get(reverse('monthly_report'), {"month": 11, "year": 2026}).data
        self.assertEqual(october["written_off"], 0)
        self.assertEqual(november["written_off"], 700)
        self.assertEqual(november["written_off_count"], 1)
        self.assertEqual(november["profit_after_write_offs"], november["profit_after_cheques"] - 700)
        self.assertEqual(october["balance_due"], 1300)

    def test_reverse_refused_while_written_off(self):
        sale = self._credit_sale()
        self._write_off(sale, amount=100, reason="DISPUTE")
        response = self.client.post(reverse('reverse_sale', args=[sale.id]))
        self.assertEqual(response.status_code, 400)
        self.assertTrue(Sale.objects.filter(pk=sale.id).exists())


from inventory.models import SalePayment  # noqa: E402


class SettleCustomerBillsTest(TestCase):
    """One lump sum spread over a customer's bills, oldest first."""

    def setUp(self):
        from inventory.models import Customer
        self.client = APIClient()
        self.client.force_authenticate(user=User.objects.create_user(username="settle", password="pw"))
        self.customer = Customer.objects.create(name="Shanez")
        self.bills = []
        # Created newest-first on purpose: order must come from the date.
        for day, total in ((20, 15000), (10, 20000), (1, 10000)):
            sale = Sale.objects.create(customer=self.customer, customer_name="Shanez", total_amount=total,
                                       payment_status='CREDIT', amount_paid=0)
            Sale.objects.filter(pk=sale.pk).update(created_at=timezone.now() - timedelta(days=40 - day))
            self.bills.append(sale)
        self.newest, self.middle, self.oldest = self.bills

    def _settle(self, **body):
        return self.client.post(reverse('settle_customer_bills', args=[self.customer.pk]), body, format='json')

    def _reload(self):
        for b in self.bills:
            b.refresh_from_db()
        self.customer.refresh_from_db()

    def test_oldest_bills_settled_first_last_one_part_paid(self):
        response = self._settle(amount=35500, payment_method="CASH")
        self.assertEqual(response.status_code, 201, response.data)
        self._reload()
        self.assertEqual((self.oldest.payment_status, self.oldest.balance_due), ("PAID", 0))
        self.assertEqual((self.middle.payment_status, self.middle.balance_due), ("PAID", 0))
        self.assertEqual((self.newest.payment_status, self.newest.amount_paid, self.newest.balance_due), ("PARTIAL", 5500, 9500))
        self.assertEqual(response.data["settled_count"], 2)
        self.assertEqual(self.customer.advance_balance, 0)
        self.assertEqual(self.newest.payments.get().payment_method, "CASH")

    def test_preview_saves_nothing(self):
        response = self._settle(amount=12000, preview=True)
        self.assertEqual(response.status_code, 200)
        self.assertEqual([r["paying"] for r in response.data["bills"]], [10000, 2000])
        self._reload()
        self.assertEqual(self.oldest.payment_status, "CREDIT")
        self.assertFalse(SalePayment.objects.exists())

    def test_overpayment_kept_as_advance_and_used_later(self):
        self._settle(amount=50000, payment_method="CASH")
        self._reload()
        self.assertTrue(all(b.payment_status == "PAID" for b in self.bills))
        self.assertEqual(self.customer.advance_balance, 5000)
        new_bill = Sale.objects.create(customer=self.customer, customer_name="Shanez", total_amount=8000,
                                       payment_status='CREDIT', amount_paid=0)
        response = self._settle(amount=1000, use_advance=True, payment_method="CASH")
        self.assertEqual(response.status_code, 201, response.data)
        new_bill.refresh_from_db()
        self.customer.refresh_from_db()
        self.assertEqual((new_bill.payment_status, new_bill.amount_paid), ("PARTIAL", 6000))
        self.assertEqual(self.customer.advance_balance, 0)
        self.assertTrue(new_bill.payments.filter(from_advance=True, amount=5000).exists())

    def test_undo_reopens_bills(self):
        lump_id = self._settle(amount=35500, payment_method="CASH").data["id"]
        response = self.client.delete(reverse('undo_customer_payment', args=[lump_id]))
        self.assertEqual(response.status_code, 200, response.data)
        self._reload()
        self.assertTrue(all(b.payment_status == "CREDIT" and b.amount_paid == 0 for b in self.bills))
        self.assertFalse(SalePayment.objects.exists())

    def test_undo_refused_when_advance_already_spent(self):
        first = self._settle(amount=50000, payment_method="CASH").data["id"]
        Sale.objects.create(customer=self.customer, customer_name="Shanez", total_amount=8000, payment_status='CREDIT', amount_paid=0)
        self._settle(amount=0, use_advance=True)
        response = self.client.delete(reverse('undo_customer_payment', args=[first]))
        self.assertEqual(response.status_code, 400)

    def test_rejects_zero_and_reads_open_bills(self):
        self.assertEqual(self._settle(amount=0).status_code, 400)
        data = self.client.get(reverse('settle_customer_bills', args=[self.customer.pk])).data
        self.assertEqual(data["owed"], 45000)
        self.assertEqual([b["owed"] for b in data["bills"]], [10000, 20000, 15000])
