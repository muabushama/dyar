export type PermissionAction =
  | 'read'
  | 'create'
  | 'update'
  | 'delete'
  | 'approve'
  | 'export'
  | 'convert'
  | 'merge'
  | 'archive'
  | 'manage'
  | 'inspect'
  | 'receive'
  | 'issue'
  | 'transfer'
  | 'adjust'
  | 'count'
  | 'post'
  | 'reverse'
  | 'assign'
  | 'deactivate'
  | 'execute'
  | 'upload'
  | 'review'
  | 'restore'
  | 'financials'
  | 'prices'
  | 'valuation'
  | 'costs'
  | 'profits'
  | 'balances'
  | 'banks'
  | 'update_draft';

export interface PermissionDef {
  code: string;
  module: string;
  action: string;
  arName: string;
  enName: string;
  sensitive: boolean;
}

export const PERMISSION_CATALOG: PermissionDef[] = [
  { code: 'customers.read', module: 'customers', action: 'read', arName: 'عرض العملاء', enName: 'View customers', sensitive: false },
  { code: 'customers.create', module: 'customers', action: 'create', arName: 'إنشاء عميل', enName: 'Create customers', sensitive: false },
  { code: 'customers.update', module: 'customers', action: 'update', arName: 'تعديل عميل', enName: 'Update customers', sensitive: false },
  { code: 'customers.delete', module: 'customers', action: 'delete', arName: 'حذف عميل', enName: 'Delete customers', sensitive: false },
  { code: 'customers.convert', module: 'customers', action: 'convert', arName: 'تحويل عميل', enName: 'Convert customers', sensitive: false },
  { code: 'customers.export', module: 'customers', action: 'export', arName: 'تصدير العملاء', enName: 'Export customers', sensitive: false },
  { code: 'customers.merge', module: 'customers', action: 'merge', arName: 'دمج العملاء', enName: 'Merge customers', sensitive: false },
  { code: 'customers.archive', module: 'customers', action: 'archive', arName: 'أرشفة عميل', enName: 'Archive customers', sensitive: false },
  { code: 'leads.read', module: 'leads', action: 'read', arName: 'عرض العملاء المحتملين', enName: 'View leads', sensitive: false },
  { code: 'leads.create', module: 'leads', action: 'create', arName: 'إنشاء عميل محتمل', enName: 'Create leads', sensitive: false },
  { code: 'leads.update', module: 'leads', action: 'update', arName: 'تعديل عميل محتمل', enName: 'Update leads', sensitive: false },
  { code: 'leads.delete', module: 'leads', action: 'delete', arName: 'حذف عميل محتمل', enName: 'Delete leads', sensitive: false },
  { code: 'leads.archive', module: 'leads', action: 'archive', arName: 'أرشفة عميل محتمل', enName: 'Archive leads', sensitive: false },
  { code: 'leads.convert', module: 'leads', action: 'convert', arName: 'تحويل عميل محتمل', enName: 'Convert leads', sensitive: false },
  { code: 'leads.follow_up', module: 'leads', action: 'update', arName: 'متابعة العملاء المحتملين', enName: 'Lead follow-ups', sensitive: false },
  { code: 'leads.export', module: 'leads', action: 'export', arName: 'تصدير العملاء المحتملين', enName: 'Export leads', sensitive: false },
  { code: 'interactions.read', module: 'interactions', action: 'read', arName: 'عرض التفاعلات', enName: 'View interactions', sensitive: false },
  { code: 'interactions.create', module: 'interactions', action: 'create', arName: 'تسجيل تفاعل', enName: 'Create interactions', sensitive: false },
  { code: 'crm.analytics.read', module: 'crm', action: 'read', arName: 'تحليلات إدارة العملاء', enName: 'CRM analytics', sensitive: false },
  { code: 'crm.lookups.manage', module: 'crm', action: 'manage', arName: 'إدارة قوائم CRM', enName: 'Manage CRM lookups', sensitive: false },
  { code: 'advertising.read', module: 'advertising', action: 'read', arName: 'عرض الإعلانات', enName: 'View advertising', sensitive: false },
  { code: 'advertising.manage', module: 'advertising', action: 'manage', arName: 'إدارة الإعلانات', enName: 'Manage advertising', sensitive: false },
  { code: 'advertising.financials.read', module: 'advertising', action: 'financials', arName: 'عرض ماليات الإعلانات', enName: 'View advertising financials', sensitive: true },
  { code: 'advertising.financials.update', module: 'advertising', action: 'update', arName: 'تعديل ماليات الإعلانات', enName: 'Update advertising financials', sensitive: true },
  { code: 'products.read', module: 'products', action: 'read', arName: 'عرض المنتجات', enName: 'View products', sensitive: false },
  { code: 'products.create', module: 'products', action: 'create', arName: 'إنشاء منتج', enName: 'Create products', sensitive: false },
  { code: 'products.update', module: 'products', action: 'update', arName: 'تعديل منتج', enName: 'Update products', sensitive: false },
  { code: 'products.delete', module: 'products', action: 'delete', arName: 'حذف منتج', enName: 'Delete products', sensitive: false },
  { code: 'suppliers.read', module: 'suppliers', action: 'read', arName: 'عرض الموردين', enName: 'View suppliers', sensitive: false },
  { code: 'suppliers.manage', module: 'suppliers', action: 'manage', arName: 'إدارة الموردين', enName: 'Manage suppliers', sensitive: false },
  { code: 'suppliers.prices.read', module: 'suppliers', action: 'prices', arName: 'أسعار الموردين', enName: 'Supplier prices', sensitive: true },
  { code: 'procurement.read', module: 'procurement', action: 'read', arName: 'عرض المشتريات', enName: 'View procurement', sensitive: false },
  { code: 'procurement.create', module: 'procurement', action: 'create', arName: 'إنشاء مشتريات', enName: 'Create procurement', sensitive: false },
  { code: 'procurement.update', module: 'procurement', action: 'update', arName: 'تعديل مشتريات', enName: 'Update procurement', sensitive: false },
  { code: 'procurement.approve', module: 'procurement', action: 'approve', arName: 'اعتماد مشتريات', enName: 'Approve procurement', sensitive: false },
  { code: 'procurement.export', module: 'procurement', action: 'export', arName: 'تصدير المشتريات', enName: 'Export procurement', sensitive: true },
  { code: 'inventory.read', module: 'inventory', action: 'read', arName: 'عرض المخزون', enName: 'View inventory', sensitive: false },
  { code: 'inventory.receive', module: 'inventory', action: 'receive', arName: 'استلام مخزون', enName: 'Receive inventory', sensitive: false },
  { code: 'inventory.issue', module: 'inventory', action: 'issue', arName: 'صرف مخزون', enName: 'Issue inventory', sensitive: false },
  { code: 'inventory.transfer', module: 'inventory', action: 'transfer', arName: 'تحويل مخزون', enName: 'Transfer inventory', sensitive: false },
  { code: 'inventory.adjust', module: 'inventory', action: 'adjust', arName: 'تسوية مخزون', enName: 'Adjust inventory', sensitive: false },
  { code: 'inventory.count', module: 'inventory', action: 'count', arName: 'جرد مخزون', enName: 'Count inventory', sensitive: false },
  { code: 'inventory.valuation.read', module: 'inventory', action: 'valuation', arName: 'تقييم المخزون', enName: 'Inventory valuation', sensitive: true },
  { code: 'accounting.read', module: 'accounting', action: 'read', arName: 'عرض المحاسبة', enName: 'View accounting', sensitive: true },
  { code: 'accounting.create', module: 'accounting', action: 'create', arName: 'إنشاء قيد', enName: 'Create accounting', sensitive: true },
  { code: 'accounting.update_draft', module: 'accounting', action: 'update_draft', arName: 'تعديل مسودة محاسبية', enName: 'Update draft accounting', sensitive: true },
  { code: 'accounting.post', module: 'accounting', action: 'post', arName: 'ترحيل محاسبي', enName: 'Post accounting', sensitive: true },
  { code: 'accounting.reverse', module: 'accounting', action: 'reverse', arName: 'عكس قيد', enName: 'Reverse accounting', sensitive: true },
  { code: 'accounting.approve', module: 'accounting', action: 'approve', arName: 'اعتماد محاسبي', enName: 'Approve accounting', sensitive: true },
  { code: 'accounting.export', module: 'accounting', action: 'export', arName: 'تصدير محاسبي', enName: 'Export accounting', sensitive: true },
  { code: 'finance.costs.read', module: 'finance', action: 'costs', arName: 'عرض التكاليف', enName: 'View costs', sensitive: true },
  { code: 'finance.costs.update', module: 'finance', action: 'costs_update', arName: 'تعديل التكاليف', enName: 'Update costs', sensitive: true },
  { code: 'finance.profits.read', module: 'finance', action: 'profits', arName: 'عرض الأرباح', enName: 'View profits', sensitive: true },
  { code: 'finance.selling.read', module: 'finance', action: 'selling', arName: 'عرض أسعار البيع', enName: 'View selling prices', sensitive: true },
  { code: 'finance.selling.update', module: 'finance', action: 'selling_update', arName: 'تعديل أسعار البيع', enName: 'Update selling prices', sensitive: true },
  { code: 'finance.balances.read', module: 'finance', action: 'balances', arName: 'عرض الأرصدة', enName: 'View balances', sensitive: true },
  { code: 'finance.balances.update', module: 'finance', action: 'balances_update', arName: 'تعديل الأرصدة', enName: 'Update balances', sensitive: true },
  { code: 'finance.reports.read', module: 'finance', action: 'read', arName: 'التقارير المالية', enName: 'Financial reports', sensitive: true },
  { code: 'finance.reports.export', module: 'finance', action: 'export', arName: 'تصدير التقارير المالية', enName: 'Export financial reports', sensitive: true },
  { code: 'finance.banks.read', module: 'finance', action: 'banks', arName: 'عرض البنوك', enName: 'View banks', sensitive: true },
  { code: 'projects.read', module: 'projects', action: 'read', arName: 'عرض المشاريع', enName: 'View projects', sensitive: false },
  { code: 'projects.create', module: 'projects', action: 'create', arName: 'إنشاء مشروع', enName: 'Create projects', sensitive: false },
  { code: 'projects.update', module: 'projects', action: 'update', arName: 'تعديل مشروع', enName: 'Update projects', sensitive: false },
  { code: 'projects.approve', module: 'projects', action: 'approve', arName: 'اعتماد مشروع', enName: 'Approve projects', sensitive: false },
  { code: 'technical_office.read', module: 'technical_office', action: 'read', arName: 'عرض المكتب الفني', enName: 'View technical office', sensitive: false },
  { code: 'technical_office.manage', module: 'technical_office', action: 'manage', arName: 'إدارة المكتب الفني', enName: 'Manage technical office', sensitive: false },
  { code: 'drawings.upload', module: 'drawings', action: 'upload', arName: 'رفع رسومات', enName: 'Upload drawings', sensitive: false },
  { code: 'drawings.review', module: 'drawings', action: 'review', arName: 'مراجعة رسومات', enName: 'Review drawings', sensitive: false },
  { code: 'drawings.approve', module: 'drawings', action: 'approve', arName: 'اعتماد رسومات', enName: 'Approve drawings', sensitive: false },
  { code: 'surveys.schedule', module: 'surveys', action: 'create', arName: 'جدولة معاينة', enName: 'Schedule survey', sensitive: false },
  { code: 'surveys.approve', module: 'surveys', action: 'approve', arName: 'اعتماد معاينة', enName: 'Approve survey', sensitive: false },
  { code: 'surveys.complete', module: 'surveys', action: 'update', arName: 'إكمال معاينة', enName: 'Complete survey', sensitive: false },
  { code: 'boq.update', module: 'boq', action: 'update', arName: 'تعديل حصر الكميات', enName: 'Update BOQ', sensitive: false },
  { code: 'boq.approve', module: 'boq', action: 'approve', arName: 'اعتماد حصر الكميات', enName: 'Approve BOQ', sensitive: false },
  { code: 'files.read', module: 'files', action: 'read', arName: 'تنزيل ملفات فنية', enName: 'Download technical files', sensitive: false },
  { code: 'quality_control.inspect', module: 'quality_control', action: 'inspect', arName: 'فحص الجودة', enName: 'QC inspect', sensitive: false },
  { code: 'quality_control.approve', module: 'quality_control', action: 'approve', arName: 'اعتماد الجودة', enName: 'QC approve', sensitive: false },
  { code: 'quotations.read', module: 'quotations', action: 'read', arName: 'عرض عروض الأسعار', enName: 'View quotations', sensitive: false },
  { code: 'quotations.manage', module: 'quotations', action: 'manage', arName: 'إدارة عروض الأسعار', enName: 'Manage quotations', sensitive: false },
  { code: 'quotations.approve', module: 'quotations', action: 'approve', arName: 'اعتماد عروض الأسعار', enName: 'Approve quotations', sensitive: true },
  { code: 'quotations.send', module: 'quotations', action: 'send', arName: 'إرسال عروض الأسعار', enName: 'Send quotations', sensitive: false },
  { code: 'pricing.read', module: 'pricing', action: 'read', arName: 'عرض التسعير', enName: 'View pricing', sensitive: false },
  { code: 'pricing.manage', module: 'pricing', action: 'manage', arName: 'إدارة التسعير', enName: 'Manage pricing', sensitive: false },
  { code: 'pricing.approve', module: 'pricing', action: 'approve', arName: 'اعتماد التسعير', enName: 'Approve pricing', sensitive: true },
  { code: 'contracts.read', module: 'contracts', action: 'read', arName: 'عرض العقود', enName: 'View contracts', sensitive: false },
  { code: 'contracts.manage', module: 'contracts', action: 'manage', arName: 'إدارة العقود', enName: 'Manage contracts', sensitive: false },
  { code: 'contracts.approve', module: 'contracts', action: 'approve', arName: 'اعتماد العقود', enName: 'Approve contracts', sensitive: true },
  { code: 'ai.execute', module: 'ai', action: 'execute', arName: 'تشغيل الذكاء الاصطناعي', enName: 'Execute AI', sensitive: false },
  { code: 'ai.results.read', module: 'ai', action: 'read', arName: 'عرض نتائج الذكاء الاصطناعي', enName: 'Read AI results', sensitive: false },
  { code: 'ai.results.approve', module: 'ai', action: 'approve', arName: 'اعتماد نتائج الذكاء الاصطناعي', enName: 'Approve AI results', sensitive: false },
  { code: 'tasks.assign', module: 'tasks', action: 'assign', arName: 'إسناد مهام', enName: 'Assign tasks', sensitive: false },
  { code: 'tasks.update', module: 'tasks', action: 'update', arName: 'تعديل مهام', enName: 'Update tasks', sensitive: false },
  { code: 'tasks.approve', module: 'tasks', action: 'approve', arName: 'اعتماد مهام', enName: 'Approve tasks', sensitive: false },
  { code: 'reports.read', module: 'reports', action: 'read', arName: 'عرض التقارير', enName: 'View reports', sensitive: false },
  { code: 'reports.export', module: 'reports', action: 'export', arName: 'تصدير التقارير', enName: 'Export reports', sensitive: false },
  { code: 'users.read', module: 'users', action: 'read', arName: 'عرض المستخدمين', enName: 'View users', sensitive: false },
  { code: 'users.create', module: 'users', action: 'create', arName: 'إنشاء مستخدم', enName: 'Create users', sensitive: false },
  { code: 'users.update', module: 'users', action: 'update', arName: 'تعديل مستخدم', enName: 'Update users', sensitive: false },
  { code: 'users.deactivate', module: 'users', action: 'deactivate', arName: 'تعطيل مستخدم', enName: 'Deactivate users', sensitive: false },
  { code: 'roles.manage', module: 'roles', action: 'manage', arName: 'إدارة الأدوار', enName: 'Manage roles', sensitive: false },
  { code: 'permissions.manage', module: 'permissions', action: 'manage', arName: 'إدارة الصلاحيات', enName: 'Manage permissions', sensitive: false },
  { code: 'audit.read', module: 'audit', action: 'read', arName: 'عرض سجل التدقيق', enName: 'View audit log', sensitive: false },
  { code: 'backups.export', module: 'backups', action: 'export', arName: 'تصدير النسخ الاحتياطية', enName: 'Export backups', sensitive: false },
  { code: 'backups.restore', module: 'backups', action: 'restore', arName: 'استعادة النسخ الاحتياطية', enName: 'Restore backups', sensitive: false },
  { code: 'hr.read', module: 'hr', action: 'read', arName: 'عرض الموارد البشرية', enName: 'View HR', sensitive: false },
  { code: 'hr.create', module: 'hr', action: 'create', arName: 'إضافة موظف', enName: 'Create staff', sensitive: false },
  { code: 'hr.attendance', module: 'hr', action: 'update', arName: 'تسجيل الحضور', enName: 'Record attendance', sensitive: false },
  { code: 'hr.payroll.approve', module: 'hr', action: 'approve', arName: 'اعتماد الرواتب', enName: 'Approve payroll', sensitive: true },
  { code: 'overview.read', module: 'overview', action: 'read', arName: 'عرض النظرة العامة', enName: 'View overview', sensitive: false },
  { code: 'notifications.manage', module: 'notifications', action: 'manage', arName: 'إدارة الإشعارات', enName: 'Manage notifications', sensitive: false },
  { code: 'erp.state.read', module: 'erp', action: 'read', arName: 'قراءة حالة النظام التشغيلية', enName: 'Read operational state', sensitive: false },
  { code: 'approvals.decide', module: 'approvals', action: 'approve', arName: 'بتّ الاعتمادات', enName: 'Decide approvals', sensitive: false },
  { code: 'field.report', module: 'field', action: 'create', arName: 'تقارير الموقع', enName: 'Site reports', sensitive: false },
  { code: 'demo.reset', module: 'admin', action: 'delete', arName: 'إعادة ضبط البيانات التجريبية', enName: 'Reset demo data', sensitive: false },
];

export const SENSITIVE_PERMISSIONS = new Set(
  PERMISSION_CATALOG.filter((item) => item.sensitive).map((item) => item.code)
);

export const ALL_PERMISSION_CODES = PERMISSION_CATALOG.map((item) => item.code);

export const SYSTEM_ROLE_CODES = {
  root: 'system_root',
} as const;
