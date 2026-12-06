-- What a land application needs, checked against the usual papers for land in Bangladesh (2026-12-06):
-- the deed and the deeds before it, every khatian, the mutation with its DCR, the paid land tax, and the owners' NIDs.
-- Papers that only some owners have (inheritance, power of attorney, mortgage release, city holding tax) are optional.
-- Each document type keeps one file: papers that belong together go in one PDF. An admin can change all of this
-- under Configuration. Nothing is deleted, and applications already sent or decided are not affected.

-- Documents ---------------------------------------------------------------------------------------
update public.document_types set label_bn = 'জমির মূল দলিল (সর্বশেষ দলিল)', label_en = 'Land deed (the latest deed)', sort = 10 where key = 'deed';
update public.document_types set label_bn = 'সর্বশেষ খতিয়ান (বিএস বা সিটি জরিপ)', label_en = 'Latest khatian (BS or City survey)', sort = 30 where key = 'khatian';
update public.document_types set label_bn = 'নামজারি খতিয়ান', label_en = 'Mutation khatian', sort = 50 where key = 'mutation';
update public.document_types set label_bn = 'হালনাগাদ ভূমি উন্নয়ন কর (খাজনা) রসিদ', label_en = 'Up-to-date land tax receipt', sort = 70 where key = 'tax_receipt';
update public.document_types set label_bn = 'মৌজা ম্যাপ বা জমির নকশা', label_en = 'Mouza map or land sketch', sort = 90 where key = 'survey_map';
update public.document_types set label_bn = 'সব মালিকের NID (একাধিক হলে একটি PDF-এ)', label_en = 'NID of every owner (several in one PDF)', sort = 100 where key = 'owner_nid';

insert into public.document_types (key, label_bn, label_en, required, sort) values
  ('bia_deeds',         'বায়া দলিল: আগের সব দলিল, অন্তত 25 বছরের (একটি PDF-এ)', 'Earlier deeds: the chain of deeds for at least 25 years (in one PDF)', true,  20),
  ('old_khatians',      'আগের খতিয়ান: সিএস, এসএ, আরএস, যা আছে (একটি PDF-এ)',           'Earlier khatians: CS, SA, RS, whichever exist (in one PDF)',        false, 40),
  ('dcr',               'ডিসিআর (নামজারির রসিদ)',                                 'DCR (the mutation fee receipt)',                                    true,  60),
  ('land_photos',       'জমির ছবি (সামনে থেকে ও রাস্তা থেকে)',                     'Photos of the land (from the front and from the road)',            true,  80),
  ('non_encumbrance',   'দায়মুক্ত সনদ (জমি বন্ধক নেই)',                            'Non-encumbrance certificate (the land is not mortgaged)',          false, 110),
  ('warish',            'ওয়ারিশ সনদ (উত্তরাধিকার সূত্রে পাওয়া জমি হলে)',           'Succession certificate (if the land was inherited)',               false, 120),
  ('power_of_attorney', 'আমমোক্তারনামা (মালিকের পক্ষে অন্য কেউ আবেদন করলে)',        'Power of attorney (if someone applies for the owner)',             false, 130),
  ('holding_tax',       'হোল্ডিং ট্যাক্স রসিদ (সিটি বা পৌর এলাকায়)',                'Holding tax receipt (in a city or municipality)',                  false, 140)
on conflict (key) do nothing;

-- Form fields -------------------------------------------------------------------------------------
insert into public.form_fields (key, label_bn, label_en, type, options, required, sort) values
  ('district',      'জেলা ও উপজেলা বা থানা',        'District and upazila or thana', 'text',   '[]', true,  15),
  ('deed_no',       'দলিল নম্বর ও সাল',             'Deed number and year',          'text',   '[]', true,  42),
  ('sub_registry',  'সাব-রেজিস্ট্রি অফিস',          'Sub-registry office',           'text',   '[]', false, 44),
  ('mutation_case', 'নামজারি কেস নম্বর',            'Mutation case number',          'text',   '[]', false, 46),
  ('owners_count',  'মোট মালিক বা শরিকের সংখ্যা',    'Number of owners or co-owners', 'number', '[]', true,  55),
  ('how_acquired',  'জমি কীভাবে পেয়েছেন',           'How the land was acquired',     'select',
     '[{"value":"bought","bn":"কিনেছি","en":"Bought"},{"value":"inherited","bn":"উত্তরাধিকার সূত্রে","en":"Inherited"},{"value":"gift","bn":"দান বা হেবা","en":"Gift (heba)"},{"value":"other","bn":"অন্যভাবে","en":"Other"}]',
     true, 57),
  ('encumbrance',   'জমিতে বন্ধক, মামলা বা বিরোধ আছে?', 'Is the land mortgaged, in a court case or disputed?', 'select',
     '[{"value":"no","bn":"না","en":"No"},{"value":"yes","bn":"হ্যাঁ (অন্যান্য তথ্যে লিখুন)","en":"Yes (explain under other details)"}]',
     true, 75)
on conflict (key) do nothing;

-- Site visit --------------------------------------------------------------------------------------
insert into public.checklist_items (key, label_bn, label_en, type, required, sort) values
  ('in_possession', 'জমি কি মালিকের দখলে আছে?',        'Is the land in the owner''s possession?',     'yes_no', true, 45),
  ('khas_land',     'জমির কোনো অংশ খাস বা সরকারি জমি?', 'Is any part of it khas or government land?', 'yes_no', true, 47)
on conflict (key) do nothing;
