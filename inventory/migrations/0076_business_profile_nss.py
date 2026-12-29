"""
Moves the details that used to be written into the code (letterheads, receipts,
messages) into the business profile, for the deployment that already existed
when the app went white-label.

A new business's deployment starts from an empty database, so nothing is filled
in there: it is set up from Options -> Business Profile. The existing deployment
is recognised by already having data (sales, parts or customers) when this runs.
Fields someone has already filled in are left alone.
"""
from django.db import migrations

EXISTING_PROFILE = {
    'business_name': 'NSS Auto Engineers',
    'short_name': 'NSS',
    'app_name': 'NSS Auto Spares',
    'tagline': (
        'Specialist in Diesel and Petrol Engine Repairs, Radiator Cleaning & Repairs, Hybrid '
        'Repairs and HV Battery Reconditioning, Scanning & Programming, Engine Tuneups, Auto '
        'Transmission Repairs and Sales of All Kinds of Motor Spare Parts and Accessories'
    ),
    'address_line1': 'No. 272, Negombo Road',
    'address_line2': 'Thudella',
    'city': 'Ja-ela, Sri Lanka',
    'phone': '+94 71 618 8187',
    'email': 'info@nssauto.lk',
    'thank_you_note': 'Thank you for servicing your vehicle with NSS Auto Engineers.',
    'invoice_terms': '\n'.join([
        'Thanks for your business.',
        'Please retain this invoice for warranty claims.',
        'No refunds or returns on electrical parts.',
        'Goods remain the property of NSS Auto Engineers until paid in full.',
        'This is a system-generated invoice and does not require a signature.',
    ]),
}
# The paper inspection book the digital sheets continued from.
EXISTING_INSPECTION_START = 3794


def fill_existing_profile(apps, schema_editor):
    Sale = apps.get_model('inventory', 'Sale')
    Part = apps.get_model('inventory', 'Part')
    Customer = apps.get_model('inventory', 'Customer')
    if not (Sale.objects.exists() or Part.objects.exists() or Customer.objects.exists()):
        return  # a fresh deployment for a new business

    ShopSettings = apps.get_model('inventory', 'ShopSettings')
    shop, _ = ShopSettings.objects.get_or_create(pk=1)
    changed = []
    for field, value in EXISTING_PROFILE.items():
        if not getattr(shop, field):
            setattr(shop, field, value)
            changed.append(field)
    if not shop.inspection_number_start:
        shop.inspection_number_start = EXISTING_INSPECTION_START
        changed.append('inspection_number_start')
    if changed:
        shop.save(update_fields=changed)


class Migration(migrations.Migration):

    dependencies = [
        ('inventory', '0075_business_profile'),
    ]

    operations = [
        migrations.RunPython(fill_existing_profile, migrations.RunPython.noop),
    ]
