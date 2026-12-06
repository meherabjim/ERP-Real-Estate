-- Starting configuration. A Super Admin can change all of it in the app.
-- Fees, rates, crews and legal text are PLACEHOLDERS. Replace them before real use.

insert into public.role_defaults (role, label_bn, label_en, can_pay_online, can_pay_cash, approval_threshold, can_verify_cash, modules) values
  ('super_admin', 'সুপার অ্যাডমিন', 'Super Admin', false, false, 0, true, array['land','investment','construction','property','reports']),
  ('staff',       'স্টাফ',           'Staff',       false, false, 0, false, array['land']),
  ('landowner',   'জমির মালিক',      'Landowner',   true,  true,  50000,  false, array['land']),
  ('investor',    'বিনিয়োগকারী',     'Investor',    false, true,  100000, false, array['investment']),
  ('contractor',  'ঠিকাদার',         'Contractor',  false, false, 0, false, array['construction']),
  ('tenant',      'ভাড়াটিয়া/মালিক',  'Tenant/Owner', true, true,  20000,  false, array['property']);

insert into public.workflow_stages (code, label_bn, label_en, kind, queue, owner_can_edit, sla_days, sort) values
  ('draft',           'খসড়া',                    'Draft',                   'draft',    null,               true,  null, 10),
  ('submitted',       'জমা হয়েছে',               'Submitted',               'review',   'new_applications', false, 2,    20),
  ('document_review', 'কাগজপত্র যাচাই',           'Document review',         'review',   'document_review',  false, 5,    30),
  ('returned',        'সংশোধনের জন্য ফেরত',       'Returned for correction', 'returned', null,               true,  14,   40),
  ('site_visit',      'সাইট পরিদর্শন',            'Site visit',              'visit',    'site_visit',       false, 10,   50),
  ('approved',        'অনুমোদিত',                'Approved',                'approved', null,               false, null, 60),
  ('rejected',        'প্রত্যাখ্যাত',               'Rejected',                'rejected', null,               false, null, 70);

insert into public.workflow_transitions (action, from_stage, to_stage, label_bn, label_en, actors, requires_reason, guards, tone, sort) values
  ('submit',            'draft',           'submitted',       'জমা দিন',              'Submit',             array['owner'], false,
     array['consent','person_verified','form_complete','documents_complete'], 'primary', 10),
  ('start_review',      'submitted',       'document_review', 'যাচাই শুরু করুন',       'Start review',       array['staff','super_admin'], false, '{}', 'primary', 10),
  ('papers_ok',         'document_review', 'site_visit',      'কাগজপত্র ঠিক আছে',     'Papers OK',          array['staff','super_admin'], false,
     array['documents_accepted','fees_settled'], 'primary', 10),
  ('return',            'document_review', 'returned',        'সংশোধনের জন্য ফেরত দিন', 'Return for correction', array['staff','super_admin'], true, '{}', 'neutral', 20),
  ('resubmit',          'returned',        'document_review', 'ঠিক করে আবার জমা দিন',  'Fix and re-submit',  array['owner'], false,
     array['consent','person_verified','form_complete','documents_complete'], 'primary', 10),
  ('approve',           'site_visit',      'approved',        'অনুমোদন করুন',         'Approve',            array['super_admin'], false, array['visit_suitable'], 'primary', 10),
  ('reject_unsuitable', 'site_visit',      'rejected',        'সাইট উপযুক্ত নয়',       'Site not suitable',  array['staff','super_admin'], true, array['visit_unsuitable'], 'danger', 20),
  ('reject',            'submitted',       'rejected',        'প্রত্যাখ্যান করুন',       'Reject',             array['super_admin'], true, '{}', 'danger', 90),
  ('reject',            'document_review', 'rejected',        'প্রত্যাখ্যান করুন',       'Reject',             array['super_admin'], true, '{}', 'danger', 90),
  ('reject',            'returned',        'rejected',        'প্রত্যাখ্যান করুন',       'Reject',             array['super_admin'], true, '{}', 'danger', 90),
  ('reject',            'site_visit',      'rejected',        'প্রত্যাখ্যান করুন',       'Reject',             array['super_admin'], true, '{}', 'danger', 90);

insert into public.form_fields (key, label_bn, label_en, type, options, required, sort) values
  ('area_name',   'এলাকা / মৌজা',        'Area / mouza',              'text',     '[]', true, 10),
  ('address',     'জমির ঠিকানা',          'Land address',              'textarea', '[]', true, 20),
  ('dag_no',      'দাগ নম্বর',            'Dag (plot) number',         'text',     '[]', true, 30),
  ('khatian_no',  'খতিয়ান নম্বর',         'Khatian number',            'text',     '[]', true, 40),
  ('area_katha',  'জমির পরিমাণ (কাঠা)',   'Land area (katha)',         'number',   '[]', true, 50),
  ('road_width',  'সামনের রাস্তা (ফুট)',   'Front road width (feet)',   'number',   '[]', false, 60),
  ('land_type',   'জমির ধরন',            'Type of land',              'select',
     '[{"value":"vacant","bn":"খালি","en":"Vacant"},{"value":"old_house","bn":"পুরোনো বাড়ি আছে","en":"Has an old house"},{"value":"other","bn":"অন্যান্য","en":"Other"}]', true, 70),
  ('notes',       'অন্যান্য তথ্য',         'Other details',             'textarea', '[]', false, 80),
  ('declaration', 'আমি ঘোষণা করছি, দেওয়া তথ্য সত্য', 'I declare that this information is true', 'checkbox', '[]', true, 90);

insert into public.document_types (key, label_bn, label_en, required, sort) values
  ('deed',        'জমির দলিল',               'Land deed',               true,  10),
  ('khatian',     'খতিয়ান',                  'Khatian',                 true,  20),
  ('mutation',    'নামজারি',                 'Mutation',                true,  30),
  ('tax_receipt', 'খাজনার রসিদ',             'Land tax receipt',        true,  40),
  ('survey_map',  'জরিপ ম্যাপ',               'Survey map',              false, 50),
  ('owner_nid',   'মালিকের NID',             'Owner NID',               true,  60);

insert into public.checklist_items (key, label_bn, label_en, type, required, sort) values
  ('access_road',    'গাড়ি চলার মতো রাস্তা আছে?', 'Is there road access for vehicles?', 'yes_no', true, 10),
  ('road_width_ft',  'রাস্তার মাপা প্রস্থ (ফুট)',    'Measured road width (feet)',         'number', false, 20),
  ('flood_risk',     'বন্যা বা জলাবদ্ধতার ঝুঁকি আছে?', 'Is there a flood or waterlogging risk?', 'yes_no', true, 30),
  ('boundary_clear', 'সীমানা স্পষ্ট ও বিরোধমুক্ত?',  'Is the boundary clear and undisputed?', 'yes_no', true, 40),
  ('utilities',      'বিদ্যুৎ, পানি ও গ্যাসের অবস্থা', 'Electricity, water and gas',         'text',   false, 50);

insert into public.payment_items (key, module, label_bn, label_en, amount, charge_on_stage, required, due_days, source, sort) values
  ('application_fee', 'land', 'আবেদন ফি',        'Application fee', 2000, 'submitted',  true,  7,  'Not set by the company yet', 10),
  ('site_visit_fee',  'land', 'সাইট পরিদর্শন ফি', 'Site visit fee',  3000, 'site_visit', false, 10, 'Not set by the company yet', 20);

insert into public.rates (key, label_bn, label_en, unit, value, status, source, sort) values
  ('cement', 'সিমেন্ট (50 কেজি)', 'Cement (50 kg)', '৳/bag', 500,  'example', 'Not verified; recent reports about ৳490-550', 10),
  ('sand',   'বালি',             'Sand',           '৳/m³',  1800, 'example', 'Not verified; update locally', 20),
  ('stone',  'পাথর কুচি',        'Stone chips',    '৳/m³',  3200, 'example', 'Not verified; update locally', 30),
  ('steel',  'রড',               'Steel rod',      '৳/kg',  95,   'example', 'Not verified; recent mill-gate about ৳80,000-95,000 per tonne, retail is higher', 40),
  ('bricks', 'ইট',               'Bricks',         '৳/pc',  12,   'example', 'Not verified; update locally', 50),
  ('tiles',  'টাইলস',            'Tiles',          '৳/m²',  900,  'example', 'Not verified; update locally', 60),
  ('labour', 'শ্রমিক ও অন্যান্য',  'Labour and other', '%',   15,   'example', 'Not verified; get a contractor quote', 70);

insert into public.crew_templates (key, label_bn, label_en, mistri, helpers, daily_output, unit, source, sort) values
  ('piling',   'পাইলিং',      'Piling',    2, 6, 1,   'piles/day', 'Assumed until confirmed by contractor', 10),
  ('concrete', 'কংক্রিট',     'Concrete',  4, 8, 4,   'm³/day',    'Assumed until confirmed by contractor', 20),
  ('brick',    'ইটের গাঁথনি',  'Brickwork', 3, 3, 2.5, 'm³/day',    'Assumed until confirmed by contractor', 30),
  ('plaster',  'প্লাস্টার',     'Plaster',   3, 3, 30,  'm²/day',    'Assumed until confirmed by contractor', 40),
  ('tile',     'টাইলস',       'Tiling',    2, 2, 15,  'm²/day',    'Assumed until confirmed by contractor', 50);

insert into public.app_settings (key, label_bn, label_en, value) values
  ('self_submit_needs_phone', 'নিজে আবেদন জমার আগে ফোন যাচাই লাগবে (true/false)', 'Landowners must verify their phone before submitting (true/false)', 'false'),
  ('investor_online_payments', 'বিনিয়োগের অনলাইন পেমেন্ট (আইনি যাচাইয়ের আগে false রাখুন)', 'Online payments for investments (keep false until the legal review)', 'false'),
  ('external_channels', 'কোন ঘটনায় SMS বা ইমেইল যাবে', 'Events that also send an SMS or email',
   '{"application_returned":["sms"],"application_approved":["sms"],"application_rejected":["sms"],"visit_scheduled":["sms"],"payment_due":["sms"]}');

insert into public.legal_documents (kind, version, title_bn, title_en, body_bn, body_en, is_placeholder, published) values
  ('terms', 1, 'ব্যবহারের শর্ত', 'Terms of use',
   'এটি খসড়া। আইনজীবী এখনো এটি যাচাই করেননি। আপনি সঠিক তথ্য ও কাগজপত্র দেবেন। আবেদন জমা দিলেই অনুমোদন নিশ্চিত হয় না। এই অ্যাপ আইনি, প্রকৌশল বা আর্থিক পরামর্শের বিকল্প নয়।',
   'This is a draft. A lawyer has not reviewed it yet. You will provide true information and documents. Submitting an application does not guarantee approval. This app does not replace legal, engineering or financial advice.',
   true, true),
  ('privacy', 1, 'গোপনীয়তা নীতি', 'Privacy policy',
   'এটি খসড়া। আইনজীবী এখনো এটি যাচাই করেননি। আবেদন ও পেমেন্টের জন্য আমরা আপনার নাম, ফোন, NID, ব্যাংকের তথ্য ও কাগজপত্র রাখি। ফোন, NID ও ব্যাংকের তথ্য এনক্রিপ্ট করা থাকে। কেউ এগুলো খুললে তা রেকর্ড করা হয়।',
   'This is a draft. A lawyer has not reviewed it yet. We keep your name, phone, NID, bank details and documents for applications and payments. Phone, NID and bank details are encrypted, and every time someone opens them it is logged.',
   true, true),
  ('consent', 1, 'তথ্য ব্যবহারের সম্মতি', 'Consent to use my data',
   'এটি খসড়া। আইনজীবী এখনো এটি যাচাই করেননি। জমির আবেদন যাচাই, যোগাযোগ ও পেমেন্টের জন্য আমার তথ্য ব্যবহার করতে আমি সম্মতি দিচ্ছি। আমার তথ্য নিয়ে প্রশ্ন থাকলে কোম্পানির সাথে যোগাযোগ করতে পারব।',
   'This is a draft. A lawyer has not reviewed it yet. I agree that my information may be used to check my land application, contact me and handle payments. I can contact the company with questions about my data.',
   true, true);
