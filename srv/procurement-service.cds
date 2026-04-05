using sap.p2p from '../db/schema';

service ProcurementService @(path: '/api/p2p') {

  type PRInput {
    description  : String(200);
    requestor    : String(80);
    department   : String(50);
    urgency      : String(10);
    costCenter   : String(10);
    items        : array of PRItemInput;
  }

  type PRItemInput {
    materialNumber : String(18);
    description    : String(200);
    quantity       : Decimal(13,3);
    unit           : String(3);
    unitPrice      : Decimal(15,2);
    deliveryDate   : String;
    supplierID     : String(10);
  }

  type PRResult {
    prNumber    : String(10);
    status      : String(20);
    totalAmount : Decimal(15,2);
    message     : String(500);
  }

  action createPurchaseRequisition(input : PRInput) returns PRResult;

  type POStatusInput {
    poNumber   : String(10);
    supplierID : String(10);
  }

  type POStatusResult {
    poNumber      : String(10);
    status        : String(20);
    supplier      : String(100);
    totalAmount   : Decimal(15,2);
    deliveryDate  : String;
    grnStatus     : String(20);
    items         : array of POItemStatus;
    deliveryHealth: String(500);
  }

  type POItemStatus {
    lineItem      : Integer;
    description   : String(200);
    orderedQty    : Decimal(13,3);
    deliveredQty  : Decimal(13,3);
    fulfillment   : String(10);
  }

  action checkPOStatus(input : POStatusInput) returns array of POStatusResult;

  type InvoiceWorklistInput {
    approver   : String(80);
    statusFilter : String(20);
  }

  type InvoiceWorklistItem {
    invoiceNumber  : String(10);
    poReference    : String(10);
    supplierName   : String(100);
    totalAmount    : Decimal(15,2);
    dueDate        : String;
    status         : String(20);
    matchStatus    : String(20);
    varianceAmount : Decimal(15,2);
    varianceReason : String(200);
    paymentBlock   : Boolean;
    recommendation : String(500);
  }

  type InvoiceWorklistResult {
    totalItems     : Integer;
    totalValue     : Decimal(15,2);
    blockedCount   : Integer;
    items          : array of InvoiceWorklistItem;
  }

  action getInvoiceApprovalWorklist(input : InvoiceWorklistInput) returns InvoiceWorklistResult;

  type SupplierRiskInput {
    supplierID : String(10);
    riskTier   : String(10);
  }

  type SupplierRiskResult {
    supplierID       : String(10);
    supplierName     : String(100);
    riskTier         : String(10);
    onTimeDelivery   : Decimal(5,2);
    qualityScore     : Decimal(5,2);
    complianceFlag   : Boolean;
    annualSpend      : Decimal(15,2);
    openPOCount      : Integer;
    blockedInvoices  : Integer;
    riskNarrative    : String(2000);
    recommendations  : array of String(500);
  }

  action assessSupplierRisk(input : SupplierRiskInput) returns array of SupplierRiskResult;
}
