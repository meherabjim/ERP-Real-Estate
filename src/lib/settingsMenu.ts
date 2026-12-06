/** The sections of the settings, shown in the admin's side menu and on the settings page. */
import { Bell, Building2, Calculator, ClipboardCheck, FileText, GitBranch, HardHat, ImageIcon, Package, Receipt, Scale, ScrollText, ShoppingCart, Type, type LucideIcon } from 'lucide-react';

type Name = [string, string];
export interface Page { id: string; icon: LucideIcon; name: Name; about: Name }
export const SETTINGS_GROUPS: { name: Name; pages: Page[] }[] = [
  {
    name: ['জমির আবেদন', 'Land applications'],
    pages: [
      { id: 'workflow', icon: GitBranch, name: ['ধাপ ও নিয়ম', 'Stages and rules'], about: ['আবেদন কোন ধাপ থেকে কোথায় যাবে, আর কে তা করতে পারবেন', 'How an application moves, and who can move it'] },
      { id: 'form_fields', icon: FileText, name: ['আবেদন ফরম', 'Application form'], about: ['আবেদনের সময় যেসব তথ্য নেওয়া হয়', 'What applicants fill in'] },
      { id: 'document_types', icon: ScrollText, name: ['প্রয়োজনীয় কাগজ', 'Required documents'], about: ['যেসব কাগজ জমা দিতে হয়', 'Documents applicants upload'] },
      { id: 'checklist_items', icon: ClipboardCheck, name: ['সাইট চেকলিস্ট', 'Site checklist'], about: ['সাইট পরিদর্শনে স্টাফ যা পূরণ করেন', 'What staff fill in during a site visit'] },
    ],
  },
  {
    name: ['টাকা ও এস্টিমেট', 'Money and estimates'],
    pages: [
      { id: 'payment_items', icon: Receipt, name: ['ফি', 'Fees'], about: ['নতুন পরিমাণ শুধু পরের ফিতে লাগবে, আগে ধার্য করা ফি একই থাকবে', 'A new amount applies only to future fees. Fees already charged stay the same.'] },
      { id: 'rates', icon: Package, name: ['মালামালের দর', 'Material rates'], about: ['নতুন এস্টিমেটে এই দর বসে। বাজারদর প্রায়ই বদলায়, তাই আগে হালনাগাদ করুন।', 'New estimates use these rates. Prices change often, so update them first.'] },
      { id: 'crew_templates', icon: HardHat, name: ['শ্রমিক দল', 'Crews'], about: ['এগুলো থেকে এস্টিমেটে কাজের দিন হিসাব হয়। ঠিকাদার নিশ্চিত না করা পর্যন্ত এগুলো অনুমান।', 'Used to work out the days in an estimate. They are assumptions until the contractor confirms them.'] },
      { id: 'build_items', icon: ShoppingCart, name: ['নির্মাণের খরচের তালিকা', 'Construction items'], about: ['নির্মাণে যেসব মাল, শ্রমিক ও সেবার হিসাব রাখা হয়। ব্যবহার শুরু হলে একক বা খাত আর বদলানো যায় না।', 'Materials, labour and services used in construction. Units and categories cannot change once an item is in use.'] },
      { id: 'estimator_inputs', icon: Calculator, name: ['এস্টিমেটের ডিফল্ট', 'Estimate defaults'], about: ['নতুন এস্টিমেট এই মান দিয়ে শুরু হয়। সেভ করা এস্টিমেট বদলায় না।', 'New estimates start with these values. Saved estimates do not change.'] },
    ],
  },
  {
    name: ['ওয়েবসাইট', 'Website'],
    pages: [
      { id: 'site_content', icon: Type, name: ['ওয়েবসাইটের লেখা', 'Website text'], about: ['হোমপেজ ও লগইন পেজের লেখা, সেবা, ধাপ, নিয়ম ও প্রশ্ন। সেভ করলে সাথে সাথে বদলায়।', 'The words, services, steps, rules and questions on the home and login pages. Changes show straight away.'] },
      { id: 'site_images', icon: ImageIcon, name: ['লোগো ও ছবি', 'Logo and pictures'], about: ['লোগো এবং বড় ছবিগুলো বদলান', 'Change the logo and the large photos'] },
    ],
  },
  {
    name: ['সাধারণ', 'General'],
    pages: [
      { id: 'company_profile', icon: Building2, name: ['কোম্পানির তথ্য', 'Company details'], about: ['ওয়েবসাইটের ওপরে ও নিচে এই তথ্য দেখা যায়। ফাঁকা ঘর দেখানো হয় না।', 'Shown at the top and bottom of the website. Empty boxes are not shown.'] },
      { id: 'app_settings', icon: Bell, name: ['নিয়ম ও বার্তা', 'Rules and messages'], about: ['সাধারণ নিয়ম, আর কখন SMS বা ইমেইল যাবে', 'General rules, and when to send an SMS or email'] },
      { id: 'legal_documents', icon: Scale, name: ['আইনি লেখা', 'Legal text'], about: ['আসল ব্যবহারের আগে আইনজীবীকে দিয়ে চূড়ান্ত করান', 'Have a lawyer finalise these before real use'] },
    ],
  },
];
export const SETTINGS_PAGES = SETTINGS_GROUPS.flatMap((g) => g.pages);
