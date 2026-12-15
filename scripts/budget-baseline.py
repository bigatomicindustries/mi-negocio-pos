"""Print the pre-ledger schema for an EMPTY disposable/DEV database, never production."""
from pathlib import Path
import re
root = Path(__file__).resolve().parents[1]
migrations = root / 'supabase/migrations'
def read(name):
    text = next(migrations.glob('*_' + name + '.sql')).read_text()
    return re.sub(r'(?im)^(begin|commit);\s*$', '', text).strip()
print("""do $$ begin
  if to_regclass('public.personal_entries') is not null
     or to_regclass('public.personal_goals') is not null
     or to_regclass('public.personal_cards') is not null then
    raise exception 'Expected a database without the budget module';
  end if;
end $$;""")
for name in ['presupuesto_personal','presupuesto_tarjetas','presupuesto_metas_fechas',
             'personal_card_limit','manage_personal_cards','delete_personal_entry']:
    ddl = read(name)
    # Create only the final RPCs and the final card constraint on these empty tables.
    ddl = re.split(r'create (?:or replace )?function public.personal_budget_',ddl,flags=re.I)[0]
    print(ddl.replace("method = 'Tarjeta' and kind = 'Gasto'", "method = 'Tarjeta' and kind in ('Gasto','Ingreso')"))
print((root/'sql/dev/personal_budget_catalogs.sql').read_text())
for suffix in ['monthly_payment_details','recurring_payment_day']:
    ddl = read('personal_cards_' + suffix).split('CREATE OR REPLACE FUNCTION')[0]
    print(re.sub(r'update public.personal_cards[^;]+;', '', ddl))
last = read('personal_card_income_and_credit_payments')
print(last[last.index('CREATE OR REPLACE FUNCTION'):])
print("""revoke all on function public.personal_budget_summary(timestamptz,timestamptz) from public,anon;
grant execute on function public.personal_budget_summary(timestamptz,timestamptz) to authenticated;""")
