/**
 * Mock S/4HANA Procurement Data Layer
 * 
 * Simulates OData API responses from SAP S/4HANA procurement modules:
 *   - MM (Materials Management) -> PRs, POs
 *   - FI-AP (Accounts Payable) -> Invoices
 *   - MDG (Master Data Governance) -> Suppliers
 * 
 * Production swap path:
 *   This entire module gets replaced by SAP Cloud SDK OData calls
 *   routed through BTP Integration Suite / Destination Service.
 *   The MCP gateway on Integration Suite handles auth + connectivity.
 */

const fs = require('fs');
const path = require('path');

class ProcurementDataStore {
  constructor() {
    this._suppliers = null;
    this._purchaseRequisitions = null;
    this._purchaseOrders = null;
    this._invoices = null;
  }

  _loadJSON(filename) {
    const filePath = path.join(__dirname, '..', 'data', filename);
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  }

  get suppliers() {
    if (!this._suppliers) this._suppliers = this._loadJSON('suppliers.json');
    return this._suppliers;
  }

  get purchaseRequisitions() {
    if (!this._purchaseRequisitions) this._purchaseRequisitions = this._loadJSON('purchase-requisitions.json');
    return this._purchaseRequisitions;
  }

  get purchaseOrders() {
    if (!this._purchaseOrders) this._purchaseOrders = this._loadJSON('purchase-orders.json');
    return this._purchaseOrders;
  }

  get invoices() {
    if (!this._invoices) this._invoices = this._loadJSON('invoices.json');
    return this._invoices;
  }

  // --- Supplier Queries ---

  getSupplierByID(supplierID) {
    return this.suppliers.find(s => s.supplierID === supplierID) || null;
  }

  getSuppliersByRiskTier(tier) {
    return this.suppliers.filter(s => s.riskTier.toLowerCase() === tier.toLowerCase());
  }

  getAllSuppliers() {
    return this.suppliers;
  }

  // --- Purchase Requisition Queries ---

  getPRByNumber(prNumber) {
    return this.purchaseRequisitions.find(pr => pr.prNumber === prNumber) || null;
  }

  getPRsByStatus(status) {
    return this.purchaseRequisitions.filter(pr => pr.status.toLowerCase() === status.toLowerCase());
  }

  getPRsByDepartment(department) {
    return this.purchaseRequisitions.filter(pr => pr.department.toLowerCase() === department.toLowerCase());
  }

  getPRsByUrgency(urgency) {
    return this.purchaseRequisitions.filter(pr => pr.urgency.toLowerCase() === urgency.toLowerCase());
  }

  getAllPRs() {
    return this.purchaseRequisitions;
  }

  // --- Purchase Order Queries ---

  getPOByNumber(poNumber) {
    return this.purchaseOrders.find(po => po.poNumber === poNumber) || null;
  }

  getPOsByStatus(status) {
    return this.purchaseOrders.filter(po => po.status.toLowerCase() === status.toLowerCase());
  }

  getPOsBySupplier(supplierID) {
    return this.purchaseOrders.filter(po => po.supplier_supplierID === supplierID);
  }

  getPOsWithDeliveryIssues() {
    return this.purchaseOrders.filter(po => {
      if (po.status === 'Closed' || po.status === 'Invoiced') return false;
      const deliveryDate = new Date(po.deliveryDate);
      const now = new Date();
      // Overdue or partial delivery
      return deliveryDate < now || po.grnStatus === 'Partial';
    });
  }

  getAllPOs() {
    return this.purchaseOrders;
  }

  // --- Invoice Queries ---

  getInvoiceByNumber(invoiceNumber) {
    return this.invoices.find(inv => inv.invoiceNumber === invoiceNumber) || null;
  }

  getInvoicesByStatus(status) {
    return this.invoices.filter(inv => inv.status.toLowerCase() === status.toLowerCase());
  }

  getInvoicesRequiringApproval() {
    return this.invoices.filter(inv =>
      inv.status === 'InVerification' ||
      inv.status === 'Blocked' ||
      inv.status === 'Received'
    );
  }

  getBlockedInvoices() {
    return this.invoices.filter(inv => inv.paymentBlock === true);
  }

  getInvoicesBySupplier(supplierID) {
    return this.invoices.filter(inv => inv.supplier_supplierID === supplierID);
  }

  getAllInvoices() {
    return this.invoices;
  }

  // --- Cross-Entity Queries ---

  /**
   * Full P2P trail for a given PO: PR -> PO -> Invoice(s) + Supplier
   */
  getP2PTrail(poNumber) {
    const po = this.getPOByNumber(poNumber);
    if (!po) return null;

    const supplier = this.getSupplierByID(po.supplier_supplierID);
    const pr = po.prReference ? this.getPRByNumber(po.prReference) : null;
    const invoices = this.invoices.filter(inv => inv.poReference === poNumber);

    return { purchaseRequisition: pr, purchaseOrder: po, invoices, supplier };
  }

  /**
   * Supplier 360 view: supplier master + all POs + all invoices
   */
  getSupplier360(supplierID) {
    const supplier = this.getSupplierByID(supplierID);
    if (!supplier) return null;

    const pos = this.getPOsBySupplier(supplierID);
    const invoices = this.getInvoicesBySupplier(supplierID);

    const totalPOValue = pos.reduce((sum, po) => sum + po.totalAmount, 0);
    const openPOs = pos.filter(po => !['Closed', 'Invoiced'].includes(po.status));
    const blockedInvoices = invoices.filter(inv => inv.paymentBlock);

    return {
      supplier,
      purchaseOrders: pos,
      invoices,
      summary: {
        totalPOValue,
        openPOCount: openPOs.length,
        totalInvoiceCount: invoices.length,
        blockedInvoiceCount: blockedInvoices.length
      }
    };
  }
}

// Singleton
module.exports = new ProcurementDataStore();
