/**
 * MCP Tool Definitions
 * 
 * Each tool maps to a CDS unbound action in procurement-service.cds.
 * The JSON Schema for inputSchema follows the MCP specification:
 *   https://modelcontextprotocol.io/docs/concepts/tools
 * 
 * Glean (or any MCP client) uses these definitions to:
 *   1. Discover available tools via tools/list
 *   2. Understand input parameters and constraints
 *   3. Select the right tool based on user intent
 */

const MCP_TOOLS = [
  {
    name: 'createPurchaseRequisition',
    description: 'Create a new purchase requisition in SAP S/4HANA. Use this when someone needs to request materials, services, or equipment. The PR will be routed for approval based on amount thresholds and department rules. Suppliers are validated against the supplier master and flagged if they carry risk.',
    inputSchema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'Brief description of what is being requested (e.g., "Q2 production line sensor replacements")'
        },
        requestor: {
          type: 'string',
          description: 'Name of the person requesting the purchase'
        },
        department: {
          type: 'string',
          description: 'Department originating the request',
          enum: ['Manufacturing', 'IT Operations', 'Plant Maintenance', 'Logistics', 'R&D']
        },
        urgency: {
          type: 'string',
          description: 'How urgent is this request',
          enum: ['Low', 'Medium', 'High', 'Critical']
        },
        costCenter: {
          type: 'string',
          description: 'Cost center code (e.g., CC-4100)'
        },
        items: {
          type: 'array',
          description: 'Line items to include in the requisition',
          items: {
            type: 'object',
            properties: {
              materialNumber: {
                type: 'string',
                description: 'SAP material number (e.g., MAT-SEN-2200)'
              },
              description: {
                type: 'string',
                description: 'Description of the material or service'
              },
              quantity: {
                type: 'number',
                description: 'Quantity needed'
              },
              unit: {
                type: 'string',
                description: 'Unit of measure (EA, PAL, ROL, etc.)'
              },
              unitPrice: {
                type: 'number',
                description: 'Price per unit in USD'
              },
              deliveryDate: {
                type: 'string',
                description: 'Required delivery date (ISO format YYYY-MM-DD)'
              },
              supplierID: {
                type: 'string',
                description: 'Preferred supplier ID (e.g., SUP-001). Optional but recommended.'
              }
            },
            required: ['description', 'quantity', 'unit', 'unitPrice']
          },
          minItems: 1
        }
      },
      required: ['description', 'requestor', 'department', 'urgency', 'costCenter', 'items']
    }
  },

  {
    name: 'checkPOStatus',
    description: 'Check the status of a purchase order in SAP S/4HANA. Returns delivery status, line-item fulfillment percentages, goods receipt status, and a delivery health assessment. Can look up by PO number or by supplier ID to see all their POs.',
    inputSchema: {
      type: 'object',
      properties: {
        poNumber: {
          type: 'string',
          description: 'Purchase order number (e.g., PO-45001). Use this for a specific PO lookup.'
        },
        supplierID: {
          type: 'string',
          description: 'Supplier ID (e.g., SUP-001). Use this to see all POs for a given supplier.'
        }
      },
      oneOf: [
        { required: ['poNumber'] },
        { required: ['supplierID'] }
      ]
    }
  },

  {
    name: 'getInvoiceApprovalWorklist',
    description: 'Retrieve invoices pending approval, verification, or that are blocked in SAP S/4HANA accounts payable. Shows three-way match status (PO, goods receipt, invoice), price and quantity variances, payment blocks, and actionable recommendations for each invoice. Use when someone asks about invoices needing attention, blocked payments, or AP approval queues.',
    inputSchema: {
      type: 'object',
      properties: {
        approver: {
          type: 'string',
          description: 'Filter by approver name (partial match supported). Leave empty for all pending invoices.'
        },
        statusFilter: {
          type: 'string',
          description: 'Filter by invoice status',
          enum: ['InVerification', 'Blocked', 'Received']
        }
      }
    }
  },

  {
    name: 'assessSupplierRisk',
    description: 'Generate a comprehensive risk assessment for one or more suppliers. Combines quantitative KPIs (on-time delivery, quality score, compliance status, spend exposure) with AI-generated risk narrative and prioritized recommendations. Use when evaluating supplier reliability, preparing for supplier business reviews, or investigating procurement risk.',
    inputSchema: {
      type: 'object',
      properties: {
        supplierID: {
          type: 'string',
          description: 'Specific supplier ID to assess (e.g., SUP-005)'
        },
        riskTier: {
          type: 'string',
          description: 'Assess all suppliers in a risk tier',
          enum: ['Low', 'Medium', 'High', 'Critical']
        }
      },
      oneOf: [
        { required: ['supplierID'] },
        { required: ['riskTier'] }
      ]
    }
  }
];

module.exports = { MCP_TOOLS };
