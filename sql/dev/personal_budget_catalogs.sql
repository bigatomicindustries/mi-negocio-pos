-- Historical catalog DDL missing from the checkout. Only for the empty test bootstrap.
grant update (amount, category) on table public.personal_entries to authenticated;
alter table public.personal_goals
  add column icon_key text,
  add column color_key text,
  add constraint personal_goals_icon_key_check check (icon_key in ('target','plane','house','car','laptop','smartphone','shield-check','graduation-cap','gift','heart-pulse','gamepad-2','piggy-bank')),
  add constraint personal_goals_color_key_check check (color_key in ('green','blue','purple','pink','red','orange','amber','teal','slate','indigo'));
grant select (icon_key, color_key), insert (icon_key, color_key) on public.personal_goals to authenticated;
alter table public.personal_cards
add column bank_id text,
add column color_id text,
add constraint personal_cards_bank_id_check check (bank_id in ('bbva','mercado-pago','plata','nu','santander','banorte','hsbc','banamex','stori','klar','rappi','other')),
add constraint personal_cards_color_id_check check (color_id in ('navy','slate','gold','green','blue','purple','red'));
grant select (bank_id,color_id), insert (bank_id,color_id), update (bank_id,color_id) on public.personal_cards to authenticated;
