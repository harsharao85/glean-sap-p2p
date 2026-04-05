/**
 * Procurement Service - MCP Tool Handlers
 * 
 * Each action maps to one MCP tool exposed to the Glean AI agent:
 *   1. createPurchaseRequisition -> Create PR tool
 *   2. checkPOStatus            -> PO Status Check tool
 *   3. getInvoiceApprovalWorklist -> Invoice Approval Worklist tool
 *   4. assessSupplierRisk       -> Supplier Risk Assessment tool
 * 
 * The Glean agent discovers these tools via MCP protocol,
 * selects the right one based on user intent, and calls it
 * with structured parameters.
 */

const cds = require('@sap/cds');
const store = require('./lib/procurement-data');
const { generateRiskNarrative } = require('./lib/claude-risk-client');

module.exports = cds.service.impl(async function () {

  // ──────────────────────────────────────────────
  // TOOL 1: Create Purchase Requisition
  // ──────────────────────────────────────────────
  // Glean use case: "Create a purchase requisition for 50 proximity sensors
  //   from Precision Components, delivery by April 30th"
  // 
  // In production: POST to S/4HANA API_PURCHASEREQ_PROCESS_SRV
  // ──────────────────────────────────────────────
  this.on('createPurchaseRequisition', async (req) => {
    const { input } = req.data;

    if (!input || !input.description || !input.items || input.items.length === 0) {
      return req.error(400, 'Purchase requisition requires description and at least one line item.');
    }

    // Validate suppliers exist
    for (const item of input.items) {
      if (item.supplierID) {
        const supplier = store.getSupplierByID(item.supplierID);
        if (!supplier) {
          return req.error(400, `Supplier ${item.supplierID} not found in supplier master.`);
        }
        // Warn on risky suppliers but don't block (business decision)
        if (supplier.riskTier === 'Critical' || supplier.riskTier === 'High') {
          console.warn(`[PR Create] Warning: Item references ${supplier.riskTier}-risk supplier ${supplier.name}`);
        }
      }
    }

    // Calculate totals
    const items = input.items.map((item, idx) => ({
      ...item,
      lineItem: idx + 1,
      totalPrice: parseFloat((item.quantity * item.unitPrice).toFixed(2))
    }));

    const totalAmount = items.reduce((sum, item) => sum + item.totalPrice, 0);

    // Generate PR number (mock sequence)
    const existingPRs = store.getAllPRs();
    const maxNum = existingPRs.reduce((max, pr) => {
      const num = parseInt(pr.prNumber.replace('PR-', ''));
      return num > max ? num : max;
    }, 10000);
    const prNumber = `PR-${maxNum + 1}`;

    // Determine initial status based on urgency and amount
    let status = 'Submitted';
    if (input.urgency === 'Critical' && totalAmount > 50000) {
      status = 'Submitted'; // Fast-track but still needs approval
    } else if (totalAmount < 10000) {
      status = 'Approved'; // Auto-approved under threshold
    }

    // Build approval routing message
    let message = `Purchase requisition ${prNumber} created successfully.`;
    if (status === 'Approved') {
      message += ` Auto-approved: amount $${totalAmount.toFixed(2)} is below $10,000 threshold.`;
    } else {
      const approver = getApproverForDepartment(input.department);
      message += ` Routed to ${approver} for approval. Total: $${totalAmount.toFixed(2)}.`;
      if (input.urgency === 'Critical') {
        message += ' URGENT: Flagged for expedited review.';
      }
    }

    // Flag risky supplier items in the message
    const riskyItems = input.items.filter(item => {
      if (!item.supplierID) return false;
      const s = store.getSupplierByID(item.supplierID);
      return s && (s.riskTier === 'High' || s.riskTier === 'Critical');
    });
    if (riskyItems.length > 0) {
      const supplierNames = riskyItems.map(item => store.getSupplierByID(item.supplierID).name);
      message += ` WARNING: ${riskyItems.length} item(s) reference high/critical-risk suppliers (${supplierNames.join(', ')}). Consider alternative sourcing.`;
    }

    return {
      prNumber,
      status,
      totalAmount,
      message
    };
  });


  // ──────────────────────────────────────────────
  // TOOL 2: PO Status Check
  // ──────────────────────────────────────────────
  // Glean use case: "What's the status of PO-45001?" or
  //   "Show me all POs from Precision Components"
  // 
  // In production: GET S/4HANA API_PURCHASEORDER_PROCESS_SRV
  // ──────────────────────────────────────────────
  this.on('checkPOStatus', async (req) => {
    const { input } = req.data;

    let pos = [];

    if (input.poNumber) {
      const po = store.getPOByNumber(input.poNumber);
      if (!po) {
        return req.error(404, `Purchase order ${input.poNumber} not found.`);
      }
      pos = [po];
    } else if (input.supplierID) {
      pos = store.getPOsBySupplier(input.supplierID);
      if (pos.length === 0) {
        return req.error(404, `No purchase orders found for supplier ${input.supplierID}.`);
      }
    } else {
      return req.error(400, 'Provide either poNumber or supplierID.');
    }

    return pos.map(po => {
      const supplier = store.getSupplierByID(po.supplier_supplierID);

      const items = (po.items || []).map(item => {
        const fulfillmentPct = item.orderedQty > 0
          ? ((item.deliveredQty / item.orderedQty) * 100).toFixed(0)
          : '0';
        return {
          lineItem: item.lineItem,
          description: item.description,
          orderedQty: item.orderedQty,
          deliveredQty: item.deliveredQty,
          fulfillment: `${fulfillmentPct}%`
        };
      });

      // Build delivery health assessment
      const deliveryHealth = assessDeliveryHealth(po, supplier);

      return {
        poNumber: po.poNumber,
        status: po.status,
        supplier: supplier ? supplier.name : 'Unknown',
        totalAmount: po.totalAmount,
        deliveryDate: po.deliveryDate,
        grnStatus: po.grnStatus,
        items,
        deliveryHealth
      };
    });
  });


  // ──────────────────────────────────────────────
  // TOOL 3: Invoice Approval Worklist
  // ──────────────────────────────────────────────
  // Glean use case: "Show me invoices that need my approval" or
  //   "What invoices are blocked?"
  // 
  // In production: GET S/4HANA API_SUPPLIERINVOICE_PROCESS_SRV
  // ──────────────────────────────────────────────
  this.on('getInvoiceApprovalWorklist', async (req) => {
    const { input } = req.data;

    let invoices = store.getInvoicesRequiringApproval();

    // Filter by approver if specified
    if (input && input.approver) {
      invoices = invoices.filter(inv =>
        inv.approver && inv.approver.toLowerCase().includes(input.approver.toLowerCase())
      );
    }

    // Filter by status if specified
    if (input && input.statusFilter) {
      invoices = invoices.filter(inv =>
        inv.status.toLowerCase() === input.statusFilter.toLowerCase()
      );
    }

    const items = invoices.map(inv => {
      const supplier = store.getSupplierByID(inv.supplier_supplierID);
      return {
        invoiceNumber: inv.invoiceNumber,
        poReference: inv.poReference || 'NO PO',
        supplierName: supplier ? supplier.name : 'Unknown',
        totalAmount: inv.totalAmount,
        dueDate: inv.dueDate,
        status: inv.status,
        matchStatus: inv.matchStatus,
        varianceAmount: inv.varianceAmount,
        varianceReason: inv.varianceReason || '',
        paymentBlock: inv.paymentBlock,
        recommendation: generateInvoiceRecommendation(inv, supplier)
      };
    });

    const blockedCount = items.filter(i => i.paymentBlock).length;
    const totalValue = items.reduce((sum, i) => sum + i.totalAmount, 0);

    return {
      totalItems: items.length,
      totalValue,
      blockedCount,
      items
    };
  });


  // ──────────────────────────────────────────────
  // TOOL 4: Supplier Risk Assessment
  // ──────────────────────────────────────────────
  // Glean use case: "Assess risk for Apex Industrial" or
  //   "Show me all high-risk suppliers"
  // 
  // Two-speed architecture (same as DealPulse):
  //   1. Deterministic: KPI scoring from supplier master + txn data
  //   2. On-demand: Claude API generates risk narrative
  // 
  // In production: Claude API -> SAP AI Core GenAI Hub
  // ──────────────────────────────────────────────
  this.on('assessSupplierRisk', async (req) => {
    const { input } = req.data;

    let suppliers = [];

    if (input.supplierID) {
      const supplier = store.getSupplierByID(input.supplierID);
      if (!supplier) {
        return req.error(404, `Supplier ${input.supplierID} not found.`);
      }
      suppliers = [supplier];
    } else if (input.riskTier) {
      suppliers = store.getSuppliersByRiskTier(input.riskTier);
      if (suppliers.length === 0) {
        return req.error(404, `No suppliers found with risk tier: ${input.riskTier}.`);
      }
    } else {
      return req.error(400, 'Provide either supplierID or riskTier.');
    }

    // Process each supplier: deterministic scoring + AI narrative
    const results = await Promise.all(suppliers.map(async (supplier) => {
      const view = store.getSupplier360(supplier.supplierID);
      const txnSummary = view.summary;

      // Generate AI risk narrative (Claude API call)
      const { narrative, recommendations } = await generateRiskNarrative(supplier, txnSummary);

      return {
        supplierID: supplier.supplierID,
        supplierName: supplier.name,
        riskTier: supplier.riskTier,
        onTimeDelivery: supplier.onTimeDelivery,
        qualityScore: supplier.qualityScore,
        complianceFlag: supplier.complianceFlag,
        annualSpend: supplier.annualSpend,
        openPOCount: txnSummary.openPOCount,
        blockedInvoices: txnSummary.blockedInvoiceCount,
        riskNarrative: narrative,
        recommendations
      };
    }));

    return results;
  });
});


// ─── Helper Functions ───────────────────────────

function getApproverForDepartment(department) {
  const approverMap = {
    'Manufacturing': 'James Rodriguez',
    'IT Operations': 'Sandra Williams',
    'Plant Maintenance': 'James Rodriguez',
    'Logistics': 'Sandra Williams',
    'R&D': 'Dr. Karen Mitchell'
  };
  return approverMap[department] || 'Sandra Williams';
}

function assessDeliveryHealth(po, supplier) {
  const issues = [];
  const now = new Date();
  const deliveryDate = new Date(po.deliveryDate);

  // Check if overdue
  if (deliveryDate < now && po.status !== 'Delivered' && po.status !== 'Invoiced' && po.status !== 'Closed') {
    const daysOverdue = Math.floor((now - deliveryDate) / (1000 * 60 * 60 * 24));
    issues.push(`Delivery is ${daysOverdue} day(s) overdue.`);
  }

  // Check partial delivery
  if (po.grnStatus === 'Partial') {
    const totalOrdered = (po.items || []).reduce((sum, i) => sum + i.orderedQty, 0);
    const totalDelivered = (po.items || []).reduce((sum, i) => sum + i.deliveredQty, 0);
    const pct = totalOrdered > 0 ? ((totalDelivered / totalOrdered) * 100).toFixed(0) : 0;
    issues.push(`Partial delivery: ${pct}% fulfilled.`);
  }

  // Supplier reliability context
  if (supplier && supplier.onTimeDelivery < 75) {
    issues.push(`Supplier on-time delivery rate is ${supplier.onTimeDelivery}% (below 75% threshold).`);
  }

  if (supplier && supplier.riskTier === 'Critical') {
    issues.push(`Supplier is rated CRITICAL risk. Escalate if delivery slips further.`);
  }

  if (issues.length === 0) {
    return 'Delivery on track. No issues detected.';
  }

  return issues.join(' ');
}

function generateInvoiceRecommendation(invoice, supplier) {
  // Deterministic recommendation engine (no AI needed)
  if (invoice.matchStatus === 'Unmatched') {
    return 'BLOCK: No matching PO found. Route to procurement for PO creation or reject as maverick spend. Do not approve without a valid PO reference.';
  }

  if (invoice.matchStatus === 'PriceVariance' && invoice.varianceAmount > 0) {
    const variancePct = ((invoice.varianceAmount / invoice.totalAmount) * 100).toFixed(1);
    if (variancePct > 5) {
      return `ESCALATE: Price variance of $${invoice.varianceAmount.toFixed(2)} (${variancePct}%) exceeds 5% tolerance. Require supplier justification and procurement manager sign-off before release.`;
    }
    return `REVIEW: Price variance of $${invoice.varianceAmount.toFixed(2)} (${variancePct}%). Within tolerance but verify with buyer whether price change was agreed.`;
  }

  if (invoice.matchStatus === 'QuantityVariance') {
    if (invoice.paymentBlock) {
      return 'HOLD: Quantity variance with payment block. Verify goods receipt against delivery note before releasing. If partial delivery invoice, confirm remaining items are still expected.';
    }
    return 'APPROVE WITH NOTE: Partial delivery invoice. Quantities match delivered goods. Release for payment and track remaining deliveries.';
  }

  if (supplier && (supplier.riskTier === 'High' || supplier.riskTier === 'Critical')) {
    return `CAUTION: Supplier is rated ${supplier.riskTier} risk. Invoice matches but apply additional scrutiny. Verify quality certificates before payment release.`;
  }

  if (supplier && !supplier.complianceFlag) {
    return 'FLAG: Supplier has failed compliance audit. Payment can proceed but flag for procurement review at next supplier business review.';
  }

  if (invoice.matchStatus === 'Matched' && !invoice.paymentBlock) {
    return 'APPROVE: Three-way match confirmed (PO, GRN, invoice). Clear for payment processing.';
  }

  return 'REVIEW: Manual review required. Check three-way match details before approval.';
}
