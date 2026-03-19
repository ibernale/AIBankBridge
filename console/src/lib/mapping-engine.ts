/**
 * AI-powered mapping engine for the Builder.
 * Analyzes bank endpoints and generates field mapping suggestions.
 *
 * This is a rule-based engine that simulates AI behavior.
 * When Claude API is available, it will be augmented with real LLM calls.
 */

import type { BankInfo, EndpointInfo } from '../types'

export interface FieldMapping {
  canonicalName: string
  type: string
  required: boolean
  description: string
  bankMappings: Record<string, {
    bankField: string
    transformation: string
  }>
}

export interface BankPlan {
  bankId: string
  bankName: string
  securityType: string
  steps: { method: string; path: string; description: string }[]
}

export interface MappingState {
  toolName: string
  toolDescription: string
  inputFields: FieldMapping[]
  outputFields: FieldMapping[]
  bankPlans: BankPlan[]
}

export interface Suggestion {
  id: string
  type: 'field_mapping' | 'add_step' | 'change_auth' | 'add_field' | 'transformation'
  description: string
  fieldName?: string
  bankName?: string
  status: 'pending' | 'accepted' | 'rejected'
  apply: (state: MappingState) => MappingState
}

export interface ChatMessage {
  id: string
  role: 'user' | 'ai' | 'system'
  content: string
  suggestion?: { id: string; description: string; status: 'pending' | 'accepted' | 'rejected' }
  timestamp: Date
}

// Known bank quirks for smart suggestions
const BANK_QUIRKS: Record<string, { fieldRenames: Record<string, string>; transformations: Record<string, string> }> = {
  MediterraneoBank: {
    fieldRenames: {},
    transformations: { amount: 'multiply:100', balance: 'multiply:100', availableBalance: 'multiply:100' },
  },
  UrbanCredit: {
    fieldRenames: { accountId: 'acc_no', customerId: 'cust_ref', balance: 'bal', cardId: 'card_ref', loanId: 'loan_ref' },
    transformations: { amount: 'number_format:european', createdAt: 'date:DD/MM/YYYY', openedDate: 'date:DD/MM/YYYY' },
  },
  AtlanticFinance: {
    fieldRenames: {},
    transformations: {},
  },
  CentralEuroBank: {
    fieldRenames: {},
    transformations: {},
  },
}

const CATEGORY_FIELDS: Record<string, { input: Array<{ name: string; type: string; required: boolean; desc: string }>; output: Array<{ name: string; type: string; desc: string }> }> = {
  accounts: {
    input: [
      { name: 'customerId', type: 'string', required: false, desc: 'Filter by customer ID' },
      { name: 'status', type: 'string', required: false, desc: 'Filter by account status (active/frozen/closed)' },
      { name: 'limit', type: 'number', required: false, desc: 'Max results' },
    ],
    output: [
      { name: 'accounts', type: 'array', desc: 'List of accounts' },
      { name: 'total', type: 'number', desc: 'Total count' },
    ],
  },
  payments: {
    input: [
      { name: 'debitAccountId', type: 'string', required: true, desc: 'Source account' },
      { name: 'creditorIban', type: 'string', required: true, desc: 'Destination IBAN' },
      { name: 'creditorName', type: 'string', required: true, desc: 'Recipient name' },
      { name: 'amount', type: 'number', required: true, desc: 'Payment amount' },
      { name: 'currency', type: 'string', required: true, desc: 'Currency (ISO 4217)' },
      { name: 'reference', type: 'string', required: false, desc: 'Payment reference' },
    ],
    output: [
      { name: 'paymentId', type: 'string', desc: 'Payment identifier' },
      { name: 'status', type: 'string', desc: 'Payment status' },
    ],
  },
  cards: {
    input: [
      { name: 'cardId', type: 'string', required: true, desc: 'Card identifier' },
      { name: 'customerId', type: 'string', required: false, desc: 'Customer ID' },
    ],
    output: [
      { name: 'cards', type: 'array', desc: 'List of cards' },
      { name: 'status', type: 'string', desc: 'Card status' },
    ],
  },
  loans: {
    input: [
      { name: 'customerId', type: 'string', required: true, desc: 'Customer ID' },
      { name: 'loanId', type: 'string', required: false, desc: 'Specific loan ID' },
    ],
    output: [
      { name: 'loans', type: 'array', desc: 'List of loans' },
    ],
  },
  customer: {
    input: [
      { name: 'customerId', type: 'string', required: true, desc: 'Customer ID' },
    ],
    output: [
      { name: 'firstName', type: 'string', desc: 'First name' },
      { name: 'lastName', type: 'string', desc: 'Last name' },
      { name: 'email', type: 'string', desc: 'Email' },
      { name: 'kycStatus', type: 'string', desc: 'KYC status' },
    ],
  },
}

let suggestionCounter = 0

function nextId(): string {
  return `sug-${++suggestionCounter}-${Date.now()}`
}

export function inferCategory(prompt: string): string {
  const lower = prompt.toLowerCase()
  const keywords: Record<string, string[]> = {
    accounts: ['account', 'balance', 'deposit', 'savings'],
    payments: ['payment', 'transfer', 'send', 'pay', 'wire', 'remittance'],
    cards: ['card', 'block', 'unblock', 'freeze'],
    loans: ['loan', 'mortgage', 'repayment', 'installment'],
    customer: ['customer', 'profile', 'kyc', 'identity'],
  }
  for (const [cat, kws] of Object.entries(keywords)) {
    if (kws.some(kw => lower.includes(kw))) return cat
  }
  return 'accounts'
}

export function generateInitialMapping(prompt: string, banks: BankInfo[]): MappingState {
  const category = inferCategory(prompt)
  const toolName = prompt.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40)
  const fields = CATEGORY_FIELDS[category] ?? CATEGORY_FIELDS['accounts']!

  const inputFields: FieldMapping[] = fields.input.map(f => ({
    canonicalName: f.name,
    type: f.type,
    required: f.required,
    description: f.desc,
    bankMappings: {},
  }))

  const outputFields: FieldMapping[] = fields.output.map(f => ({
    canonicalName: f.name,
    type: f.type,
    required: true,
    description: f.desc,
    bankMappings: {},
  }))

  const bankPlans: BankPlan[] = banks
    .filter(bank => bank.categories.includes(category))
    .map(bank => {
      const relevantEndpoints = bank.endpoints.filter(ep => ep.category === category)
      return {
        bankId: bank.id,
        bankName: bank.name,
        securityType: bank.securityType,
        steps: relevantEndpoints.slice(0, 4).map(ep => ({
          method: ep.method,
          path: ep.path,
          description: ep.summary,
        })),
      }
    })

  return { toolName, toolDescription: prompt, inputFields, outputFields, bankPlans }
}

export function generateSuggestions(state: MappingState, banks: BankInfo[]): Suggestion[] {
  const suggestions: Suggestion[] = []

  for (const bankPlan of state.bankPlans) {
    const bankName = bankPlan.bankName
    const quirks = BANK_QUIRKS[bankName]

    // Suggest field mappings for each input field
    for (const field of state.inputFields) {
      if (field.bankMappings[bankPlan.bankId]) continue // already mapped

      const rename = quirks?.fieldRenames[field.canonicalName]
      const transform = quirks?.transformations[field.canonicalName]

      if (rename) {
        suggestions.push({
          id: nextId(),
          type: 'field_mapping',
          description: `Map "${field.canonicalName}" → "${rename}" for ${bankName} (legacy field name)`,
          fieldName: field.canonicalName,
          bankName,
          status: 'pending',
          apply: (s) => {
            const f = s.inputFields.find(ff => ff.canonicalName === field.canonicalName)
            if (f) f.bankMappings[bankPlan.bankId] = { bankField: rename, transformation: 'rename' }
            return { ...s }
          },
        })
      } else if (transform) {
        suggestions.push({
          id: nextId(),
          type: 'transformation',
          description: `Apply ${transform} transformation to "${field.canonicalName}" for ${bankName}`,
          fieldName: field.canonicalName,
          bankName,
          status: 'pending',
          apply: (s) => {
            const f = s.inputFields.find(ff => ff.canonicalName === field.canonicalName)
            if (f) f.bankMappings[bankPlan.bankId] = { bankField: field.canonicalName, transformation: transform }
            return { ...s }
          },
        })
      } else {
        suggestions.push({
          id: nextId(),
          type: 'field_mapping',
          description: `Map "${field.canonicalName}" → "${field.canonicalName}" for ${bankName} (direct)`,
          fieldName: field.canonicalName,
          bankName,
          status: 'pending',
          apply: (s) => {
            const f = s.inputFields.find(ff => ff.canonicalName === field.canonicalName)
            if (f) f.bankMappings[bankPlan.bankId] = { bankField: field.canonicalName, transformation: 'direct' }
            return { ...s }
          },
        })
      }
    }
  }

  return suggestions
}

export function processUserMessage(message: string, state: MappingState, banks: BankInfo[]): { response: string; newState?: MappingState; newSuggestions?: Suggestion[] } {
  const lower = message.toLowerCase()

  // "change X to Y for BankName"
  const changeMatch = lower.match(/change\s+(\w+)\s+(?:to|mapping to)\s+(\w+)\s+for\s+(.+)/i)
  if (changeMatch) {
    const [, fieldName, newBankField, bankNameRaw] = changeMatch
    const bankPlan = state.bankPlans.find(bp => bp.bankName.toLowerCase().includes(bankNameRaw!.trim()))
    if (bankPlan && fieldName) {
      const field = state.inputFields.find(f => f.canonicalName === fieldName)
      if (field) {
        field.bankMappings[bankPlan.bankId] = { bankField: newBankField!, transformation: 'rename' }
        return {
          response: `Updated: "${fieldName}" now maps to "${newBankField}" for ${bankPlan.bankName}.`,
          newState: { ...state },
        }
      }
    }
  }

  // "use cents for BankName" or "apply cents conversion for BankName"
  if (lower.includes('cents') || lower.includes('multiply')) {
    const bankMatch = lower.match(/for\s+(.+)/i)
    const bankName = bankMatch?.[1]?.trim()
    const bankPlan = state.bankPlans.find(bp => bp.bankName.toLowerCase().includes(bankName ?? ''))
    if (bankPlan) {
      const amountFields = state.inputFields.filter(f => ['amount', 'balance', 'availableBalance'].includes(f.canonicalName))
      for (const field of amountFields) {
        field.bankMappings[bankPlan.bankId] = { bankField: field.canonicalName + 'Cents', transformation: 'multiply:100' }
      }
      return {
        response: `Applied cents conversion (multiply by 100) to ${amountFields.length} amount field(s) for ${bankPlan.bankName}.`,
        newState: { ...state },
      }
    }
  }

  // "add field X"
  const addFieldMatch = lower.match(/add\s+(?:field|input)\s+(\w+)/)
  if (addFieldMatch?.[1]) {
    const newField: FieldMapping = {
      canonicalName: addFieldMatch[1],
      type: 'string',
      required: false,
      description: `Custom field: ${addFieldMatch[1]}`,
      bankMappings: {},
    }
    state.inputFields.push(newField)
    return {
      response: `Added new input field "${addFieldMatch[1]}". I'll generate mapping suggestions for each bank.`,
      newState: { ...state },
      newSuggestions: generateSuggestions(state, banks).filter(s => s.fieldName === addFieldMatch![1]),
    }
  }

  // "accept all" or "apply all suggestions"
  if (lower.includes('accept all') || lower.includes('apply all')) {
    return {
      response: 'All pending suggestions will be applied. Check the mapping tree for updates.',
    }
  }

  // "show status" or "summary"
  if (lower.includes('status') || lower.includes('summary')) {
    const mappedCount = state.inputFields.reduce((sum, f) => sum + Object.keys(f.bankMappings).length, 0)
    const totalNeeded = state.inputFields.length * state.bankPlans.length
    return {
      response: `Mapping progress: ${mappedCount}/${totalNeeded} field mappings defined across ${state.bankPlans.length} banks. ${totalNeeded - mappedCount} mappings still needed.`,
    }
  }

  // Default response
  return {
    response: `I can help you modify the mapping. Try commands like:\n- "change amount to amountCents for MediterraneoBank"\n- "use cents for MediterraneoBank"\n- "add field reference"\n- "show status"`,
  }
}
