from django.urls import path
from . import views

urlpatterns = [
    # Server clock (the frontend syncs to it)
    path('server-time/', views.server_time, name='server_time'),

    # Customers
    path('customers/', views.get_customers, name='get_customers'),
    path('customers/add/', views.add_customer, name='add_customer'),
    path('customers/<int:pk>/update/', views.update_customer, name='update_customer'),
    path('customers/<int:pk>/delete/', views.delete_customer, name='delete_customer'),
    path('customers/<int:pk>/history/', views.get_customer_history, name='get_customer_history'),
    path('customers/<int:pk>/settle/', views.settle_customer_bills, name='settle_customer_bills'),
    path('customers/payments/<int:pk>/', views.undo_customer_payment, name='undo_customer_payment'),
    path('customers/<int:pk>/vehicles/add/', views.add_vehicle_to_customer, name='add_vehicle_to_customer'),
    path('customers/vehicles/<int:vehicle_pk>/delete/', views.delete_customer_vehicle, name='delete_customer_vehicle'),
    path('customers/vehicles/<int:vehicle_pk>/update/', views.update_customer_vehicle, name='update_customer_vehicle'),

    # Suppliers
    path('suppliers/', views.get_suppliers, name='get_suppliers'),      # GET only
    path('suppliers/add/', views.add_supplier, name='add_supplier'),    # POST only
    path('suppliers/<int:pk>/update/', views.update_supplier, name='update_supplier'),
    path('suppliers/<int:pk>/delete/', views.delete_supplier, name='delete_supplier'),
    path('suppliers/balances/', views.get_supplier_balances, name='get_supplier_balances'),
    path('suppliers/part-comparison/', views.part_supplier_comparison, name='part_supplier_comparison'),

    # Supplier invoices & cheques (what we owe suppliers and how it's paid)
    path('supplier-invoices/', views.get_supplier_invoices, name='get_supplier_invoices'),
    path('supplier-invoices/add/', views.add_supplier_invoice, name='add_supplier_invoice'),
    path('supplier-invoices/<int:pk>/update/', views.update_supplier_invoice, name='update_supplier_invoice'),
    path('supplier-invoices/<int:pk>/delete/', views.delete_supplier_invoice, name='delete_supplier_invoice'),
    path('supplier-invoices/<int:pk>/pay-cash/', views.pay_supplier_invoice_cash, name='pay_supplier_invoice_cash'),
    path('supplier-cheques/', views.get_supplier_cheques, name='get_supplier_cheques'),
    path('supplier-cheques/add/', views.add_supplier_cheque, name='add_supplier_cheque'),
    path('supplier-cheques/bulk-add/', views.add_supplier_cheques_bulk, name='add_supplier_cheques_bulk'),
    path('supplier-cheques/<int:pk>/update/', views.update_supplier_cheque, name='update_supplier_cheque'),
    path('supplier-cheques/<int:pk>/status/', views.set_supplier_cheque_status, name='set_supplier_cheque_status'),
    path('supplier-cheques/<int:pk>/delete/', views.delete_supplier_cheque, name='delete_supplier_cheque'),
    path('settings/signature/', views.authorised_signature, name='authorised_signature'),
    path('settings/business/', views.business_profile, name='business_profile'),
    path('settings/business/logo/', views.business_logo, name='business_logo'),
    path('cheque-banks/', views.get_cheque_banks, name='get_cheque_banks'),
    path('cheque-banks/add/', views.add_cheque_bank, name='add_cheque_bank'),
    path('cheque-banks/<int:pk>/update/', views.update_cheque_bank, name='update_cheque_bank'),
    path('cheque-banks/<int:pk>/delete/', views.delete_cheque_bank, name='delete_cheque_bank'),
    path('cheque-books/', views.get_cheque_books, name='get_cheque_books'),
    path('cheque-books/add/', views.add_cheque_book, name='add_cheque_book'),
    path('cheque-books/<int:pk>/update/', views.update_cheque_book, name='update_cheque_book'),
    path('cheque-books/<int:pk>/delete/', views.delete_cheque_book, name='delete_cheque_book'),
    
    # Parts
    path('parts/', views.get_parts, name='get_parts'),
    path('parts/minimal/', views.get_parts_minimal, name='get_parts_minimal'),
    path('parts/add/', views.add_part, name='add_part'),
    path('parts/bulk-upload/', views.bulk_upload_parts, name='bulk_upload_parts'),
    path('parts/bulk-upload/resolve/', views.resolve_bulk_upload_conflicts, name='resolve_bulk_upload_conflicts'),
    path('parts/bulk-upload/cancel/', views.cancel_bulk_upload, name='cancel_bulk_upload'),
    path('parts/bulk-image/', views.bulk_set_part_image, name='bulk_set_part_image'),
    path('parts/<uuid:pk>/update/', views.update_part, name='update_part'),
    path('parts/<uuid:pk>/delete/', views.delete_part, name='delete_part'),
    path('parts/<uuid:pk>/compatible/link/', views.link_compatible_part, name='link_compatible_part'),
    path('parts/<uuid:pk>/compatible/unlink/', views.unlink_compatible_part, name='unlink_compatible_part'),
    path('parts/<uuid:pk>/restock/', views.restock_part, name='restock_part'),
    path('parts/<uuid:pk>/restock-history/', views.get_restock_history, name='get_restock_history'),
    path('parts/<uuid:part_pk>/restock/<int:record_pk>/return/', views.return_restock_record, name='return_restock_record'),
    path('parts/<uuid:part_pk>/restock/<int:record_pk>/edit/', views.edit_restock_record, name='edit_restock_record'),

    # Sales
    path('sales/create/', views.create_sale, name='create_sale'),
    path('sales/', views.get_all_sales, name='get_all_sales'),
    path('sales/<uuid:pk>/update/', views.update_sale, name='update_sale'),
    path('sales/<uuid:pk>/cancel/', views.cancel_sale, name='cancel_sale'),
    path('sales/<uuid:pk>/reverse/', views.reverse_sale, name='reverse_sale'),
    path('sales/<uuid:pk>/mark-paid/', views.mark_sale_paid, name='mark_sale_paid'),
    path('sales/<uuid:pk>/write-off/', views.write_off_sale, name='write_off_sale'),
    path('sales/<uuid:pk>/write-off/<int:entry_id>/', views.undo_sale_write_off, name='undo_sale_write_off'),

    # Repairs / labour (price recall for the POS repair modal)
    path('repairs/suggestions/', views.get_repair_suggestions, name='get_repair_suggestions'),
    path('repairs/history/', views.get_repair_charge_history, name='get_repair_charge_history'),
    path('repairs/services/', views.get_repair_services, name='get_repair_services'),
    path('repairs/services/add/', views.add_repair_service, name='add_repair_service'),
    path('repairs/services/bulk-add/', views.bulk_add_repair_services, name='bulk_add_repair_services'),
    path('repairs/services/<int:pk>/update/', views.update_repair_service, name='update_repair_service'),
    path('repairs/services/<int:pk>/delete/', views.delete_repair_service, name='delete_repair_service'),

    # Quotations (spare-parts price quotes for customers)
    path('quotations/', views.get_quotations, name='get_quotations'),
    path('quotations/create/', views.create_quotation, name='create_quotation'),
    path('quotations/<uuid:pk>/', views.get_quotation, name='get_quotation'),
    path('quotations/<uuid:pk>/update/', views.update_quotation, name='update_quotation'),
    path('quotations/<uuid:pk>/delete/', views.delete_quotation, name='delete_quotation'),
    path('quotations/<uuid:pk>/to-pos/', views.quotation_to_pos, name='quotation_to_pos'),
    # Estimates (insurance claim repair estimates)
    path('estimates/', views.get_estimates, name='get_estimates'),
    path('estimates/create/', views.create_estimate, name='create_estimate'),
    path('estimates/<uuid:pk>/', views.get_estimate, name='get_estimate'),
    path('estimates/<uuid:pk>/update/', views.update_estimate, name='update_estimate'),
    path('estimates/<uuid:pk>/delete/', views.delete_estimate, name='delete_estimate'),

    # Vehicle inspections (multi-page inspection sheet and its printed report)
    path('inspections/', views.get_inspections, name='get_inspections'),
    path('inspections/create/', views.create_inspection, name='create_inspection'),
    path('inspections/<uuid:pk>/', views.get_inspection, name='get_inspection'),
    path('inspections/<uuid:pk>/update/', views.update_inspection, name='update_inspection'),
    path('inspections/<uuid:pk>/delete/', views.delete_inspection, name='delete_inspection'),

    # Purchase orders (parts ordered from suppliers)
    path('purchase-orders/', views.get_purchase_orders, name='get_purchase_orders'),
    path('purchase-orders/part/<uuid:part_pk>/', views.get_part_purchase_order_lines, name='get_part_purchase_order_lines'),
    path('purchase-orders/add-item/', views.add_purchase_order_item, name='add_purchase_order_item'),
    path('purchase-orders/items/<int:item_pk>/delete/', views.delete_purchase_order_item, name='delete_purchase_order_item'),
    path('purchase-orders/<int:pk>/', views.get_purchase_order, name='get_purchase_order'),
    path('purchase-orders/<int:pk>/update/', views.update_purchase_order, name='update_purchase_order'),
    path('purchase-orders/<int:pk>/order/', views.mark_purchase_order_ordered, name='mark_purchase_order_ordered'),
    path('purchase-orders/<int:pk>/to-draft/', views.revert_purchase_order_to_draft, name='revert_purchase_order_to_draft'),
    path('purchase-orders/<int:pk>/receive/', views.receive_purchase_order, name='receive_purchase_order'),
    path('purchase-orders/<int:pk>/revert/', views.revert_purchase_order, name='revert_purchase_order'),
    path('purchase-orders/<int:pk>/cancel/', views.cancel_purchase_order, name='cancel_purchase_order'),
    path('purchase-orders/<int:pk>/delete/', views.delete_purchase_order, name='delete_purchase_order'),

    # Reports
    path('dashboard/', views.dashboard_stats, name='dashboard_stats'),

    # Vehicles (parts-compatibility catalog — make/model/year, no plate)
    path('vehicles/', views.get_vehicles, name='get_vehicles'),
    path('vehicles/resolve/', views.resolve_vehicle_list, name='resolve_vehicle_list'),
    path('vehicles/add/', views.add_vehicle, name='add_vehicle'),
    path('vehicles/<int:pk>/update/', views.update_vehicle, name='update_vehicle'),
    path('vehicles/<int:pk>/delete/', views.delete_vehicle, name='delete_vehicle'),

    # Vehicle Registry (real registered plates — independent master data)
    path('vehicles/registry/', views.get_customer_vehicles, name='get_customer_vehicles'),
    path('vehicles/registry/add/', views.add_customer_vehicle, name='add_customer_vehicle'),
    path('vehicles/registry/suggest/', views.suggest_vehicles, name='suggest_vehicles'),
    path('vehicles/registry/lookup/', views.lookup_vehicle, name='lookup_vehicle'),
    path('vehicles/registry/<int:pk>/history/', views.get_vehicle_history, name='get_vehicle_history'),
    path('vehicles/registry/<int:pk>/estimates/', views.get_vehicle_estimates, name='get_vehicle_estimates'),
    path('vehicles/registry/<int:pk>/inspections/', views.get_vehicle_inspections, name='get_vehicle_inspections'),

    # Dashboard Stats
    path('dashboard/stats/', views.get_dashboard_stats, name='dashboard_stats'),
    
    # Daily Report
    path('reports/daily/', views.daily_report, name='daily_report'),
    path('reports/monthly/', views.monthly_report, name='monthly_report'),

    # Active Carts (POS Sync)
    path('active-carts/', views.get_active_carts, name='get_active_carts'),
    path('active-carts/sync/', views.sync_active_carts, name='sync_active_carts'),

    # Employees
    path('employees/', views.get_employees, name='get_employees'),
    path('employees/add/', views.add_employee, name='add_employee'),
    path('employees/<int:pk>/update/', views.update_employee, name='update_employee'),
    path('employees/<int:pk>/delete/', views.delete_employee, name='delete_employee'),
    path('employees/<int:pk>/attendance/', views.get_employee_attendance, name='get_employee_attendance'),

    # Attendance
    path('attendance/', views.get_attendance_sheet, name='get_attendance_sheet'),
    path('attendance/mark/', views.mark_attendance_sheet, name='mark_attendance_sheet'),
    path('attendance/mark-many/', views.mark_attendance_many, name='mark_attendance_many'),
    path('attendance/month/', views.get_attendance_month, name='get_attendance_month'),
    path('attendance/leave/', views.book_leave, name='book_leave'),

    # Holidays
    path('holidays/', views.get_holidays, name='get_holidays'),
    path('holidays/add/', views.add_holiday, name='add_holiday'),
    path('holidays/<int:pk>/update/', views.update_holiday, name='update_holiday'),
    path('holidays/<int:pk>/delete/', views.delete_holiday, name='delete_holiday'),

    # Payroll
    path('payroll/', views.get_payroll_list, name='get_payroll_list'),
    path('payroll/generate/', views.generate_payroll_drafts, name='generate_payroll_drafts'),
    path('payroll/<int:pk>/update/', views.update_payroll_record, name='update_payroll_record'),
    path('payroll/<int:pk>/pay/', views.pay_payroll_record, name='pay_payroll_record'),
]