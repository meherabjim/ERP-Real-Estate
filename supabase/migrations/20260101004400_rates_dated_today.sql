-- Every material rate starts as today's market price, so every estimate shows a dated price instead of "No date". The
-- admin changes them under "Today's market rates" on the estimate page (or in Settings); new estimates then use the
-- new price. A rate the admin already confirmed keeps its source.
update public.rates set
  price_date = (now() at time zone 'Asia/Dhaka')::date,
  status = 'confirmed',
  source_bn = case when status = 'confirmed' and trim(source_bn) <> '' then source_bn else 'আজকের বাজারদর হিসেবে ধরা' end,
  source_en = case when status = 'confirmed' and trim(source_en) <> '' then source_en else 'Taken as today''s market price' end,
  updated_at = now()
where active and (price_date is null or status <> 'confirmed');
