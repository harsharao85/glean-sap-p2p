namespace sap.p2p;

entity Suppliers {
  key supplierID     : String(10);
      name           : String(100);
      country        : String(3);
      category       : String(50);
      paymentTerms   : String(20);
      onTimeDelivery : Decimal(5,2);
      qualityScore   : Decimal(5,2);
      complianceFlag : Boolean;
      lastAuditDate  : Date;
      annualSpend    : Decimal(15,2);
      riskTier       : String(10);
}

entity PurchaseRequisitions {
  key prNumber       : String(10);
      description    : String(200);
      requestor      : String(80);
      department     : String(50);
      createdAt      : DateTime;
      status         : String(20);
      totalAmount    : Decimal(15,2);
      currency       : String(3);
      urgency        : String(10);
      costCenter     : String(10);
      approver       : String(80);
      items          : Composition of many PRItems on items.pr = $self;
}

entity PRItems {
  key ID             : UUID;
      pr             : Association to PurchaseRequisitions;
      lineItem       : Integer;
      materialNumber : String(18);
      description    : String(200);
      quantity       : Decimal(13,3);
      unit           : String(3);
      unitPrice      : Decimal(15,2);
      totalPrice     : Decimal(15,2);
      deliveryDate   : Date;
      supplier       : Association to Suppliers;
}

entity PurchaseOrders {
  key poNumber       : String(10);
      prReference    : String(10);
      supplier       : Association to Suppliers;
      createdAt      : DateTime;
      status         : String(20);
      totalAmount    : Decimal(15,2);
      currency       : String(3);
      deliveryDate   : Date;
      paymentTerms   : String(20);
      buyer          : String(80);
      grnStatus      : String(20);
      items          : Composition of many POItems on items.po = $self;
}

entity POItems {
  key ID             : UUID;
      po             : Association to PurchaseOrders;
      lineItem       : Integer;
      materialNumber : String(18);
      description    : String(200);
      orderedQty     : Decimal(13,3);
      deliveredQty   : Decimal(13,3);
      unit           : String(3);
      unitPrice      : Decimal(15,2);
      totalPrice     : Decimal(15,2);
}

entity Invoices {
  key invoiceNumber  : String(10);
      poReference    : String(10);
      supplier       : Association to Suppliers;
      invoiceDate    : Date;
      dueDate        : Date;
      totalAmount    : Decimal(15,2);
      currency       : String(3);
      status         : String(20);
      matchStatus    : String(20);
      varianceAmount : Decimal(15,2);
      varianceReason : String(200);
      approver       : String(80);
      paymentBlock   : Boolean;
      parkingReason  : String(200);
}
