/**
 * Claude API Client - Supplier Risk Narrative Generator
 * 
 * Production swap path:
 *   Replace this module with SAP AI Core GenAI Hub client.
 *   Token exchange: XSUAA service binding -> AI Core auth.
 *   Model swap: claude-sonnet -> SAP AI Core managed model endpoint.
 */

const Anthropic = require('@anthropic-ai/sdk');

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY
});

const SYSTEM_PROMPT = `You are a senior procurement risk analyst at a global manufacturing company. 
You assess supplier risk based on quantitative KPIs and qualitative signals.

Your analysis style:
- Lead with the risk verdict (Critical/High/Medium/Low) and one-sentence summary
- Cite specific numbers from the data (on-time delivery %, quality score, spend)
- Flag compounding risk factors (e.g., high spend + low quality + stale audit = elevated exposure)
- Provide 2-3 actionable recommendations ranked by urgency
- Use business language appropriate for a CPO or VP Procurement audience
- Keep the narrative under 200 words

Format your response as plain text paragraphs. No markdown, no bullet points, no headers.`;

/**
 * Generate a risk narrative for a supplier based on their profile and transaction history.
 * 
 * @param {Object} supplierProfile - Supplier master data
 * @param {Object} transactionSummary - Aggregated PO/invoice data
 * @returns {Object} { narrative: string, recommendations: string[] }
 */
async function generateRiskNarrative(supplierProfile, transactionSummary) {
  const userPrompt = buildPrompt(supplierProfile, transactionSummary);

  try {
    const response = await client.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 600,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }]
    });

    const fullText = response.content
      .filter(block => block.type === 'text')
      .map(block => block.text)
      .join('\n');

    return parseNarrative(fullText);
  } catch (error) {
    console.error('[Claude API] Risk narrative generation failed:', error.message);
    return {
      narrative: buildFallbackNarrative(supplierProfile, transactionSummary),
      recommendations: buildFallbackRecommendations(supplierProfile)
    };
  }
}

function buildPrompt(supplier, txnSummary) {
  return `Assess the procurement risk for this supplier:

SUPPLIER PROFILE:
- Name: ${supplier.name}
- Country: ${supplier.country}
- Category: ${supplier.category}
- Risk Tier: ${supplier.riskTier}
- On-Time Delivery: ${supplier.onTimeDelivery}%
- Quality Score: ${supplier.qualityScore}/100
- Compliance Flag: ${supplier.complianceFlag ? 'Passed' : 'FAILED'}
- Last Audit Date: ${supplier.lastAuditDate}
- Annual Spend: $${(supplier.annualSpend / 1000000).toFixed(1)}M
- Payment Terms: ${supplier.paymentTerms}

TRANSACTION SUMMARY:
- Total PO Value: $${(txnSummary.totalPOValue / 1000).toFixed(0)}K
- Open PO Count: ${txnSummary.openPOCount}
- Total Invoices: ${txnSummary.totalInvoiceCount}
- Blocked Invoices: ${txnSummary.blockedInvoiceCount}

Provide your risk assessment narrative, then on a new line write "RECOMMENDATIONS:" followed by 2-3 numbered recommendations.`;
}

function parseNarrative(fullText) {
  const recSplit = fullText.split(/RECOMMENDATIONS:\s*/i);
  const narrative = (recSplit[0] || '').trim();

  let recommendations = [];
  if (recSplit[1]) {
    recommendations = recSplit[1]
      .split(/\d+\.\s*/)
      .map(r => r.trim())
      .filter(r => r.length > 0);
  }

  return { narrative, recommendations };
}

function buildFallbackNarrative(supplier, txnSummary) {
  const riskFactors = [];
  if (supplier.onTimeDelivery < 70) riskFactors.push(`on-time delivery at ${supplier.onTimeDelivery}%`);
  if (supplier.qualityScore < 70) riskFactors.push(`quality score of ${supplier.qualityScore}/100`);
  if (!supplier.complianceFlag) riskFactors.push('failed compliance audit');
  if (txnSummary.blockedInvoiceCount > 0) riskFactors.push(`${txnSummary.blockedInvoiceCount} blocked invoice(s)`);

  const auditAge = Math.floor((Date.now() - new Date(supplier.lastAuditDate).getTime()) / (1000 * 60 * 60 * 24 * 30));
  if (auditAge > 12) riskFactors.push(`audit ${auditAge} months stale`);

  if (riskFactors.length === 0) {
    return `${supplier.name} is rated ${supplier.riskTier} risk with solid operational metrics. On-time delivery at ${supplier.onTimeDelivery}% and quality score of ${supplier.qualityScore}/100 are within acceptable thresholds. Annual spend of $${(supplier.annualSpend / 1000000).toFixed(1)}M is supported by current performance levels.`;
  }

  return `${supplier.name} is rated ${supplier.riskTier} risk with the following concerns: ${riskFactors.join(', ')}. With $${(supplier.annualSpend / 1000000).toFixed(1)}M in annual spend, these risk factors warrant immediate attention from the procurement team.`;
}

function buildFallbackRecommendations(supplier) {
  const recs = [];
  if (!supplier.complianceFlag) recs.push('Schedule an immediate compliance re-audit before approving new POs.');
  if (supplier.onTimeDelivery < 75) recs.push('Implement delivery milestone tracking with penalty clauses for the next contract renewal.');
  if (supplier.qualityScore < 75) recs.push('Require quality inspection certificates for all inbound shipments from this supplier.');

  const auditAge = Math.floor((Date.now() - new Date(supplier.lastAuditDate).getTime()) / (1000 * 60 * 60 * 24 * 30));
  if (auditAge > 12) recs.push('Initiate supplier audit — last audit is over 12 months old.');
  if (supplier.category === 'Conditional') recs.push('Review supplier category status at next quarterly business review. Consider downgrade to probationary if metrics do not improve.');

  return recs.length > 0 ? recs : ['Continue monitoring at current cadence. No immediate action required.'];
}

module.exports = { generateRiskNarrative };
