# DYAR ERP — Target Logical ERD v0.2

**Status:** DRAFT — engineering proposal, not an approved physical schema.  
**Date:** 2026-12-21  
**Baseline:** [Existing SRS](https://github.com/muabushama/dyar/blob/main/docs/SRS.md), blob `0bd21edd27d85eeda3aa42fe9769e1dd238d3d99`, and customer requirements supplied in discussion.  
**Model:** 90 entities / 214 explicit foreign keys, grouped by domain. See `DYAR-ERD-v0.2.dbml` for attributes, FK edges, and initial unique keys. Import it into dbdiagram.io or use a local DBML viewer. Do not upload actual records or secrets.

## Scope and design principles

This target covers customers/advertising, product catalog, surveys, rooms, projects, drawings, AI/OCR, supplier quotes, procurement, site inventory, contracts, stage execution, quality, workflow and financial accounting. It does not assign developer ownership. Existing implementation is a baseline, not proof that these target entities exist.

Current SRS documents Next.js + Express + Supabase PostgreSQL. Target types assume PostgreSQL; hosting/database migration is a separate decision. UUIDs are stable keys; business codes are display identifiers. Monetary values use numeric, never binary floating point. Use UTC timestamps and local Cairo display. Currency is ISO 4217 (EGP default only after approval). Decimal scales in DBML are proposals. All FK deletion policies default to restrictive until reviewed; financial and approved records are not hard-deleted. Audit timestamps require server-side generation; immutable ledger records should not have ordinary update semantics.

## 1. Overview

```mermaid
erDiagram
  CUSTOMERS ||--o{ UNITS : owns
  UNITS ||--o{ PROJECTS : has
  PROJECTS ||--o{ PROJECT_STAGES : includes
  PROJECTS ||--o{ SITE_SURVEYS : schedules
  PROJECTS ||--o{ ROOMS : contains
  ROOMS ||--o{ ROOM_REQUIREMENTS : specifies
  PROJECTS ||--o{ BOQ_VERSIONS : estimates
  BOQ_VERSIONS ||--o{ BOQ_LINES : contains
  PROJECTS ||--o{ CONTRACTS : has
  CONTRACTS ||--o{ CONTRACT_ADDENDA : extends
  PROJECT_STAGES ||--o{ PURCHASE_ORDERS : supplies
  PROJECT_STAGES ||--o{ STAGE_BUDGET_VERSIONS : budgets
  PROJECT_STAGES ||--o{ CUSTOMER_INVOICES : bills
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : receives
  STOCK_TRANSACTIONS ||--o{ STOCK_MOVEMENTS : records
  JOURNAL_ENTRIES ||--o{ JOURNAL_LINES : posts
```

Updated requirement: customers may own multiple units in future. Keep customers → units as 1:N; each unit may have zero or more projects over time (proposed for repeat work). Do not impose uniqueness on units.customer_id. Current UI may initially register one unit; the rule for simultaneous projects per unit remains TBD.

## 2. Entity groups and detailed relationship diagrams

### Identity and access

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `users` | `auth_subject`, `full_name`, `email`, `status` |
| `roles` | `code`, `name` |
| `permissions` | `code`, `description` |
| `user_roles` | `user_id`, `role_id` |
| `role_permissions` | `role_id`, `permission_id` |
| `departments` | `code`, `name` |
| `staff` | `user_id`, `department_id`, `employee_code`, `job_title`, `manager_id` |
| `project_members` | `project_id`, `user_id`, `role_id` |
| `audit_events` | `actor_user_id`, `action`, `entity_type`, `entity_id`, `request_id`, `redacted_changes`, `occurred_at` |

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : user_id
  ROLES ||--o{ USER_ROLES : role_id
  ROLES ||--o{ ROLE_PERMISSIONS : role_id
  PERMISSIONS ||--o{ ROLE_PERMISSIONS : permission_id
  USERS o|--o{ STAFF : user_id
  DEPARTMENTS ||--o{ STAFF : department_id
  STAFF o|--o{ STAFF : manager_id
  PROJECTS ||--o{ PROJECT_MEMBERS : project_id
  USERS ||--o{ PROJECT_MEMBERS : user_id
  ROLES ||--o{ PROJECT_MEMBERS : role_id
  USERS o|--o{ AUDIT_EVENTS : actor_user_id
```

### Customers and advertising

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `customers` | `code`, `full_name`, `phone`, `phone_normalized`, `email`, `customer_type` (optional segment), `status`, `first_converted_at`, `first_conversion_lead_id`, `created_by_user_id` |
| `ad_campaigns` | `name`, `platform`, `starts_on`, `ends_on`, `status` |
| `leads` | `customer_id`, `contractor_id`, `campaign_id`, `unit_id`, `assigned_user_id`, `created_by_user_id`, `contact_kind`, `contact_name`, `phone`, `status`, `source`, `captured_at`, `converted_at` |
| `customer_status_history` | `customer_id`, `lead_id`, `old_status`, `new_status`, `changed_by_user_id`, `reason`, `occurred_at` |
| `lead_status_history` | `lead_id`, `old_status`, `new_status`, `changed_by_user_id`, `reason`, `occurred_at` |
| `customer_interactions` | `customer_id`, `lead_id`, `actor_user_id`, `channel`, `notes`, `occurred_at`, `next_followup_at` |

```mermaid
erDiagram
  CUSTOMERS o|--o{ LEADS : customer_id
  CONTRACTORS o|--o{ LEADS : contractor_id
  UNITS o|--o{ LEADS : unit_id
  LEADS o|--o| CUSTOMERS : first_conversion_lead_id
  CUSTOMERS ||--o{ CUSTOMER_STATUS_HISTORY : customer_id
  LEADS o|--o{ CUSTOMER_STATUS_HISTORY : lead_id
  LEADS ||--o{ LEAD_STATUS_HISTORY : lead_id
  USERS ||--o{ CUSTOMER_STATUS_HISTORY : changed_by_user_id
  USERS ||--o{ LEAD_STATUS_HISTORY : changed_by_user_id
  USERS o|--o{ CUSTOMERS : created_by_user_id
  USERS o|--o{ LEADS : created_by_user_id
  AD_CAMPAIGNS o|--o{ LEADS : campaign_id
  USERS o|--o{ LEADS : assigned_user_id
  CUSTOMERS o|--o{ CUSTOMER_INTERACTIONS : customer_id
  LEADS o|--o{ CUSTOMER_INTERACTIONS : lead_id
  USERS ||--o{ CUSTOMER_INTERACTIONS : actor_user_id
```

### Projects, surveys and specifications

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `units` | `customer_id`, `address`, `area_name`, `unit_type`, `area_m2`, `finishing_status`, `requested_work` |
| `projects` | `code`, `unit_id`, `lead_id`, `manager_user_id`, `name`, `status`, `starts_on`, `target_end_on` |
| `project_stages` | `project_id`, `sequence_no`, `name`, `status`, `planned_start`, `planned_end` |
| `site_surveys` | `project_id`, `engineer_user_id`, `scheduled_at`, `status`, `completed_at`, `notes` |
| `survey_schedule_history` | `survey_id`, `previous_at`, `proposed_at`, `requested_by_user_id`, `request_source`, `status`, `decided_by_user_id`, `decided_at` |
| `rooms` | `project_id`, `name`, `room_type`, `area_m2` |
| `room_requirements` | `room_id`, `product_id`, `trade`, `description`, `location_detail`, `quantity`, `uom_id`, `status` |

```mermaid
erDiagram
  CUSTOMERS ||--o{ UNITS : customer_id
  UNITS ||--o{ PROJECTS : unit_id
  LEADS o|--o{ PROJECTS : lead_id
  USERS o|--o{ PROJECTS : manager_user_id
  PROJECTS ||--o{ PROJECT_STAGES : project_id
  PROJECTS ||--o{ SITE_SURVEYS : project_id
  USERS ||--o{ SITE_SURVEYS : engineer_user_id
  SITE_SURVEYS ||--o{ SURVEY_SCHEDULE_HISTORY : survey_id
  USERS ||--o{ SURVEY_SCHEDULE_HISTORY : requested_by_user_id
  USERS o|--o{ SURVEY_SCHEDULE_HISTORY : decided_by_user_id
  PROJECTS ||--o{ ROOMS : project_id
  ROOMS ||--o{ ROOM_REQUIREMENTS : room_id
  PRODUCTS o|--o{ ROOM_REQUIREMENTS : product_id
  UNITS_OF_MEASURE o|--o{ ROOM_REQUIREMENTS : uom_id
```

### Documents, drawings and AI

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `files` | `storage_key`, `original_name`, `mime_type`, `byte_size`, `uploaded_by_user_id`, `scan_status` |
| `project_documents` | `project_id`, `document_type`, `title`, `status` |
| `document_versions` | `document_id`, `file_id`, `revision_no`, `created_by_user_id`, `notes` |
| `survey_documents` | `survey_id`, `document_version_id` |
| `drawing_requests` | `project_id`, `requested_by_user_id`, `drawing_type`, `due_at`, `status` |
| `drawing_revisions` | `drawing_request_id`, `document_version_id`, `revision_no`, `status` |
| `ai_runs` | `project_id`, `initiated_by_user_id`, `task_type`, `model_name`, `status`, `input_fingerprint`, `output_summary`, `error_summary`, `finished_at` |
| `ai_run_inputs` | `ai_run_id`, `document_version_id` |
| `boq_versions` | `project_id`, `stage_id`, `version_no`, `source_ai_run_id`, `status`, `approved_by_user_id`, `approved_at` |
| `boq_lines` | `boq_version_id`, `room_requirement_id`, `product_id`, `description`, `uom_id`, `quantity`, `confidence`, `measurement_basis` |

```mermaid
erDiagram
  USERS o|--o{ FILES : uploaded_by_user_id
  PROJECTS ||--o{ PROJECT_DOCUMENTS : project_id
  PROJECT_DOCUMENTS ||--o{ DOCUMENT_VERSIONS : document_id
  FILES ||--o{ DOCUMENT_VERSIONS : file_id
  USERS o|--o{ DOCUMENT_VERSIONS : created_by_user_id
  SITE_SURVEYS ||--o{ SURVEY_DOCUMENTS : survey_id
  DOCUMENT_VERSIONS ||--o{ SURVEY_DOCUMENTS : document_version_id
  PROJECTS ||--o{ DRAWING_REQUESTS : project_id
  USERS ||--o{ DRAWING_REQUESTS : requested_by_user_id
  DRAWING_REQUESTS ||--o{ DRAWING_REVISIONS : drawing_request_id
  DOCUMENT_VERSIONS ||--o{ DRAWING_REVISIONS : document_version_id
  PROJECTS o|--o{ AI_RUNS : project_id
  USERS o|--o{ AI_RUNS : initiated_by_user_id
  AI_RUNS ||--o{ AI_RUN_INPUTS : ai_run_id
  DOCUMENT_VERSIONS ||--o{ AI_RUN_INPUTS : document_version_id
  PROJECTS ||--o{ BOQ_VERSIONS : project_id
  PROJECT_STAGES o|--o{ BOQ_VERSIONS : stage_id
  AI_RUNS o|--o{ BOQ_VERSIONS : source_ai_run_id
  USERS o|--o{ BOQ_VERSIONS : approved_by_user_id
  BOQ_VERSIONS ||--o{ BOQ_LINES : boq_version_id
  ROOM_REQUIREMENTS o|--o{ BOQ_LINES : room_requirement_id
  PRODUCTS o|--o{ BOQ_LINES : product_id
  UNITS_OF_MEASURE ||--o{ BOQ_LINES : uom_id
```

### Catalog and procurement

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `product_categories` | `parent_id`, `name` |
| `units_of_measure` | `code`, `name` |
| `products` | `sku`, `category_id`, `base_uom_id`, `name`, `brand`, `specifications`, `status` |
| `product_files` | `product_id`, `file_id` |
| `suppliers` | `code`, `name`, `phone`, `email`, `status` |
| `supplier_products` | `supplier_id`, `product_id`, `supplier_sku` |
| `material_requests` | `stage_id`, `requested_by_user_id`, `status`, `needed_on` |
| `material_request_lines` | `request_id`, `boq_line_id`, `product_id`, `uom_id`, `quantity` |
| `rfqs` | `project_id`, `stage_id`, `status`, `due_at` |
| `rfq_lines` | `rfq_id`, `material_request_line_id`, `product_id`, `uom_id`, `quantity` |
| `rfq_suppliers` | `rfq_id`, `supplier_id`, `sent_at`, `status` |
| `supplier_quotes` | `rfq_supplier_id`, `revision_no`, `source_file_id`, `source_ai_run_id`, `currency`, `valid_until`, `status` |
| `supplier_quote_lines` | `quote_id`, `rfq_line_id`, `quantity`, `unit_price`, `tax_amount`, `delivery_days` |
| `quote_awards` | `supplier_quote_line_id`, `quantity`, `decided_by_user_id`, `reason`, `decided_at` |
| `purchase_orders` | `code`, `supplier_id`, `stage_id`, `delivery_location_id`, `currency`, `status`, `ordered_on` |
| `purchase_order_lines` | `purchase_order_id`, `award_id`, `product_id`, `uom_id`, `quantity`, `unit_price`, `tax_amount` |
| `goods_receipts` | `code`, `purchase_order_id`, `location_id`, `received_by_user_id`, `received_at`, `status` |
| `goods_receipt_lines` | `receipt_id`, `po_line_id`, `accepted_quantity`, `rejected_quantity` |

```mermaid
erDiagram
  PRODUCT_CATEGORIES o|--o{ PRODUCT_CATEGORIES : parent_id
  PRODUCT_CATEGORIES ||--o{ PRODUCTS : category_id
  UNITS_OF_MEASURE ||--o{ PRODUCTS : base_uom_id
  PRODUCTS ||--o{ PRODUCT_FILES : product_id
  FILES ||--o{ PRODUCT_FILES : file_id
  SUPPLIERS ||--o{ SUPPLIER_PRODUCTS : supplier_id
  PRODUCTS ||--o{ SUPPLIER_PRODUCTS : product_id
  PROJECT_STAGES ||--o{ MATERIAL_REQUESTS : stage_id
  USERS ||--o{ MATERIAL_REQUESTS : requested_by_user_id
  MATERIAL_REQUESTS ||--o{ MATERIAL_REQUEST_LINES : request_id
  BOQ_LINES o|--o{ MATERIAL_REQUEST_LINES : boq_line_id
  PRODUCTS ||--o{ MATERIAL_REQUEST_LINES : product_id
  UNITS_OF_MEASURE ||--o{ MATERIAL_REQUEST_LINES : uom_id
  PROJECTS ||--o{ RFQS : project_id
  PROJECT_STAGES o|--o{ RFQS : stage_id
  RFQS ||--o{ RFQ_LINES : rfq_id
  MATERIAL_REQUEST_LINES o|--o{ RFQ_LINES : material_request_line_id
  PRODUCTS ||--o{ RFQ_LINES : product_id
  UNITS_OF_MEASURE ||--o{ RFQ_LINES : uom_id
  RFQS ||--o{ RFQ_SUPPLIERS : rfq_id
  SUPPLIERS ||--o{ RFQ_SUPPLIERS : supplier_id
  RFQ_SUPPLIERS ||--o{ SUPPLIER_QUOTES : rfq_supplier_id
  FILES o|--o{ SUPPLIER_QUOTES : source_file_id
  AI_RUNS o|--o{ SUPPLIER_QUOTES : source_ai_run_id
  SUPPLIER_QUOTES ||--o{ SUPPLIER_QUOTE_LINES : quote_id
  RFQ_LINES ||--o{ SUPPLIER_QUOTE_LINES : rfq_line_id
  SUPPLIER_QUOTE_LINES ||--o{ QUOTE_AWARDS : supplier_quote_line_id
  USERS ||--o{ QUOTE_AWARDS : decided_by_user_id
  SUPPLIERS ||--o{ PURCHASE_ORDERS : supplier_id
  PROJECT_STAGES o|--o{ PURCHASE_ORDERS : stage_id
  STOCK_LOCATIONS ||--o{ PURCHASE_ORDERS : delivery_location_id
  PURCHASE_ORDERS ||--o{ PURCHASE_ORDER_LINES : purchase_order_id
  QUOTE_AWARDS o|--o{ PURCHASE_ORDER_LINES : award_id
  PRODUCTS ||--o{ PURCHASE_ORDER_LINES : product_id
  UNITS_OF_MEASURE ||--o{ PURCHASE_ORDER_LINES : uom_id
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : purchase_order_id
  STOCK_LOCATIONS ||--o{ GOODS_RECEIPTS : location_id
  USERS ||--o{ GOODS_RECEIPTS : received_by_user_id
  GOODS_RECEIPTS ||--o{ GOODS_RECEIPT_LINES : receipt_id
  PURCHASE_ORDER_LINES ||--o{ GOODS_RECEIPT_LINES : po_line_id
```

### Inventory and site materials

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `stock_locations` | `code`, `project_id`, `name`, `location_type`, `address`, `area_name`, `status` |
| `stock_transactions` | `code`, `transaction_type`, `stage_id`, `receipt_id`, `reversal_of_id`, `posted_by_user_id`, `posted_at`, `status`, `idempotency_key` |
| `stock_movements` | `transaction_id`, `receipt_line_id`, `product_id`, `from_location_id`, `to_location_id`, `quantity_base` |
| `stock_counts` | `location_id`, `counted_by_user_id`, `counted_at`, `status` |
| `stock_count_lines` | `count_id`, `product_id`, `expected_quantity`, `counted_quantity`, `adjustment_transaction_id` |

```mermaid
erDiagram
  PROJECTS o|--o{ STOCK_LOCATIONS : project_id
  PROJECT_STAGES o|--o{ STOCK_TRANSACTIONS : stage_id
  GOODS_RECEIPTS o|--o{ STOCK_TRANSACTIONS : receipt_id
  STOCK_TRANSACTIONS o|--o{ STOCK_TRANSACTIONS : reversal_of_id
  USERS o|--o{ STOCK_TRANSACTIONS : posted_by_user_id
  STOCK_TRANSACTIONS ||--o{ STOCK_MOVEMENTS : transaction_id
  GOODS_RECEIPT_LINES o|--o{ STOCK_MOVEMENTS : receipt_line_id
  PRODUCTS ||--o{ STOCK_MOVEMENTS : product_id
  STOCK_LOCATIONS o|--o{ STOCK_MOVEMENTS : from_location_id
  STOCK_LOCATIONS o|--o{ STOCK_MOVEMENTS : to_location_id
  STOCK_LOCATIONS ||--o{ STOCK_COUNTS : location_id
  USERS ||--o{ STOCK_COUNTS : counted_by_user_id
  STOCK_COUNTS ||--o{ STOCK_COUNT_LINES : count_id
  PRODUCTS ||--o{ STOCK_COUNT_LINES : product_id
  STOCK_TRANSACTIONS o|--o{ STOCK_COUNT_LINES : adjustment_transaction_id
```

### Customer quotes and contracts

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `customer_quotes` | `project_id`, `stage_id`, `boq_version_id`, `quote_code`, `revision_no`, `currency`, `status`, `valid_until`, `approved_by_user_id`, `sent_document_version_id` |
| `customer_quote_lines` | `quote_id`, `boq_line_id`, `description`, `quantity`, `uom_id`, `unit_price`, `tax_amount` |
| `customer_communications` | `customer_id`, `project_id`, `quote_id`, `channel`, `direction`, `external_message_id`, `evidence_file_id`, `recorded_by_user_id`, `occurred_at`, `summary` |
| `customer_quote_decisions` | `quote_id`, `communication_id`, `decision`, `recorded_by_user_id`, `source_ai_run_id`, `decided_at`, `notes` |
| `contracts` | `code`, `project_id`, `accepted_quote_id`, `currency`, `status`, `signed_document_version_id`, `signed_on` |
| `contract_addenda` | `contract_id`, `stage_id`, `addendum_no`, `accepted_quote_id`, `signed_document_version_id`, `status`, `reason` |
| `contract_lines` | `contract_id`, `addendum_id`, `stage_id`, `description`, `quantity`, `unit_price`, `tax_amount` |

```mermaid
erDiagram
  PROJECTS ||--o{ CUSTOMER_QUOTES : project_id
  PROJECT_STAGES o|--o{ CUSTOMER_QUOTES : stage_id
  BOQ_VERSIONS o|--o{ CUSTOMER_QUOTES : boq_version_id
  USERS o|--o{ CUSTOMER_QUOTES : approved_by_user_id
  DOCUMENT_VERSIONS o|--o{ CUSTOMER_QUOTES : sent_document_version_id
  CUSTOMER_QUOTES ||--o{ CUSTOMER_QUOTE_LINES : quote_id
  BOQ_LINES o|--o{ CUSTOMER_QUOTE_LINES : boq_line_id
  UNITS_OF_MEASURE o|--o{ CUSTOMER_QUOTE_LINES : uom_id
  CUSTOMERS ||--o{ CUSTOMER_COMMUNICATIONS : customer_id
  PROJECTS o|--o{ CUSTOMER_COMMUNICATIONS : project_id
  CUSTOMER_QUOTES o|--o{ CUSTOMER_COMMUNICATIONS : quote_id
  FILES o|--o{ CUSTOMER_COMMUNICATIONS : evidence_file_id
  USERS o|--o{ CUSTOMER_COMMUNICATIONS : recorded_by_user_id
  CUSTOMER_QUOTES ||--o{ CUSTOMER_QUOTE_DECISIONS : quote_id
  CUSTOMER_COMMUNICATIONS ||--o{ CUSTOMER_QUOTE_DECISIONS : communication_id
  USERS o|--o{ CUSTOMER_QUOTE_DECISIONS : recorded_by_user_id
  AI_RUNS o|--o{ CUSTOMER_QUOTE_DECISIONS : source_ai_run_id
  PROJECTS ||--o{ CONTRACTS : project_id
  CUSTOMER_QUOTES o|--o{ CONTRACTS : accepted_quote_id
  DOCUMENT_VERSIONS o|--o{ CONTRACTS : signed_document_version_id
  CONTRACTS ||--o{ CONTRACT_ADDENDA : contract_id
  PROJECT_STAGES o|--o{ CONTRACT_ADDENDA : stage_id
  CUSTOMER_QUOTES o|--o{ CONTRACT_ADDENDA : accepted_quote_id
  DOCUMENT_VERSIONS o|--o{ CONTRACT_ADDENDA : signed_document_version_id
  CONTRACTS ||--o{ CONTRACT_LINES : contract_id
  CONTRACT_ADDENDA o|--o{ CONTRACT_LINES : addendum_id
  PROJECT_STAGES o|--o{ CONTRACT_LINES : stage_id
```

### Execution, workflow and quality

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `contractors` | `code`, `name`, `trade`, `phone`, `status` |
| `work_orders` | `stage_id`, `contractor_id`, `scope`, `status`, `due_at` |
| `daily_site_reports` | `stage_id`, `reported_by_user_id`, `report_date`, `notes` |
| `inspection_requests` | `stage_id`, `work_order_id`, `inspector_user_id`, `status`, `requested_at`, `findings` |
| `inspection_checklist_items` | `inspection_id`, `description`, `result`, `notes` |
| `snags` | `inspection_id`, `stage_id`, `description`, `status`, `due_at` |
| `stage_handovers` | `stage_id`, `revision_no`, `status`, `document_version_id`, `handed_over_at` |
| `workflow_cases` | `project_id`, `subject_type`, `subject_id`, `subject_revision`, `status` |
| `workflow_steps` | `case_id`, `sequence_no`, `required_role_id`, `assigned_user_id`, `status`, `due_at` |
| `approval_decisions` | `step_id`, `actor_user_id`, `decision`, `notes`, `decided_at` |
| `tasks` | `project_id`, `stage_id`, `assigned_by_user_id`, `assignee_user_id`, `assignee_role_id`, `title`, `status`, `due_at`, `completed_at` |
| `notifications` | `recipient_user_id`, `task_id`, `workflow_case_id`, `message`, `read_at` |

```mermaid
erDiagram
  PROJECT_STAGES ||--o{ WORK_ORDERS : stage_id
  CONTRACTORS ||--o{ WORK_ORDERS : contractor_id
  PROJECT_STAGES ||--o{ DAILY_SITE_REPORTS : stage_id
  USERS ||--o{ DAILY_SITE_REPORTS : reported_by_user_id
  PROJECT_STAGES ||--o{ INSPECTION_REQUESTS : stage_id
  WORK_ORDERS o|--o{ INSPECTION_REQUESTS : work_order_id
  USERS o|--o{ INSPECTION_REQUESTS : inspector_user_id
  INSPECTION_REQUESTS ||--o{ INSPECTION_CHECKLIST_ITEMS : inspection_id
  INSPECTION_REQUESTS o|--o{ SNAGS : inspection_id
  PROJECT_STAGES ||--o{ SNAGS : stage_id
  PROJECT_STAGES ||--o{ STAGE_HANDOVERS : stage_id
  DOCUMENT_VERSIONS o|--o{ STAGE_HANDOVERS : document_version_id
  PROJECTS o|--o{ WORKFLOW_CASES : project_id
  WORKFLOW_CASES ||--o{ WORKFLOW_STEPS : case_id
  ROLES ||--o{ WORKFLOW_STEPS : required_role_id
  USERS o|--o{ WORKFLOW_STEPS : assigned_user_id
  WORKFLOW_STEPS ||--o{ APPROVAL_DECISIONS : step_id
  USERS ||--o{ APPROVAL_DECISIONS : actor_user_id
  PROJECTS o|--o{ TASKS : project_id
  PROJECT_STAGES o|--o{ TASKS : stage_id
  USERS ||--o{ TASKS : assigned_by_user_id
  USERS o|--o{ TASKS : assignee_user_id
  ROLES o|--o{ TASKS : assignee_role_id
  USERS ||--o{ NOTIFICATIONS : recipient_user_id
  TASKS o|--o{ NOTIFICATIONS : task_id
  WORKFLOW_CASES o|--o{ NOTIFICATIONS : workflow_case_id
```

### Finance and accounting (restricted)

| Entity | Principal fields (in addition to ID and timestamps) |
|---|---|
| `accounts` | `code`, `parent_id`, `name`, `account_type`, `status` |
| `fiscal_periods` | `starts_on`, `ends_on`, `status` |
| `stage_budget_versions` | `stage_id`, `revision_no`, `currency`, `estimated_cost`, `approved_customer_amount`, `approved_by_user_id`, `status` |
| `stage_cost_adjustments` | `source_stage_id`, `target_stage_id`, `source_budget_id`, `amount`, `currency`, `reason`, `status`, `approved_by_user_id`, `idempotency_key` |
| `customer_invoices` | `code`, `stage_id`, `contract_id`, `addendum_id`, `currency`, `status`, `issued_on`, `due_on` |
| `customer_invoice_lines` | `invoice_id`, `contract_line_id`, `description`, `quantity`, `unit_price`, `tax_amount` |
| `supplier_invoices` | `supplier_id`, `invoice_number`, `currency`, `status`, `issued_on`, `due_on` |
| `supplier_invoice_lines` | `invoice_id`, `po_line_id`, `receipt_line_id`, `description`, `quantity`, `unit_price`, `tax_amount` |
| `contractor_claims` | `work_order_id`, `currency`, `amount`, `status`, `approved_by_user_id` |
| `expenses` | `stage_id`, `campaign_id`, `description`, `currency`, `amount`, `status`, `incurred_on`, `source_file_id` |
| `financial_accounts` | `gl_account_id`, `name`, `account_kind`, `currency`, `status` |
| `payments` | `code`, `financial_account_id`, `customer_id`, `supplier_id`, `contractor_id`, `direction`, `currency`, `amount`, `status`, `paid_at`, `idempotency_key` |
| `payment_allocations` | `payment_id`, `customer_invoice_id`, `supplier_invoice_id`, `contractor_claim_id`, `expense_id`, `amount` |
| `journal_entries` | `code`, `period_id`, `entry_date`, `currency`, `status`, `source_type`, `source_id`, `reversal_of_id`, `posted_by_user_id`, `posted_at`, `idempotency_key` |
| `journal_lines` | `entry_id`, `account_id`, `stage_id`, `customer_id`, `supplier_id`, `contractor_id`, `debit`, `credit` |
| `stock_valuations` | `stock_movement_id`, `journal_entry_id`, `currency`, `value`, `valuation_method` |

```mermaid
erDiagram
  ACCOUNTS o|--o{ ACCOUNTS : parent_id
  PROJECT_STAGES ||--o{ STAGE_BUDGET_VERSIONS : stage_id
  USERS o|--o{ STAGE_BUDGET_VERSIONS : approved_by_user_id
  PROJECT_STAGES ||--o{ STAGE_COST_ADJUSTMENTS : source_stage_id
  PROJECT_STAGES o|--o{ STAGE_COST_ADJUSTMENTS : target_stage_id
  STAGE_BUDGET_VERSIONS ||--o{ STAGE_COST_ADJUSTMENTS : source_budget_id
  USERS o|--o{ STAGE_COST_ADJUSTMENTS : approved_by_user_id
  PROJECT_STAGES ||--o{ CUSTOMER_INVOICES : stage_id
  CONTRACTS ||--o{ CUSTOMER_INVOICES : contract_id
  CONTRACT_ADDENDA o|--o{ CUSTOMER_INVOICES : addendum_id
  CUSTOMER_INVOICES ||--o{ CUSTOMER_INVOICE_LINES : invoice_id
  CONTRACT_LINES o|--o{ CUSTOMER_INVOICE_LINES : contract_line_id
  SUPPLIERS ||--o{ SUPPLIER_INVOICES : supplier_id
  SUPPLIER_INVOICES ||--o{ SUPPLIER_INVOICE_LINES : invoice_id
  PURCHASE_ORDER_LINES o|--o{ SUPPLIER_INVOICE_LINES : po_line_id
  GOODS_RECEIPT_LINES o|--o{ SUPPLIER_INVOICE_LINES : receipt_line_id
  WORK_ORDERS ||--o{ CONTRACTOR_CLAIMS : work_order_id
  USERS o|--o{ CONTRACTOR_CLAIMS : approved_by_user_id
  PROJECT_STAGES o|--o{ EXPENSES : stage_id
  AD_CAMPAIGNS o|--o{ EXPENSES : campaign_id
  FILES o|--o{ EXPENSES : source_file_id
  ACCOUNTS ||--o{ FINANCIAL_ACCOUNTS : gl_account_id
  FINANCIAL_ACCOUNTS ||--o{ PAYMENTS : financial_account_id
  CUSTOMERS o|--o{ PAYMENTS : customer_id
  SUPPLIERS o|--o{ PAYMENTS : supplier_id
  CONTRACTORS o|--o{ PAYMENTS : contractor_id
  PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : payment_id
  CUSTOMER_INVOICES o|--o{ PAYMENT_ALLOCATIONS : customer_invoice_id
  SUPPLIER_INVOICES o|--o{ PAYMENT_ALLOCATIONS : supplier_invoice_id
  CONTRACTOR_CLAIMS o|--o{ PAYMENT_ALLOCATIONS : contractor_claim_id
  EXPENSES o|--o{ PAYMENT_ALLOCATIONS : expense_id
  FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : period_id
  JOURNAL_ENTRIES o|--o{ JOURNAL_ENTRIES : reversal_of_id
  USERS o|--o{ JOURNAL_ENTRIES : posted_by_user_id
  JOURNAL_ENTRIES ||--o{ JOURNAL_LINES : entry_id
  ACCOUNTS ||--o{ JOURNAL_LINES : account_id
  PROJECT_STAGES o|--o{ JOURNAL_LINES : stage_id
  CUSTOMERS o|--o{ JOURNAL_LINES : customer_id
  SUPPLIERS o|--o{ JOURNAL_LINES : supplier_id
  CONTRACTORS o|--o{ JOURNAL_LINES : contractor_id
  STOCK_MOVEMENTS ||--o{ STOCK_VALUATIONS : stock_movement_id
  JOURNAL_ENTRIES o|--o{ STOCK_VALUATIONS : journal_entry_id
```

## 3. Required business constraints (not fully encoded by DBML)

- **Identity/access:** real authenticated user sessions and server-side action/record checks. Financial details must not be exposed to general users by API payloads, exports, notifications, AI output, logs, or reports. Financial access for the manager is confirmed; accountant, procurement, main-account and delegated access are TBD. Database permissions/RLS strategy must be reviewed; never rely on hiding a menu. Audit actors and service identities separately when needed.
- **Customer/ads:** maintain one canonical customer from intake; leads are separate inquiries. A customer lead references a customer; a contractor inquiry references a contractor (classification/workflow remains TBD); enforce exactly one reference consistent with contact_kind. A unit on a lead must belong to that customer. Store campaign attribution on each lead; at first actual conversion freeze the credited lead and timestamp, or leave the lead null for direct registration. The credited lead must belong to the same customer and qualify as converted. Update status, history and first conversion atomically; no overwriting first conversion on reactivation. Keep lead and customer status histories append-only. Normalize phones for duplicate suggestions, do not blindly merge or enforce unique household phone. At least one customer or lead for an interaction; link a converted lead to the same customer as the unit. Campaign spend comes from authorized finance expenses. Attribution window and status transition permissions TBD.
- **Surveys:** schedule revisions retain original/requested times and approval evidence. An engineer or recorded customer request may initiate a change; final authorization rules TBD. Store photos/plans as versioned documents, not database blobs or public direct paths. Document storage must survive deployment and use authenticated access.
- **Rooms/BOQ:** room, stage, drawing, survey and document references must belong to the same project. AI quantities are drafts, with measurement basis, uncertainty and review; no invisible assumptions on scale or hidden services. A new BOQ revision never overwrites an approved one. Unmatched products are reviewed, not silently invented.
- **Catalog:** no fixed selling or purchase price in products. Store supplier prices in versioned quote lines and freeze agreed values in PO/customer quote/contract lines. Use positive quantities, explicit units and controlled conversions; conversions other than base units require a future approved conversion table/policy. Supplier award can consider quality, availability, terms and price; not necessarily the lowest price. Partial awards must not exceed requested quantity; accepted quantities require approved validation.
- **Procurement:** RFQ invitations identify supplier; quote lines must belong to invited RFQ; award, PO and receipt lines must match supplier/product/uom. Preserve historical prices; allow partial receipt and reject over-receipt unless explicitly authorized. Invoice lines may reference receipts or PO lines; do not bill the same receipt quantity twice. Supplier returns use a posted stock transaction and credit/adjustment document under an approved policy; the detailed return document schema is TBD.
- **Inventory:** site is a stock location, not an automatic expense. Receipt increases physical stock, consumption issues stock to a stage, leftovers transfer site → warehouse after project completion. A stock movement has at least one location, and source/destination must differ; outside-world endpoints may be null (receipt, consumption, approved loss). Use immutable posted movements, reversal transactions, atomic validation, concurrency-safe balance checks and idempotency. Stock on hand is the net of posted movements in base units, never a separately editable product field. Negative stock, ownership of returned materials, waste, valuation and accounting timing require approval. Stock valuations are finance-only.
- **Contracts/quotes:** a sent or approved quotation is immutable; revisions are new records. Approval evidence must refer to the exact quote revision and authenticated/validated sender; ambiguous email replies go to manual review. Customer phone approval records evidence/notes and the authorized QC actor. Contracts/addenda use versioned documents and approved lines; addenda do not overwrite original amounts. Contract lines must reference an addendum belonging to the same contract. The executive manager approves pricing/margin; margin formula TBD. No AI can approve its own proposed commercial or financial decision without the authorized workflow.
- **Execution:** stage order is unique within each project. Stage approval and payment gate are server-side; no stage begins before verified required payment unless approved policy defines an exception. QC/executive approvals refer to exact handover revision. External workers are contractors, not employee payroll entries. Contractor rate/payment detail remains TBD.
- **Workflow:** `workflow_cases.subject_type + subject_id` and `journal_entries.source_type + source_id` are intentional polymorphic references, not physical FKs. Enforce a restricted type registry, existence and project consistency at server level (or replace with typed link tables before implementation). Workflow decisions are append-only; a changed revision requires renewed approval. A task must target a role or a user; exact routing rules TBD. Deadline notifications never include unauthorized financial data.
- **Finance:** all money is private. Balanced double-entry posting is proposed pending accountant approval. Each journal line has exactly one positive debit or credit; per-entry debit total equals credit total; enforce in transactional posting, not only application UI. Posted entries cannot be edited/deleted; reverse and repost. Each payment allocation references exactly one receivable/payable/expense; enforce consistent currency, counterparty, sum allocations <= payment and available balance. Unallocated payments may represent advances. Avoid double counting expense recognition and cash disbursement; approved finance posting rules define source-specific journal events and idempotency. The `source_type/source_id` reference can cover invoices, stock, claims, adjustments, payments etc.; use unique posting event keys. Taxes, fiscal calendar, recognition, exchange rates, reconciliation and credit notes need accountant review. Bank integration is not defined.
- **Stage cost carry-forward:** retain original approved budget, actual cost derived from authorized journal postings (not a second editable amount), customer payment and settlement adjustment as distinct concepts. EGP 200,000 planned and EGP 250,000 actual means EGP 50,000 proposed carry to the next stage; record the approved adjustment once, keep the original actual cost in the source stage, and never post the same cost twice. Whether excess is contractually billable, approvals, savings and final-stage settlement remain TBD. A null target stage is a pending final settlement, not a permission to post. Stage gating uses collected/allocated verified amounts, not estimated costs.
- **Cross-project consistency:** where two FKs could reference different projects, enforce composite constraints or transaction-level checks before production. FK existence alone does not guarantee consistent project/customer ownership. DBML's optional fields and unique keys are a starting point, not complete validation.

## 4. Current schema transition (based on SRS; not an inspection of live DB)

| Existing name | Target treatment |
|---|---|
| app_accounts | Map to users, roles and permission links; migrate secure authentication; never reuse shared browser key as user auth. |
| leads / lead_follow_ups | Retain IDs where feasible; introduce customers and customer_interactions; verify mappings. |
| projects | Preserve stable IDs; add unit/customer links and stages; replace hardcoded financial/percentage defaults. |
| drawing_requests | Extend with project FK, versions and document links; reconcile current lead association. |
| material_requests | Add request lines, stage references and procurement lifecycle. |
| inspection_requests, snags, daily_site_reports, tasks | Backfill real project/stage FKs from verified mappings; ambiguous text matches require review. |
| staff, notifications | Migrate into identity and workflow model. Attendance/payroll detail not redesigned here; preserve existing data and clarify requirements. |
| approvals | Split into typed workflow decisions or contract addenda based on actual semantics; no automatic finance posting. |
| id_counters | Keep or replace by reviewed sequence/code-generation strategy; never reset production IDs. |

Use additive migrations in development, backfill and verify counts, resolve ambiguous rows, introduce constraints, update APIs, run regression/permission tests, then retire old fields only after approval. No destructive reset or production migration is authorized by this file.

## 5. Implementation order

1. Review cardinalities and existing DDL; agree database platform; local/staging environments, auth, roles and document storage.
2. Customers/leads/campaigns; units/projects/stages; catalog/UOM/suppliers; shared IDs and project access.
3. Surveys, rooms, file versions, BOQ/AI and workflow cases; define approval state machines and exact integration contracts.
4. RFQ, supplier quote comparison, PO, site receipt, stock transfers/consumption, customer quote/contracts/addenda.
5. Finance in collaboration with accountant: chart, journals, invoices, payments, cost allocation, stage budgets and adjustments. Until financial rules are approved, use draft estimates only; do not expose or post real balances.
6. Execution, QC, stage handover, reports, migration reconciliation and full end-to-end tests.

## 6. Open decisions / deferred detailed models

- Multiple units per customer are supported for future use. Confirm repeated/simultaneous projects per unit and whether multiple units should be enabled in the initial UI. Survey/design charges remain TBD.
- Exact manager account, accountant, procurement and main-account rights; role assignment levels and approval delegation.
- Approval owner for AI BOQ, quantity tolerances, human review, model/provider and document OCR strategy.
- Payment gate, carry-forward authorization, final-stage/under-budget handling and treatment of contractual additions.
- Inventory valuation, returned material ownership, units conversion, batches/serials if needed, purchase return and credit-note detail.
- Contractor settlement, payroll/attendance scope, chart of accounts, tax, invoice compliance, financial reports and bank integrations.
- Advertising platform integrations, precise attribution window and contractor lead workflow, customer segmentation taxonomy, approved KPI definitions and report freshness, automatic mail delivery/inbound verification, client portal (not assumed), and 3ds Max integration depth.
- Persistent file store, quotas/retention, file scanning and backup/recovery. Email provider message delivery/outbox and retry design to be added after selection.
- Final SQL DDL, indexes, status enums, constraints, triggers/RLS, transaction boundaries and migration scripts are deliberately not included. This is a target logical ERD and must be reviewed against actual schema before implementation.


## 7. v0.2 — analytics and reporting requirements

Confirmed: detailed statistics across the system, campaign and lead conversion tracking, future multiple units per customer, two existing warehouses in October and El Tagamoa. Use location records, not hardcoded columns or separate stock tables.

### Warehouse master data (proposed seed codes; no live inserts)

| code | name | location_type | area_name | project_id |
|---|---|---|---|---|
| WH-OCT | October warehouse | warehouse | 6th of October | null |
| WH-TAG | El Tagamoa warehouse | warehouse | El Tagamoa | null |

Exact addresses and initial stock counts are unknown. Each project site has its own stock_location when needed. Transfers are one atomic movement with both location references. Physical quantity is derived from posted movements. Financial valuation is restricted to authorized management. Report by warehouse, site, product/category, period and transaction type; never assume a site location is a company warehouse.

### Logical reporting views (proposed, not additional physical tables)

| View / grain | Measures | Dimensions / filters |
|---|---|---|
| Lead funnel / one lead | Leads received, converted leads, non-converted, open, conversion duration | captured/converted date, campaign, source, platform, assigned user, contact kind, status, linked unit type/area/finishing |
| Customer acquisition / one customer | Distinct new actual customers, first conversion date, potential and not converted counts, reactivations separate | credited lead campaign, customer status, segment if defined, location and unit attributes |
| Campaign performance / campaign and cohort | Lead conversion rate, new actual customers, approved campaign spend, CAC | campaign, platform, acquisition period, conversion cutoff; financial measures restricted |
| Projects and stages / project or stage | Counts by state, delays, completion/approval cycle times, handovers | project, customer, stage, manager, dates |
| Catalog and procurement / product, PO or quote line | RFQ coverage, supplier offers, delivery lead time, partial receipt and overdue PO quantities | supplier, category, product, project, site, time |
| Inventory / product and location | On-hand quantity, receipts, issues, transfers, returns, count discrepancies | location, product, category, period, transaction type |
| Accounting / posted journal or approved document | Actual cost, collections, receivables/payables, profit, budgets and approved carry-forward | period, project, stage, account, customer, supplier, contractor; manager-only unless explicitly approved |
| Workflow and quality / task, inspection or approval | Assigned/completed tasks, overdue tasks, approval/rejection rates, rework, cycle duration | role, assigned user, project, stage, date |
| AI and documents / run or revision | Run counts, failures, duration, human review outcomes, revisions | task type, status, project, date; no sensitive content in general metrics |

### KPI semantics and access

- Leads received: distinct customer-kind lead IDs captured in the selected period; contractor inquiries reported separately. Lead conversion rate: converted lead IDs from that same acquisition cohort divided by eligible leads captured in it, measured as of a defined cutoff. Show 0 denominator as N/A. A conversion from an older cohort must not inflate a newer cohort.
- New actual customers: distinct customers by first_converted_at, attributed once using first_conversion_lead_id; direct/unattributed registrations remain a separate group. Existing customer inquiries may convert as opportunities, but do not count as a new customer. Campaign spend / attributed new actual customers is CAC only for a clearly defined matched cohort/period. No double counting after joins to multiple units or projects. Do not mix lead rate and unique-person rate.
- Use current status and as-of history as separate reporting modes. Segment by a lead's linked unit; for customers with multiple units use distinct counts or label breakdowns as overlapping. Preserve snapshots/history when historical segmentation is needed; current unit attributes alone cannot reconstruct their historic values. Define the conversion event and attribution window with management; a proposed default is explicit approved conversion, credited to a selected eligible lead, not automatic last-touch.
- Provide filter combinations, sortable drilldowns and paginated exports. Use aggregate queries/views on server; do not download the entire ERP into the browser. Index dates, statuses, FK/filter columns based on measured query plans. Use current source tables and history as source of truth; cache/materialize only if necessary with visible freshness and reconciliation. For as-of reports use event timestamps, not updated_at. Add domain-specific history when a requested KPI cannot be reconstructed (e.g., historical task transitions); avoid inventing past events. Audit records are not a substitute for structured business events.
- Enforce server-side permissions for all queries, exports and drilldowns. Financial metrics, including campaign spend, CAC, stock value, project cost and profit, are manager-restricted. General reports expose operational counts only to authorized roles. No data leakage through aggregate counts, AI or exported files. Historical imports must record known vs unknown timestamps and attribution without fabricating data.

### Revision notes

Preserved the original full ERD as v0.1; added two history tables, 10 FK references and CRM/location fields. Fixed malformed DBML definitions for units and rooms. This version is a logical design proposal, not an executable migration. Table/FK identifiers checked statically; not validated using a real DBML parser, live database, or production migration. No changes to GitHub or database.
