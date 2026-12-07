/**
 * Names for database tables, columns and fixed values, as [Bangla, English].
 * Screens must never show a raw database name. A test checks that none is missing.
 */
import { BILL_STATUS, BUILD_STATUS, CATEGORIES, DUTIES, GATES, PAID_BY, REQUEST_STATUS } from './build';
import { AGREEMENT_KINDS, AGREEMENT_STATUS, CHARGE_KINDS, UNIT_KINDS } from './property';
import { LAB_TYPES, PILE_NAMES, SOIL_NAMES, SOURCE_NAMES, UNIT_NAMES } from '../soil/model';

export type Name = [string, string];

export const TABLES: Record<string, Name> = {
  flat_requests: ['ফ্ল্যাট ও দোকানের আবেদন', 'Requests for flats and shops'],
  build_requests: ['কেনার অনুরোধ', 'Purchase requests'], build_quotes: ['সাপ্লায়ারের দর', 'Supplier quotes'],
  build_contracts: ['ঠিকাদারের চুক্তি', 'Contractor agreements'], build_bills: ['ঠিকাদারের বিল', 'Contractor bills'],
  property_units: ['ফ্ল্যাট, দোকান ও পার্কিং', 'Flats, shops and parking'], property_agreements: ['বিক্রি ও ভাড়ার চুক্তি', 'Sale and rent agreements'],
  property_charges: ['কিস্তি ও ভাড়ার পাওনা', 'Instalments and rent'],
  build_items: ['নির্মাণের খরচের তালিকা', 'Construction items'], build_plans: ['নির্মাণ পরিকল্পনা', 'Construction plans'],
  build_team: ['প্রকল্পের স্টাফ', 'Project staff'], build_gate_signs: ['ধাপের সই', 'Step sign-offs'],
  build_stages: ['কাজের পর্যায়', 'Stages of work'], suppliers: ['সাপ্লায়ার', 'Suppliers'], build_costs: ['নির্মাণের খরচ', 'Construction costs'],
  build_usage: ['মাল ব্যবহার', 'Material used'], supplier_payments: ['সাপ্লায়ারকে পরিশোধ', 'Supplier payments'], build_diary: ['কাজের ডায়েরি', 'Work diary'],
  company_profile: ['কোম্পানির তথ্য', 'Company details'],
  offers: ['জমি ও শেয়ারের অফার', 'Land and share offers'], offer_bookings: ['বুকিং', 'Bookings'],
  ownership_ledger: ['মালিকানার রেকর্ড', 'Ownership records'], due_reminders: ['পাঠানো রিমাইন্ডার', 'Reminders sent'],
  app_settings: ['সাধারণ সেটিংস', 'General settings'],
  soil_reports: ['মাটির রিপোর্ট', 'Soil reports'],
  boreholes: ['বোরহোল', 'Boreholes'],
  spt_readings: ['SPT মান', 'SPT values'],
  soil_lab_tests: ['মাটির ল্যাব পরীক্ষা', 'Soil lab tests'],
  pile_capacities: ['বোরহোল অনুযায়ী পাইলের ক্ষমতা', 'Pile capacity by borehole'],
  pile_conclusions: ['রিপোর্টের সিদ্ধান্তে পাইলের ক্ষমতা', 'Pile capacity in the conclusion'],
  load_tests: ['পাইল লোড টেস্ট', 'Pile load tests'],
  soil_questions: ['মাটি প্রকৌশলীর কাছে প্রশ্ন', 'Questions for the soil engineer'],
  application_events: ['আবেদনের ইতিহাস', 'Application history'],
  checklist_items: ['সাইট চেকলিস্ট', 'Site checklist'],
  consents: ['সম্মতি', 'Consents'],
  crew_templates: ['শ্রমিক দল', 'Crews'],
  document_types: ['প্রয়োজনীয় কাগজ', 'Required documents'],
  estimates: ['এস্টিমেট', 'Estimates'],
  estimator_inputs: ['এস্টিমেটের ডিফল্ট', 'Estimate defaults'],
  file_access_log: ['ফাইল দেখার রেকর্ড', 'File access log'],
  login_log: ['লগইনের রেকর্ড', 'Login records'],
  files: ['ফাইল', 'Files'],
  form_fields: ['আবেদন ফরম', 'Application form'],
  gateway_events: ['গেটওয়ের বার্তা', 'Gateway messages'],
  gateway_sessions: ['গেটওয়ের সেশন', 'Gateway sessions'],
  land_applications: ['জমির আবেদন', 'Land applications'],
  application_messages: ['আবেদনের বার্তা', 'Application messages'],
  legal_documents: ['আইনি লেখা', 'Legal text'],
  notifications: ['নোটিফিকেশন', 'Notifications'],
  outbox: ['পাঠানোর বার্তা', 'Outgoing messages'],
  payment_dues: ['পাওনা', 'Dues'],
  payment_items: ['ফি', 'Fees'],
  payments: ['পেমেন্ট', 'Payments'],
  personal_data: ['ব্যক্তিগত তথ্য', 'Personal details'],
  phone_codes: ['ফোনের কোড', 'Phone codes'],
  pii_access_log: ['ব্যক্তিগত তথ্য দেখার রেকর্ড', 'Personal data access log'],
  profiles: ['ব্যবহারকারী', 'Users'],
  project_members: ['প্রকল্পের সদস্য', 'Project members'],
  projects: ['প্রকল্প', 'Projects'],
  rates: ['মালামালের দর', 'Material rates'],
  role_defaults: ['ভূমিকার অনুমতি', 'Role permissions'],
  site_visits: ['সাইট পরিদর্শন', 'Site visits'],
  workflow_stages: ['আবেদনের ধাপ', 'Application stages'],
  site_content: ['ওয়েবসাইটের লেখা', 'Website text'], site_images: ['ওয়েবসাইটের ছবি', 'Website pictures'],
  site_image_data: ['ওয়েবসাইটের ছবির ফাইল', 'Website picture files'],
  workflow_transitions: ['ধাপ বদলের নিয়ম', 'Stage rules'],
};

/** System records that would hide the important changes. They are still under "All records". */
export const BACKGROUND_TABLES = [
  'due_reminders',
  'boreholes', 'spt_readings', 'soil_lab_tests', 'pile_capacities',
  'notifications', 'outbox', 'gateway_sessions', 'phone_codes', 'file_access_log', 'login_log', 'pii_access_log', 'application_events',
];

export const COLUMNS: Record<string, Name> = {
  price: ['দাম', 'Price'], device: ['ডিভাইস', 'Device'],
  sale_price: ['বিক্রির দাম', 'Sale price'], rent_price: ['মাসিক ভাড়া', 'Monthly rent'],
  details_bn: ['বিবরণ (বাংলা)', 'Details, in Bangla'], details_en: ['বিবরণ (ইংরেজি)', 'Details, in English'],
  can_see_personal: ['পুরো ব্যক্তিগত তথ্য দেখার অনুমতি', 'Can see full personal details'], signed_role: ['স্বাক্ষরকারীর পদবি', 'Signer’s role'],
  duty: ['দায়িত্ব', 'Duty'], approval_limit: ['অনুমোদন ছাড়া কেনার সীমা', 'Limit without approval'], needed_by: ['কবে লাগবে', 'Needed by'],
  quote_id: ['বেছে নেওয়া দর', 'Chosen quote'], decision_note: ['সিদ্ধান্তের কারণ', 'Reason for the decision'], requested_by: ['কে চেয়েছেন', 'Requested by'],
  request_id: ['কেনার অনুরোধ', 'Purchase request'], bill_id: ['ঠিকাদারের বিল', 'Contractor bill'], contract_id: ['ঠিকাদারের চুক্তি', 'Contractor agreement'],
  retention_pct: ['জামানত হিসেবে আটকে রাখার হার', 'Retention percentage'], released_at: ['জামানত ছাড়ার সময়', 'Retention released at'],
  released_by: ['কে জামানত ছেড়েছেন', 'Retention released by'], claimed_pct: ['দাবি করা কাজ', 'Work claimed'], certified_pct: ['যাচাই করা কাজ', 'Work certified'],
  gross: ['বিলের টাকা', 'Bill amount'], retention: ['আটকে রাখা টাকা', 'Retention'], certify_note: ['যাচাইয়ের নোট', 'Certification note'],
  submitted_by: ['কে জমা দিয়েছেন', 'Submitted by'], certified_by: ['কে যাচাই করেছেন', 'Certified by'],
  unit_id: ['ফ্ল্যাট, দোকান বা পার্কিং', 'Unit'], floor: ['তলা', 'Floor'], area_sqft: ['আয়তন (বর্গফুট)', 'Area (sq ft)'],
  service_charge: ['মাসিক সার্ভিস চার্জ', 'Monthly service charge'], deposit: ['জামানত', 'Deposit'], due_day: ['মাসের কোন তারিখে জমা', 'Day of the month payment is due'],
  installments: ['কিস্তি', 'Instalments'], activated_by: ['কে চালু করেছেন', 'Activated by'], ended_on: ['শেষ হওয়ার তারিখ', 'End date'],
  end_reason: ['শেষ করার কারণ', 'Reason for ending'], agreement_id: ['চুক্তি', 'Agreement'], period: ['সময়', 'Period'],
  category: ['খাত', 'Category'], starts_on: ['শুরু', 'Start'], ends_on: ['শেষ', 'End'], budget: ['বাজেট', 'Budget'], planned: ['পরিকল্পিত মাল', 'Planned materials'],
  closed_through: ['যে তারিখ পর্যন্ত হিসাব বন্ধ', 'Closed up to'], gate: ['ধাপ', 'Step'], signed_on: ['সইয়ের তারিখ', 'Date signed'], signed_by: ['কে সই করেছেন', 'Signed by'],
  needs_gate: ['আগে যে ধাপে সই লাগবে', 'Step needed first'], day: ['তারিখ', 'Date'], stage_id: ['কাজের পর্যায়', 'Stage of work'], supplier_id: ['সাপ্লায়ার', 'Supplier'],
  quantity: ['পরিমাণ', 'Quantity'], invoice_no: ['চালান নম্বর', 'Invoice number'], reverses: ['যে এন্ট্রি সংশোধন হয়েছে', 'Corrected entry'],
  paid_by: ['কীভাবে দেওয়া হয়েছে', 'Paid by'], reference: ['লেনদেন নম্বর', 'Reference'], body: ['লেখা', 'Text'], workers: ['কর্মীর সংখ্যা', 'Workers'],
  progress: ['অগ্রগতি (%)', 'Progress (%)'], cancelled_at: ['বাতিলের সময়', 'Cancelled at'], cancelled_by: ['কে বাতিল করেছেন', 'Cancelled by'], cancel_note: ['বাতিলের কারণ', 'Reason for cancelling'],
  site_name: ['জমির ঠিকানা', 'Site address'],
  design: ['পাইলের নকশা', 'Pile design'], drilled_on: ['বোরিংয়ের তারিখ', 'Boring date'], season: ['মৌসুম', 'Season'],
  lab_status: ['ল্যাব পরীক্ষা হয়েছে কি না', 'Lab tests done'], design_groundwater_m: ['প্রকৌশলীর নেওয়া পানির স্তর (মিটার)', 'Engineer’s groundwater level (m)'],
  groundwater_reason: ['পানির স্তরের কারণ', 'Reason for the groundwater level'], fs_exception: ['বালিতে নিরাপত্তা গুণকের ব্যতিক্রম', 'Safety factor exception in sand'],
  fs_exception_reason: ['ব্যতিক্রমের কারণ', 'Reason for the exception'], fs_exception_by: ['ব্যতিক্রম যিনি দিয়েছেন', 'Exception given by'],
  section: ['ওয়েবসাইটের অংশ', 'Part of the website'], icon: ['আইকন', 'Icon'], image: ['ছবি', 'Picture'],
  about_bn: ['বাংলা পরিচিতি', 'Bangla introduction'], about_en: ['ইংরেজি পরিচিতি', 'English introduction'],
  answer_en: ['ইংরেজি উত্তর', 'English answer'], email: ['ইমেইল', 'Email'], facebook_url: ['ফেসবুক পেজ', 'Facebook page'],
  full_name_en: ['ইংরেজি নাম', 'English name'], hours_bn: ['বাংলায় অফিসের সময়', 'Office hours in Bangla'],
  hours_en: ['ইংরেজিতে অফিসের সময়', 'Office hours in English'], location_en: ['ইংরেজি ঠিকানা', 'English location'],
  name_bn: ['বাংলা নাম', 'Bangla name'], name_en: ['ইংরেজি নাম', 'English name'], phone: ['ফোন', 'Phone'],
  question_en: ['ইংরেজি প্রশ্ন', 'English question'],
  address_bn: ['বাংলা ঠিকানা', 'Bangla address'], address_en: ['ইংরেজি ঠিকানা', 'English address'],
  booking_id: ['বুকিং', 'Booking'], closes_on: ['বিক্রি শেষ', 'Sale ends'], content_at: ['তথ্য বা ছবি বদলের সময়', 'Details or photos changed at'],
  decided_at: ['সিদ্ধান্তের সময়', 'Decided at'], decided_by: ['কে সিদ্ধান্ত নিয়েছেন', 'Decided by'],
  description_bn: ['বাংলা বিবরণ', 'Bangla description'], description_en: ['ইংরেজি বিবরণ', 'English description'],
  entry: ['ঘটনা', 'Event'], land_katha: ['জমি (কাঠা)', 'Land (katha)'], lawyer_name: ['আইনজীবীর নাম', 'Lawyer’s name'],
  lawyer_no: ['আইনজীবীর তালিকাভুক্তির নম্বর', 'Lawyer’s enrolment number'], legal_at: ['আইনি যাচাই রেকর্ডের সময়', 'Legal review recorded at'],
  legal_by: ['কে আইনি যাচাই রেকর্ড করেছেন', 'Legal review recorded by'], legal_date: ['আইনি যাচাইয়ের তারিখ', 'Legal review date'],
  legal_note: ['আইনি যাচাইয়ের নোট', 'Legal review note'], max_units: ['একজন সর্বোচ্চ কতটি', 'Maximum per person'],
  min_units: ['কমপক্ষে কতটি', 'Minimum per booking'], offer_id: ['অফার', 'Offer'],
  offer_revision: ['অফারের সংস্করণ', 'Offer version'], opens_on: ['বিক্রি শুরু', 'Sale starts'],
  pay_days: ['কত দিনে টাকা দিতে হবে', 'Days to pay'], reminder: ['রিমাইন্ডার', 'Reminder'],
  terms_accepted_at: ['শর্তে সম্মতির সময়', 'Terms accepted at'], total_units: ['মোট পরিমাণ', 'Total units'],
  unit_price: ['প্রতি ইউনিটের দাম', 'Price per unit'], units: ['পরিমাণ', 'Units'],
  answer: ['উত্তর', 'Answer'], answered_at: ['উত্তরের সময়', 'Answered at'], answered_by: ['কে উত্তর লিখেছেন', 'Answer recorded by'],
  base: ['পাইলের তলার ক্ষমতা', 'End bearing'], borehole_id: ['বোরহোল', 'Borehole'], check_note: ['যাচাইয়ের নোট', 'Check note'],
  checked_at: ['গ্রহণের সময়', 'Accepted at'], checked_by: ['কে গ্রহণ করেছেন', 'Accepted by'],
  consultant: ['মাটি পরীক্ষার প্রতিষ্ঠান', 'Soil consultant'], depth_m: ['গভীরতা (মিটার)', 'Depth (m)'],
  diameter_m: ['পাইলের ব্যাস (মিটার)', 'Pile diameter (m)'], engineer_name: ['প্রকৌশলীর নাম', 'Engineer’s name'],
  fs_clay: ['কাদার নিরাপত্তা গুণক', 'Safety factor for clay'], fs_sand: ['বালির নিরাপত্তা গুণক', 'Safety factor for sand'],
  fs_used: ['টেবিলে ধরা নিরাপত্তা গুণক', 'Safety factor used'], groundwater_m: ['পানির স্তর (মিটার)', 'Water level (m)'],
  layers: ['মাটির স্তর', 'Soil layers'], length_m: ['পাইলের দৈর্ঘ্য (মিটার)', 'Pile length (m)'],
  license_no: ['লাইসেন্স নম্বর', 'Licence number'], n60: ['শক্তি সংশোধিত SPT মান', 'Energy-corrected SPT value'],
  n_corrected: ['পুরো সংশোধিত SPT মান', 'Fully corrected SPT value'], n_field: ['মাঠের SPT মান', 'Field SPT value'],
  passed: ['টেস্টে পাস', 'Passed'], pile_type: ['পাইলের ধরন', 'Pile type'], price_date: ['দরের তারিখ', 'Price date'],
  question: ['প্রশ্ন', 'Question'], report_date: ['রিপোর্টের তারিখ', 'Report date'], report_id: ['মাটির রিপোর্ট', 'Soil report'],
  results: ['পরীক্ষার ফল', 'Results'], sample_no: ['নমুনার নম্বর', 'Sample number'],
  signature_status: ['সইয়ের অবস্থা', 'Signature status'], skin: ['পাইলের গায়ের ক্ষমতা', 'Skin friction'],
  soil: ['মাটির ধরন', 'Soil type'], soil_report_id: ['মাটির রিপোর্ট', 'Soil report'], storeys: ['কত তলার জন্য', 'Storeys'],
  test_date: ['টেস্টের তারিখ', 'Test date'], test_load_kn: ['টেস্টের লোড (কিলোনিউটন)', 'Test load (kN)'],
  test_type: ['পরীক্ষার ধরন', 'Test type'], title: ['শিরোনাম', 'Title'],
  total_depth_m: ['বোরিংয়ের গভীরতা (মিটার)', 'Boring depth (m)'], value_kn: ['ক্ষমতা (কিলোনিউটন)', 'Capacity (kN)'],
  weight: ['পাইলের ওজন', 'Pile weight'],
  action: ['কাজ', 'Action'], activated_at: ['অ্যাকাউন্ট চালুর সময়', 'Activated at'], active: ['চালু', 'Active'], deleted_at: ['মুছে ফেলার সময়', 'Deleted at'], shown: ['ব্যবহারকারীরা দেখতে পান', 'Users can see it'],
  sender_id: ['পাঠিয়েছেন', 'Sent by'], sender_name: ['প্রেরকের নাম', 'Sender name'], from_company: ['কোম্পানি থেকে', 'From the company'],
  actor: ['কে করেছেন', 'Done by'], actor_name: ['নাম', 'Name'], actors: ['কে করতে পারবেন', 'Who can do it'],
  amount: ['টাকার পরিমাণ', 'Amount'], application_id: ['আবেদন', 'Application'],
  approval_threshold: ['অনুমোদনের সীমা', 'Approval limit'], approved_at: ['অনুমোদনের সময়', 'Approved at'],
  approved_by: ['অনুমোদনকারী', 'Approved by'], archived: ['তালিকা থেকে সরানো', 'Removed from list'],
  assigned_to: ['দায়িত্বে', 'Assigned to'], at: ['সময়', 'Time'], attempts: ['কতবার চেষ্টা', 'Tries'],
  bank_enc: ['ব্যাংকের তথ্য', 'Bank details'], body_bn: ['বাংলা লেখা', 'Bangla text'], body_en: ['ইংরেজি লেখা', 'English text'],
  body_enc: ['বার্তা', 'Message'], can_pay_cash: ['নগদ পেমেন্ট', 'Cash payment'],
  can_pay_online: ['অনলাইন পেমেন্ট', 'Online payment'], can_verify_cash: ['নগদ যাচাই', 'Verify cash'],
  channel: ['মাধ্যম', 'Channel'], charge_on_stage: ['কোন ধাপে ফি ধার্য হবে', 'Charged at stage'],
  checklist: ['চেকলিস্টের উত্তর', 'Checklist answers'], choices: ['অপশন', 'Choices'], code: ['কোড', 'Code'],
  code_hash: ['ফোনের কোড', 'Phone code'], completed_at: ['শেষ হওয়ার সময়', 'Completed at'],
  confirmed: ['নিশ্চিত করা মান', 'Confirmed values'], created_at: ['তৈরির সময়', 'Created at'],
  created_by: ['কে তৈরি করেছেন', 'Created by'], crew_key: ['শ্রমিক দল', 'Crew'], crew_part: ['দলের কোন মান', 'Crew value'],
  daily_output: ['দলের দৈনিক কাজ', 'Crew output per day'], default_value: ['ডিফল্ট মান', 'Default value'],
  description: ['বিবরণ', 'Description'], detail: ['বিস্তারিত', 'Details'], doc_type: ['কাগজের ধরন', 'Document type'],
  due_date: ['শেষ তারিখ', 'Due date'], due_days: ['কত দিনে দিতে হবে', 'Days to pay'], due_id: ['পাওনা', 'Due'],
  entry_type: ['এন্ট্রির ধরন', 'Entry type'], event: ['ঘটনা', 'Event'], expires_at: ['মেয়াদ', 'Expires at'],
  file_id: ['ফাইল', 'File'], form_data: ['জমির তথ্য', 'Land details'], from_stage: ['যে ধাপ থেকে', 'From stage'],
  full_name: ['পুরো নাম', 'Full name'], gateway_url: ['পেমেন্ট পেজ', 'Payment page'],
  guards: ['আগে যা পূরণ হতে হবে', 'Conditions'], helpers: ['হেলপার', 'Helpers'], id: ['রেকর্ড নম্বর', 'Record ID'],
  inputs: ['এস্টিমেটের মান', 'Estimate values'], is_placeholder: ['আইনজীবী দেখেননি', 'Not reviewed by a lawyer'],
  item_key: ['ফি', 'Fee'], key: ['কোড', 'Code'], kind: ['ধরন', 'Type'], label_bn: ['বাংলা নাম', 'Bangla name'],
  label_en: ['ইংরেজি নাম', 'English name'], latitude: ['অক্ষাংশ', 'Latitude'],
  legal_document_id: ['আইনি লেখা', 'Legal text'], link: ['পাতা', 'Page'], location: ['ঠিকানা', 'Location'],
  longitude: ['দ্রাঘিমাংশ', 'Longitude'], max_value: ['সর্বোচ্চ', 'Maximum'], method: ['পদ্ধতি', 'Method'],
  mime: ['ফাইলের ধরন', 'File type'], min_value: ['সর্বনিম্ন', 'Minimum'], whole: ['শুধু পূর্ণ সংখ্যা', 'Whole numbers only'], mistri: ['মিস্ত্রি', 'Mistri'],
  module: ['মডিউল', 'Module'], modules: ['মডিউল', 'Modules'], name: ['নাম', 'Name'],
  needed_approval: ['অনুমোদন লেগেছে', 'Needed approval'], nid_enc: ['NID নম্বর', 'NID number'],
  nid_hash: ['NID নম্বর (মেলানোর জন্য)', 'NID number (for matching)'], nid_verified_at: ['NID যাচাইয়ের সময়', 'NID verified at'],
  nid_verified_by: ['কে NID যাচাই করেছেন', 'NID verified by'], no_approval_limit: ['সীমা নেই', 'No limit'],
  note: ['নোট', 'Note'], note_bn: ['বাংলা নোট', 'Bangla note'], note_en: ['ইংরেজি নোট', 'English note'],
  notes: ['নোট', 'Notes'], on_behalf: ['মালিকের পক্ষে', 'On behalf of the owner'], optional: ['ঐচ্ছিক', 'Optional'],
  options: ['তালিকার অপশন', 'List options'], outcome: ['ফলাফল', 'Result'],
  owner_can_edit: ['মালিক বদলাতে পারবেন', 'Owner can edit'], owner_id: ['জমির মালিক', 'Landowner'],
  paid_on: ['পেমেন্টের তারিখ', 'Payment date'], path: ['ফাইলের অবস্থান', 'File location'], payer_id: ['কে দিয়েছেন', 'Payer'],
  payment_id: ['পেমেন্ট', 'Payment'], phone_enc: ['ফোন নম্বর', 'Phone number'],
  phone_hash: ['ফোন নম্বর (মেলানোর জন্য)', 'Phone number (for matching)'],
  phone_verified_at: ['ফোন যাচাইয়ের সময়', 'Phone verified at'], project_id: ['প্রকল্প', 'Project'],
  published: ['প্রকাশিত', 'Published'], published_at: ['প্রকাশের সময়', 'Published at'], purpose: ['উদ্দেশ্য', 'Purpose'],
  queue: ['কাজের তালিকা', 'Work queue'], queues: ['কাজের তালিকা', 'Work queues'], rate_key: ['দর', 'Rate'],
  read_at: ['পড়ার সময়', 'Read at'], reason: ['কারণ', 'Reason'], receipt_no: ['রসিদ নম্বর', 'Receipt number'],
  recorded_by: ['কে রেকর্ড করেছেন', 'Recorded by'], ref_id: ['সম্পর্কিত রেকর্ড', 'Related record'],
  ref_no: ['রেফারেন্স নম্বর', 'Reference number'], refund_of: ['যে পেমেন্টের ফেরত', 'Refund of'],
  reject_reason: ['বাতিলের কারণ', 'Reason for rejection'], relation: ['সম্পর্ক', 'Relation'],
  request_key: ['অনুরোধের নম্বর', 'Request ID'], required: ['আবশ্যক', 'Required'],
  requires_reason: ['কারণ লিখতে হবে', 'Needs a reason'], return_count: ['কতবার ফেরত', 'Times returned'],
  review_note: ['যাচাইয়ের নোট', 'Review note'], review_status: ['যাচাইয়ের অবস্থা', 'Review status'],
  reviewed_by: ['কে যাচাই করেছেন', 'Reviewed by'], revision: ['সংস্করণ', 'Revision'], role: ['ভূমিকা', 'Role'],
  scheduled_at: ['পরিদর্শনের সময়', 'Visit time'], score: ['স্কোর', 'Score'], settled_at: ['চূড়ান্ত হওয়ার সময়', 'Settled at'],
  settled_by: ['কে চূড়ান্ত করেছেন', 'Settled by'], size: ['ফাইলের আকার', 'File size'], sla_days: ['কত দিনে শেষ হওয়ার কথা', 'Target days'],
  snapshot: ['জমা দেওয়া তথ্যের কপি', 'Copy of what was submitted'], sort: ['ক্রম', 'Order'],
  // Older log entries can still use these two names.
  source: ['উৎস', 'Source'], unit: ['একক', 'Unit'],
  source_bn: ['উৎস (বাংলা)', 'Source (Bangla)'], source_en: ['উৎস (ইংরেজি)', 'Source (English)'],
  stage: ['ধাপ', 'Stage'], stage_since: ['এই ধাপে এসেছে', 'At this stage since'], status: ['অবস্থা', 'Status'],
  status_reason: ['ফেরত বা প্রত্যাখ্যানের কারণ', 'Reason for return or rejection'], subject: ['যাঁর তথ্য', 'Whose data'],
  submitted_at: ['জমার সময়', 'Submitted at'], suitable: ['উপযুক্ত', 'Suitable'], title_bn: ['বাংলা শিরোনাম', 'Bangla title'],
  title_en: ['ইংরেজি শিরোনাম', 'English title'], to_stage: ['যে ধাপে', 'To stage'], tone: ['বোতামের ধরন', 'Button style'],
  tran_id: ['গেটওয়ের লেনদেন নম্বর', 'Gateway transaction ID'], type: ['ধরন', 'Type'], unit_bn: ['একক (বাংলা)', 'Unit (Bangla)'],
  unit_en: ['একক (ইংরেজি)', 'Unit (English)'], updated_at: ['হালনাগাদের সময়', 'Updated at'],
  uploaded_by: ['কে আপলোড করেছেন', 'Uploaded by'], used_at: ['ব্যবহারের সময়', 'Used at'], user_id: ['ব্যবহারকারী', 'User'],
  val_id: ['গেটওয়ের যাচাই নম্বর', 'Gateway validation ID'], value: ['মান', 'Value'], version: ['ভার্সন', 'Version'],
  viewer: ['কে দেখেছেন', 'Viewed by'], visit_at: ['পরিদর্শনের সময়', 'Visit time'],
  visit_stage_since: ['পরিদর্শন ধাপে এসেছে', 'At the visit stage since'], visitor: ['কে পরিদর্শন করেছেন', 'Visited by'],
  waived_by: ['কে মওকুফ করেছেন', 'Waived by'], waived_reason: ['মওকুফের কারণ', 'Reason for waiver'], what: ['কোন তথ্য', 'What'],
};

const ROLE_NAMES: Record<string, Name> = {
  super_admin: ['সুপার অ্যাডমিন', 'Super Admin'], staff: ['স্টাফ', 'Staff'], landowner: ['গ্রাহক', 'Customer'],
  investor: ['বিনিয়োগকারী', 'Investor'], contractor: ['ঠিকাদার', 'Contractor'], tenant: ['ভাড়াটিয়া/মালিক', 'Tenant/Owner'],
};

/** Who can use a button. Staff acting for a landowner they created also count as the applicant. */
export const ACTORS: Record<string, Name> = {
  owner: ['জমির মালিক', 'Landowner'], staff: ['স্টাফ', 'Staff'], super_admin: ['অ্যাডমিন', 'Admin'],
};
export const GUARDS: Record<string, Name> = {
  consent: ['শর্তে সম্মতি আছে', 'Terms accepted'], person_verified: ['মোবাইল নম্বর দেওয়া আছে', 'Mobile number given'],
  form_complete: ['ফরম পূরণ হয়েছে', 'Form complete'], documents_complete: ['সব কাগজ জমা হয়েছে', 'All documents uploaded'],
  documents_accepted: ['সব কাগজ গৃহীত', 'All documents accepted'], fees_settled: ['দরকারি ফি পরিশোধ হয়েছে', 'Required fees paid'],
  visit_suitable: ['পরিদর্শনে সাইট উপযুক্ত', 'Visit result: suitable'],
  visit_unsuitable: ['পরিদর্শনে সাইট অনুপযুক্ত', 'Visit result: not suitable'],
};
export const STAGE_KINDS: Record<string, Name> = {
  other: ['সাধারণ ধাপ', 'General step'], review: ['কাগজ যাচাইয়ের ধাপ', 'Document review step'],
  visit: ['সাইট পরিদর্শনের ধাপ', 'Site visit step'], returned: ['ফেরতের ধাপ', 'Return step'],
  draft: ['শুরুর ধাপ', 'Starting step'], approved: ['চূড়ান্ত: অনুমোদিত', 'Final: approved'],
  rejected: ['চূড়ান্ত: প্রত্যাখ্যাত', 'Final: rejected'],
};
export const FIELD_TYPES: Record<string, Name> = {
  text: ['ছোট লেখা', 'Short text'], textarea: ['বড় লেখা', 'Long text'], number: ['সংখ্যা', 'Number'],
  date: ['তারিখ', 'Date'], select: ['তালিকা থেকে বাছাই', 'Choose from a list'], checkbox: ['টিক চিহ্ন', 'Tick box'],
  yes_no: ['হ্যাঁ বা না', 'Yes or no'],
};
export const LEGAL_KINDS: Record<string, Name> = {
  terms: ['ব্যবহারের শর্ত', 'Terms of use'], privacy: ['গোপনীয়তা নীতি', 'Privacy policy'],
  consent: ['তথ্য ব্যবহারের সম্মতি', 'Consent to use data'],
};
export const VALUE_STATUS: Record<string, Name> = {
  example: ['যাচাই হয়নি', 'Not verified'], assumed: ['অনুমান', 'Assumed'], confirmed: ['নিশ্চিত', 'Confirmed'], default: ['ডিফল্ট', 'Default'],
};
export const TONES: Record<string, Name> = {
  primary: ['প্রধান বোতাম', 'Main button'], neutral: ['সাধারণ বোতাম', 'Normal button'], danger: ['সতর্কতার বোতাম', 'Warning button'],
};
/** Notifications that can also be sent by SMS or email. */
export const MESSAGE_EVENTS: Record<string, Name> = {
  application_returned: ['আবেদন ফেরত এলে', 'Application returned'],
  application_approved: ['আবেদন অনুমোদিত হলে', 'Application approved'],
  application_rejected: ['আবেদন প্রত্যাখ্যাত হলে', 'Application rejected'],
  document_accepted: ['কাগজ অনুমোদিত হলে', 'Document approved'],
  document_problem: ['কাগজে সমস্যা পেলে', 'Problem with a document'],
  application_message: ['কোম্পানি বার্তা পাঠালে', 'Message from the company'],
  visit_scheduled: ['সাইট পরিদর্শনের সময় ঠিক হলে', 'Site visit scheduled'],
  project_linked: ['জমি প্রকল্পে যুক্ত হলে', 'Land linked to a project'],
  nid_verified: ['NID যাচাই হলে', 'NID verified'],
  payment_due: ['নতুন ফি ধার্য হলে', 'New fee to pay'],
  payment_approved: ['পেমেন্ট অনুমোদিত হলে', 'Payment approved'],
  payment_verified: ['নগদ পেমেন্ট যাচাই হলে', 'Cash payment verified'],
  payment_paid: ['অনলাইন পেমেন্ট সফল হলে', 'Online payment successful'],
  payment_failed: ['অনলাইন পেমেন্ট ব্যর্থ হলে', 'Online payment failed'],
  payment_rejected: ['পেমেন্ট বাতিল হলে', 'Payment rejected'],
  payment_refunded: ['টাকা ফেরত রেকর্ড হলে', 'Refund recorded'],
  due_waived: ['ফি মওকুফ হলে', 'Fee waived'],
  booking_approved: ['বুকিং অনুমোদিত হলে', 'Booking approved'],
  booking_rejected: ['বুকিং অনুমোদিত না হলে', 'Booking not approved'],
  booking_expired: ['বুকিংয়ের মেয়াদ শেষ হলে', 'Booking expired'],
  ownership_issued: ['মালিকানার রেকর্ড যোগ হলে', 'Ownership added'],
  ownership_reversed: ['মালিকানার রেকর্ড তুলে নেওয়া হলে', 'Ownership reversed'],
  payment_reminder: ['টাকা জমার তারিখ কাছে এলে', 'Payment due soon'],
  payment_overdue: ['টাকা জমার তারিখ পার হলে', 'Payment overdue'],
};

/** Notifications that stay inside the app. */
const INTERNAL_EVENTS: Record<string, Name> = {
  flat_request: ['ফ্ল্যাট বা দোকানের আবেদন এসেছে', 'New request for a flat or shop'], flat_request_decided: ['ফ্ল্যাটের আবেদনের সিদ্ধান্ত হয়েছে', 'Decision on a flat request'],
  build_request: ['কেনার অনুমোদন চাওয়া হয়েছে', 'Purchase approval requested'], build_request_decided: ['কেনার সিদ্ধান্ত হয়েছে', 'Purchase decision made'],
  build_bill: ['ঠিকাদারের বিলের কাজ আছে', 'Contractor bill to check'], build_bill_decided: ['ঠিকাদারের বিলের সিদ্ধান্ত হয়েছে', 'Contractor bill decision made'],
  agreement_active: ['চুক্তি চালু হয়েছে', 'Agreement active'], agreement_ended: ['চুক্তি শেষ হয়েছে', 'Agreement ended'],
  soil_uploaded: ['মাটির রিপোর্ট দেওয়া হয়েছে', 'Soil report uploaded'],
  document_resent: ['কাগজের নতুন ফাইল এসেছে', 'New file for a document'], application_message_in: ['আবেদনকারীর বার্তা এসেছে', 'Message from an applicant'],
  password_help: ['পাসওয়ার্ডের সাহায্য চাওয়া হয়েছে', 'Password help requested'],
  password_code: ['পাসওয়ার্ড বদলানোর কোড তৈরি হয়েছে', 'Password code created'],
  password_changed: ['পাসওয়ার্ড বদলানো হয়েছে', 'Password changed'],
  application_review: ['আবেদন যাচাইয়ে গেছে', 'Application moved to review'],
  application_visit: ['আবেদন পরিদর্শনে গেছে', 'Application moved to site visit'],
  application_other: ['আবেদন পরের ধাপে গেছে', 'Application moved to the next stage'],
  queue_new_applications: ['নতুন আবেদনের কাজ', 'New application work'],
  queue_document_review: ['কাগজ যাচাইয়ের কাজ', 'Document review work'],
  queue_site_visit: ['সাইট পরিদর্শনের কাজ', 'Site visit work'],
  assigned: ['কাজের দায়িত্ব দেওয়া হয়েছে', 'Work assigned'],
  visit_completed: ['পরিদর্শন শেষ হয়েছে', 'Site visit completed'],
  payment_approval: ['পেমেন্ট অনুমোদনের অপেক্ষায়', 'Payment waiting for approval'],
  cash_pending: ['নগদ টাকা যাচাই করতে হবে', 'Cash to verify'],
  gateway_review: ['গেটওয়ের পেমেন্ট মিলিয়ে দেখতে হবে', 'Gateway payment to check'],
  phone_code: ['ফোনের কোড', 'Phone code'],
  booking_review: ['নতুন বুকিং এসেছে', 'New booking'],
  identity_review: ['NID যাচাই করতে হবে', 'NID to check'],
};
/** Steps in an application's history that are not buttons. */
export const HISTORY_STEPS: Record<string, Name> = {
  create: ['খসড়া তৈরি হয়েছে', 'Draft created'],
  visit_scheduled: ['পরিদর্শনের সময় ঠিক হয়েছে', 'Visit scheduled'],
  visit_completed: ['পরিদর্শন শেষ হয়েছে', 'Visit completed'],
  project_linked: ['প্রকল্পে যুক্ত হয়েছে', 'Linked to a project'],
  document_accepted: ['কাগজ অনুমোদিত', 'Document approved'],
  document_problem: ['কাগজে সমস্যা', 'Problem with a document'],
  document_resent: ['কাগজের নতুন ফাইল এসেছে', 'New file for a document'],
};

const PAYMENT_WORDS: Record<string, Name> = {
  awaiting_approval: ['অনুমোদনের অপেক্ষায়', 'Awaiting approval'],
  pending_verification: ['যাচাইয়ের অপেক্ষায়', 'Pending verification'],
  paid: ['পরিশোধিত', 'Paid'], verified: ['যাচাই হয়েছে', 'Verified'], rejected: ['বাতিল', 'Rejected'], refunded: ['ফেরত', 'Refunded'],
  payment: ['পেমেন্ট', 'Payment'], refund: ['ফেরত', 'Refund'], online: ['অনলাইন', 'Online'], cash: ['নগদ', 'Cash'],
};
const OUTCOMES: Record<string, Name> = {
  open: ['চলমান', 'Open'], paid: ['সফল', 'Paid'], failed: ['ব্যর্থ', 'Failed'], review: ['মিলিয়ে দেখতে হবে', 'Needs checking'],
  duplicate: ['একই বার্তা আবার', 'Repeated message'], resolved: ['মিলিয়ে দেখা হয়েছে', 'Checked'],
};
export const MODULE_NAMES: Record<string, Name> = {
  land: ['জমি', 'Land'], investment: ['বিনিয়োগ', 'Investment'], construction: ['নির্মাণ ও এস্টিমেট', 'Construction and estimates'],
  property: ['প্রপার্টি', 'Property'], reports: ['রিপোর্ট', 'Reports'],
};
export const QUEUE_NAMES: Record<string, Name> = {
  new_applications: ['নতুন আবেদন', 'New applications'], document_review: ['কাগজপত্র যাচাই', 'Document review'],
  site_visit: ['সাইট পরিদর্শন', 'Site visit'], payment_verification: ['পেমেন্ট যাচাই', 'Payment verification'],
};

/** Fixed values, by column. A "table.column" entry is used first. */
export const VALUES: Record<string, Record<string, Name>> = {
  role: ROLE_NAMES, relation: ROLE_NAMES, actors: ACTORS, guards: GUARDS, tone: TONES, type: FIELD_TYPES,
  module: MODULE_NAMES, modules: MODULE_NAMES, queue: QUEUE_NAMES, queues: QUEUE_NAMES, outcome: OUTCOMES,
  pile_type: PILE_NAMES, soil: SOIL_NAMES, season: { dry: ['শুষ্ক মৌসুম', 'Dry season'], monsoon: ['বর্ষা', 'Monsoon'] }, 'soil_lab_tests.source': SOURCE_NAMES,
  'pile_capacities.unit': UNIT_NAMES, 'pile_conclusions.unit': UNIT_NAMES,
  test_type: Object.fromEntries(Object.entries(LAB_TYPES).map(([k, v]) => [k, v.name])),
  signature_status: { unsigned: ['সই যাচাই হয়নি', 'Signature not checked'], signed: ['সই করা রিপোর্ট গৃহীত', 'Signed report accepted'] },
  category: CATEGORIES, gate: GATES, needs_gate: GATES, paid_by: PAID_BY, 'build_plans.status': BUILD_STATUS,
  duty: DUTIES, 'build_requests.status': REQUEST_STATUS, 'build_bills.status': BILL_STATUS, 'property_units.kind': UNIT_KINDS,
  'property_agreements.kind': AGREEMENT_KINDS, 'property_agreements.status': AGREEMENT_STATUS, 'property_charges.kind': CHARGE_KINDS,
  section: {
    page_text: ['শিরোনাম ও প্রধান লেখা', 'Headings and main text'], service: ['সেবা', 'Services'], step: ['কেনার ধাপ', 'Buying steps'],
    rule: ['নিয়ম', 'Rules'], faq: ['সাধারণ প্রশ্ন', 'Common questions'], login_point: ['লগইন পেজের লেখা', 'Login page points'],
  },
  'site_images.key': {
    logo: ['লোগো', 'Logo'], login_photo: ['লগইন পেজের ছবি', 'Login page photo'], home_photo: ['হোমপেজের ছবি', 'Home page photo'],
    office_photo: ['অ্যাডমিন ড্যাশবোর্ডের ছবি', 'Admin dashboard photo'],
  },
  entry_type: PAYMENT_WORDS, event: { ...INTERNAL_EVENTS, ...MESSAGE_EVENTS },
  action: HISTORY_STEPS,
  method: { ...PAYMENT_WORDS, self: ['নিজে', 'In person'], assisted: ['স্টাফের সাহায্যে', 'With staff help'] },
  review_status: { pending: ['যাচাই হয়নি', 'Not reviewed'], accepted: ['অনুমোদিত', 'Approved'], problem: ['সমস্যা আছে', 'Problem'] },
  channel: { sms: ['SMS', 'SMS'], email: ['ইমেইল', 'Email'] },
  purpose: { verify: ['ফোন যাচাই', 'Verify phone'], activate: ['অ্যাকাউন্ট চালু', 'Activate account'] },
  crew_part: { people: ['জনবল', 'People'], output: ['দৈনিক কাজ', 'Daily output'] },
  'payments.status': PAYMENT_WORDS, 'rates.status': VALUE_STATUS, 'crew_templates.status': VALUE_STATUS,
  'outbox.status': {
    queued: ['অপেক্ষায়', 'Waiting'], sending: ['পাঠানো হচ্ছে', 'Sending'], sent: ['পাঠানো হয়েছে', 'Sent'], failed: ['যায়নি', 'Failed'],
  },
  'offers.kind': { share: ['প্রকল্পের শেয়ার', 'Project shares'], land: ['জমি', 'Land'], invest: ['প্রকল্পে বিনিয়োগ', 'Project investment'] },
  'flat_requests.kind': AGREEMENT_KINDS, 'flat_requests.status': {
    requested: ['অনুমোদনের অপেক্ষায়', 'Waiting for approval'], approved: ['অনুমোদিত, চুক্তি হবে', 'Approved, agreement next'],
    rejected: ['অনুমোদিত হয়নি', 'Not approved'], cancelled: ['বাতিল', 'Cancelled'],
  },
  'offers.status': {
    draft: ['খসড়া', 'Draft'], upcoming: ['সামনে আসছে', 'Coming soon'], open: ['এখন বিক্রি হচ্ছে', 'For sale now'], closed: ['বিক্রি বন্ধ', 'Closed'],
  },
  'offer_bookings.status': {
    requested: ['অনুমোদনের অপেক্ষায়', 'Waiting for approval'], approved: ['টাকা জমা দিতে হবে', 'Payment due'],
    completed: ['পুরো টাকা পরিশোধিত', 'Fully paid'], rejected: ['অনুমোদিত হয়নি', 'Not approved'],
    cancelled: ['বাতিল', 'Cancelled'], expired: ['মেয়াদ শেষ', 'Expired'],
  },
  entry: { issued: ['মালিকানা যোগ হয়েছে', 'Ownership added'], reversed: ['মালিকানা তুলে নেওয়া হয়েছে', 'Ownership reversed'] },
  reminder: { before: ['তারিখের আগে', 'Before the due date'], overdue: ['তারিখ পার হওয়ার পরে', 'After the due date'] },
  'workflow_stages.kind': STAGE_KINDS, 'legal_documents.kind': LEGAL_KINDS,
  'files.kind': {
    application_doc: ['আবেদনের কাগজ', 'Application document'], site_photo: ['সাইটের ছবি', 'Site photo'],
    nid: ['NID-এর ছবি', 'NID image'], receipt: ['রসিদ', 'Receipt'], project_photo: ['প্রকল্পের ছবি', 'Project photo'],
    soil_report: ['মাটির রিপোর্টের ফাইল', 'Soil report file'],
    offer_photo: ['অফারের ছবি', 'Offer photo'], build_photo: ['কাজের ছবি', 'Work photo'], build_receipt: ['খরচের রসিদ', 'Cost receipt'],
    bill_doc: ['ঠিকাদারের বিলের কাগজ', 'Contractor bill document'], agreement: ['সই করা চুক্তি', 'Signed agreement'], unit_photo: ['ফ্ল্যাট বা দোকানের ছবি', 'Flat or shop photo'],
    offer_legal: ['অফারের আইনি যাচাইপত্র', 'Offer legal review'],
  },
  'estimator_inputs.kind': {
    number: ['সংখ্যা', 'Number'], integer: ['পূর্ণ সংখ্যা', 'Whole number'], choice: ['তালিকা থেকে বাছাই', 'Choose from a list'],
    yes_no: ['হ্যাঁ বা না', 'Yes or no'], text: ['লেখা', 'Text'], depths: ['গভীরতার তালিকা', 'List of depths'],
  },
};

export function findValue(table: string, column: string, value: string): Name | undefined {
  const list = VALUES[`${table}.${column}`] ?? VALUES[column];
  return list && Object.hasOwn(list, value) ? list[value] : undefined;
}

/** Short English notes written by the database, with a Bangla version. */
const SYSTEM_TEXT: Record<string, Name> = {
  dashboard: ['ড্যাশবোর্ড', 'Dashboard'],
  'viewed dashboard': ['অ্যাডমিন ড্যাশবোর্ড দেখেছেন', 'An admin viewed the dashboard'],
  'password code': ['পাসওয়ার্ড বদলানোর কোড', 'Password code'],
  'unsent message': ['না পাঠানো বার্তা', 'Unsent message'],
  'no SMS company connected': ['SMS কোম্পানি যুক্ত নেই', 'No SMS company is connected'],
  system: ['সিস্টেম', 'System'],
  '[hidden]': ['(গোপন রাখা হয়েছে)', '(hidden)'],
  'own profile': ['নিজের প্রোফাইল', 'Own profile'],
  'opened file': ['ফাইল খোলা হয়েছে', 'Opened the file'],
  'payment gateway': ['পেমেন্ট গেটওয়ের জন্য', 'For the payment gateway'],
  'phone, nid, bank': ['ফোন, NID ও ব্যাংকের তথ্য', 'Phone, NID and bank details'],
  'NID image': ['NID-এর ছবি', 'NID image'],
  phone: ['ফোন নম্বর', 'Phone number'],
  'gateway: payment failed or cancelled': ['গেটওয়ে: পেমেন্ট ব্যর্থ বা বাতিল হয়েছে', 'Gateway: the payment failed or was cancelled'],
  'the amount, currency or validation id does not match': ['টাকা, মুদ্রা বা যাচাই নম্বর মেলেনি', 'The amount, currency or validation ID does not match'],
  'this validation id was used for another payment': ['এই যাচাই নম্বর অন্য পেমেন্টে ব্যবহার হয়েছে', 'This validation ID was used for another payment'],
  'the message has no validation id': ['বার্তায় যাচাই নম্বর নেই', 'The message has no validation ID'],
  'the gateway did not confirm the payment': ['গেটওয়ে পেমেন্টটি নিশ্চিত করেনি', 'The gateway did not confirm the payment'],
  'the confirmation is for a different payment': ['নিশ্চিতকরণটি অন্য পেমেন্টের', 'The confirmation is for a different payment'],
  'the gateway marked the payment as risky': ['গেটওয়ে পেমেন্টটি ঝুঁকিপূর্ণ বলেছে', 'The gateway marked the payment as risky'],
  'the confirmation has no valid amount': ['নিশ্চিতকরণে সঠিক টাকার পরিমাণ নেই', 'The confirmation has no valid amount'],
  'unknown status': ['অজানা অবস্থা', 'Unknown status'],
  'demo gateway': ['ডেমো গেটওয়ে', 'Demo gateway'],
  demo: ['ডেমো', 'Demo'],
  'payment time is over': ['টাকা জমার সময় শেষ', 'The payment time is over'],
  'cancelled by the buyer': ['ক্রেতা নিজে বাতিল করেছেন', 'Cancelled by the buyer'],
  'booking closed': ['বুকিং বন্ধ হয়েছে', 'The booking was closed'],
};
const LATE_MONEY = /^money received for a payment with status (\w+)$/;

/** Translates text the system wrote. Text typed by people is returned as it is. */
export function systemText(text: string): Name {
  if (Object.hasOwn(SYSTEM_TEXT, text)) return SYSTEM_TEXT[text];
  const status = LATE_MONEY.exec(text)?.[1];
  if (status && PAYMENT_WORDS[status]) {
    return [`পেমেন্টের অবস্থা "${PAYMENT_WORDS[status][0]}" থাকা অবস্থায় টাকা এসেছে`, `Money arrived while the payment was "${PAYMENT_WORDS[status][1]}"`];
  }
  return [text, text];
}
