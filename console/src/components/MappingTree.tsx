import { useState, useCallback } from 'react'
import {
  ChevronRight,
  ChevronDown,
  Wrench,
  ArrowRightLeft,
  Database,
  Landmark,
  Check,
  X,
  Lightbulb,
  Shield,
  ArrowRight,
  Hash,
  Layers,
} from 'lucide-react'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Suggestion {
  id: string
  type: 'field_mapping' | 'add_step' | 'change_auth' | 'add_field'
  description: string
  fieldName?: string
  bankName?: string
  status: 'pending' | 'accepted' | 'rejected'
}

interface FieldMapping {
  canonicalName: string
  type: string
  required: boolean
  bankMappings: Record<
    string,
    {
      bankField: string
      transformation: string
    }
  >
}

interface BankPlan {
  bankId: string
  bankName: string
  securityType: string
  steps: { method: string; path: string; description: string }[]
}

interface MappingTreeProps {
  toolName: string
  toolDescription: string
  inputFields: FieldMapping[]
  outputFields: FieldMapping[]
  bankPlans: BankPlan[]
  suggestions: Suggestion[]
  onAcceptSuggestion: (id: string) => void
  onRejectSuggestion: (id: string) => void
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const METHOD_COLORS: Record<string, string> = {
  GET: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  POST: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  PUT: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  PATCH: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  DELETE: 'bg-red-500/20 text-red-400 border-red-500/30',
}

const SECURITY_BADGES: Record<string, { label: string; cls: string }> = {
  oauth2: { label: 'OAuth 2.0', cls: 'bg-purple-500/20 text-purple-400 border-purple-500/30' },
  api_key: { label: 'API Key', cls: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
  jwt: { label: 'JWT', cls: 'bg-blue-500/20 text-blue-400 border-blue-500/30' },
  basic: { label: 'Basic', cls: 'bg-slate-500/20 text-slate-400 border-slate-500/30' },
  mtls: { label: 'mTLS', cls: 'bg-red-500/20 text-red-400 border-red-500/30' },
  hmac: { label: 'HMAC', cls: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' },
}

function MethodBadge({ method }: { method: string }) {
  const cls = METHOD_COLORS[method.toUpperCase()] ?? METHOD_COLORS.GET
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wide border ${cls}`}
    >
      {method.toUpperCase()}
    </span>
  )
}

function SecurityBadge({ type }: { type: string }) {
  const badge = SECURITY_BADGES[type.toLowerCase()] ?? SECURITY_BADGES.basic
  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${badge.cls}`}
    >
      <Shield className="w-3 h-3" />
      {badge.label}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Expandable section wrapper
// ---------------------------------------------------------------------------

function Section({
  title,
  icon,
  count,
  defaultOpen = false,
  depth = 0,
  children,
}: {
  title: React.ReactNode
  icon: React.ReactNode
  count?: number
  defaultOpen?: boolean
  depth?: number
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  const paddingLeft = depth * 16 // pl-4 per level

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full text-left py-1.5 px-2 rounded-md hover:bg-slate-700/50 transition-colors group"
        style={{ paddingLeft }}
      >
        {open ? (
          <ChevronDown className="w-4 h-4 text-slate-400 shrink-0 transition-transform" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 transition-transform" />
        )}
        {icon}
        <span className="font-medium text-slate-100 text-sm">{title}</span>
        {count !== undefined && (
          <span className="ml-auto text-[10px] bg-slate-700 text-slate-400 px-1.5 py-0.5 rounded-full font-mono">
            {count}
          </span>
        )}
      </button>
      <div
        className={`overflow-hidden transition-all duration-200 ${
          open ? 'max-h-[5000px] opacity-100' : 'max-h-0 opacity-0'
        }`}
      >
        {children}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Inline suggestion row
// ---------------------------------------------------------------------------

function SuggestionRow({
  suggestion,
  depth,
  onAccept,
  onReject,
}: {
  suggestion: Suggestion
  depth: number
  onAccept: (id: string) => void
  onReject: (id: string) => void
}) {
  if (suggestion.status === 'rejected') return null

  const paddingLeft = depth * 16

  if (suggestion.status === 'accepted') {
    return (
      <div
        className="flex items-center gap-2 py-1 px-2 text-xs border-l-2 border-emerald-500 bg-emerald-500/10 rounded-r-md my-0.5"
        style={{ marginLeft: paddingLeft }}
      >
        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
        <span className="text-emerald-300">{suggestion.description}</span>
      </div>
    )
  }

  return (
    <div
      className="flex items-center gap-2 py-1 px-2 text-xs border-l-2 border-amber-500 bg-amber-500/10 rounded-r-md my-0.5"
      style={{ marginLeft: paddingLeft }}
    >
      <Lightbulb className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span className="text-amber-200 flex-1">{suggestion.description}</span>
      <button
        type="button"
        onClick={() => onAccept(suggestion.id)}
        className="p-0.5 rounded hover:bg-emerald-500/20 text-emerald-400 transition-colors"
        title="Accept suggestion"
      >
        <Check className="w-3.5 h-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onReject(suggestion.id)}
        className="p-0.5 rounded hover:bg-red-500/20 text-red-400 transition-colors"
        title="Reject suggestion"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Field mapping row
// ---------------------------------------------------------------------------

function FieldRow({
  field,
  depth,
  suggestions,
  onAccept,
  onReject,
}: {
  field: FieldMapping
  depth: number
  suggestions: Suggestion[]
  onAccept: (id: string) => void
  onReject: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const paddingLeft = depth * 16
  const bankEntries = Object.entries(field.bankMappings)
  const fieldSuggestions = suggestions.filter(
    (s) => s.type === 'field_mapping' && s.fieldName === field.canonicalName
  )

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full text-left py-1 px-2 rounded-md hover:bg-slate-700/40 transition-colors"
        style={{ paddingLeft }}
      >
        {bankEntries.length > 0 ? (
          open ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
          )
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        <code className="text-sm text-slate-100 font-mono">{field.canonicalName}</code>
        <span className="text-[10px] text-slate-500 font-mono">({field.type})</span>
        {field.required && (
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/25 font-semibold">
            required
          </span>
        )}
        <span className="ml-auto text-[10px] text-slate-600 font-mono">
          {bankEntries.length} bank{bankEntries.length !== 1 ? 's' : ''}
        </span>
      </button>

      {/* Inline suggestions for this field */}
      {fieldSuggestions.map((s) => (
        <SuggestionRow
          key={s.id}
          suggestion={s}
          depth={depth + 1}
          onAccept={onAccept}
          onReject={onReject}
        />
      ))}

      {/* Bank mappings */}
      <div
        className={`overflow-hidden transition-all duration-200 ${
          open ? 'max-h-[2000px] opacity-100' : 'max-h-0 opacity-0'
        }`}
      >
        {bankEntries.map(([bankName, mapping]) => (
          <div
            key={bankName}
            className="flex items-center gap-2 py-0.5 px-2 text-xs border-l border-slate-700/60"
            style={{ marginLeft: (depth + 1) * 16 }}
          >
            <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" />
            <span className="text-slate-400">{bankName}:</span>
            <code className="text-slate-300 font-mono">{mapping.bankField}</code>
            <span className="text-[10px] text-slate-600 font-mono">({mapping.transformation})</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fields section (Input / Output)
// ---------------------------------------------------------------------------

function FieldsSection({
  title,
  icon,
  fields,
  suggestions,
  depth,
  onAccept,
  onReject,
}: {
  title: string
  icon: React.ReactNode
  fields: FieldMapping[]
  suggestions: Suggestion[]
  depth: number
  onAccept: (id: string) => void
  onReject: (id: string) => void
}) {
  // add_field suggestions that match this section
  const addFieldSuggestions = suggestions.filter((s) => s.type === 'add_field')

  return (
    <Section title={title} icon={icon} count={fields.length} depth={depth}>
      <div className="border-l border-slate-700/50" style={{ marginLeft: depth * 16 + 8 }}>
        {fields.map((field) => (
          <FieldRow
            key={field.canonicalName}
            field={field}
            depth={depth + 1}
            suggestions={suggestions}
            onAccept={onAccept}
            onReject={onReject}
          />
        ))}
        {addFieldSuggestions.map((s) => (
          <SuggestionRow
            key={s.id}
            suggestion={s}
            depth={depth + 1}
            onAccept={onAccept}
            onReject={onReject}
          />
        ))}
      </div>
    </Section>
  )
}

// ---------------------------------------------------------------------------
// Bank plan card
// ---------------------------------------------------------------------------

function BankPlanRow({
  plan,
  depth,
  suggestions,
  inputFields,
  outputFields,
  onAccept,
  onReject,
}: {
  plan: BankPlan
  depth: number
  suggestions: Suggestion[]
  inputFields: FieldMapping[]
  outputFields: FieldMapping[]
  onAccept: (id: string) => void
  onReject: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const paddingLeft = depth * 16

  const bankSuggestions = suggestions.filter((s) => s.bankName === plan.bankName)
  const stepSuggestions = bankSuggestions.filter((s) => s.type === 'add_step')
  const authSuggestions = bankSuggestions.filter((s) => s.type === 'change_auth')

  // Count how many fields have a mapping for this bank
  const inputMappedCount = inputFields.filter(
    (f) => plan.bankId in f.bankMappings || plan.bankName in f.bankMappings
  ).length
  const outputMappedCount = outputFields.filter(
    (f) => plan.bankId in f.bankMappings || plan.bankName in f.bankMappings
  ).length

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full text-left py-1.5 px-2 rounded-md hover:bg-slate-700/40 transition-colors"
        style={{ paddingLeft }}
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
        <Landmark className="w-4 h-4 text-slate-400 shrink-0" />
        <span className="text-sm font-medium text-slate-100">{plan.bankName}</span>
        <SecurityBadge type={plan.securityType} />
        <span className="ml-auto text-[10px] text-slate-500 font-mono">
          {plan.steps.length} step{plan.steps.length !== 1 ? 's' : ''}
        </span>
      </button>

      {/* Auth suggestions */}
      {authSuggestions.map((s) => (
        <SuggestionRow
          key={s.id}
          suggestion={s}
          depth={depth + 1}
          onAccept={onAccept}
          onReject={onReject}
        />
      ))}

      <div
        className={`overflow-hidden transition-all duration-200 ${
          open ? 'max-h-[3000px] opacity-100' : 'max-h-0 opacity-0'
        }`}
      >
        <div className="border-l border-slate-700/50" style={{ marginLeft: paddingLeft + 8 }}>
          {/* Steps */}
          {plan.steps.map((step, idx) => (
            <div
              key={idx}
              className="flex items-center gap-2 py-1 px-2 text-xs"
              style={{ paddingLeft: (depth + 1) * 16 }}
            >
              <span className="text-slate-600 font-mono text-[10px] w-10 shrink-0">
                Step {idx + 1}
              </span>
              <MethodBadge method={step.method} />
              <code className="text-slate-300 font-mono text-xs">{step.path}</code>
              <span className="text-slate-500">&mdash;</span>
              <span className="text-slate-400 truncate">{step.description}</span>
            </div>
          ))}

          {/* Step suggestions */}
          {stepSuggestions.map((s) => (
            <SuggestionRow
              key={s.id}
              suggestion={s}
              depth={depth + 1}
              onAccept={onAccept}
              onReject={onReject}
            />
          ))}

          {/* Field mapping summary */}
          <div
            className="flex items-center gap-3 py-1.5 px-2 text-[11px] text-slate-500"
            style={{ paddingLeft: (depth + 1) * 16 }}
          >
            <Hash className="w-3 h-3 shrink-0" />
            <span>
              {inputMappedCount} input field{inputMappedCount !== 1 ? 's' : ''} mapped
            </span>
            <span className="text-slate-700">|</span>
            <span>
              {outputMappedCount} output field{outputMappedCount !== 1 ? 's' : ''} mapped
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function MappingTree({
  toolName,
  toolDescription,
  inputFields,
  outputFields,
  bankPlans,
  suggestions,
  onAcceptSuggestion,
  onRejectSuggestion,
}: MappingTreeProps) {
  const [rootOpen, setRootOpen] = useState(true)

  const handleAccept = useCallback(
    (id: string) => onAcceptSuggestion(id),
    [onAcceptSuggestion]
  )
  const handleReject = useCallback(
    (id: string) => onRejectSuggestion(id),
    [onRejectSuggestion]
  )

  // Split suggestions by relevant section
  const inputSuggestions = suggestions.filter(
    (s) =>
      (s.type === 'field_mapping' &&
        inputFields.some((f) => f.canonicalName === s.fieldName)) ||
      (s.type === 'add_field' && !s.bankName)
  )
  const outputSuggestions = suggestions.filter(
    (s) =>
      s.type === 'field_mapping' &&
      outputFields.some((f) => f.canonicalName === s.fieldName)
  )

  const pendingCount = suggestions.filter((s) => s.status === 'pending').length

  return (
    <div className="bg-slate-900 border border-slate-700/60 rounded-xl overflow-hidden">
      {/* Root node */}
      <button
        type="button"
        onClick={() => setRootOpen((o) => !o)}
        className="flex items-center gap-3 w-full text-left px-4 py-3 hover:bg-slate-800/80 transition-colors"
      >
        {rootOpen ? (
          <ChevronDown className="w-5 h-5 text-slate-400 shrink-0" />
        ) : (
          <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
        )}
        <Wrench className="w-5 h-5 text-blue-400 shrink-0" />
        <span className="font-bold text-slate-100 text-base">{toolName}</span>
        <span className="text-sm text-slate-400 truncate">{toolDescription}</span>
        {pendingCount > 0 && (
          <span className="ml-auto flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/25 shrink-0">
            <Lightbulb className="w-3 h-3" />
            {pendingCount} suggestion{pendingCount !== 1 ? 's' : ''}
          </span>
        )}
      </button>

      {/* Tree body */}
      <div
        className={`overflow-hidden transition-all duration-300 ${
          rootOpen ? 'max-h-[10000px] opacity-100' : 'max-h-0 opacity-0'
        }`}
      >
        <div className="px-2 pb-3 space-y-0.5">
          {/* Border line from root */}
          <div className="border-l border-slate-700/50 ml-6">
            {/* Input Fields */}
            <FieldsSection
              title="Input Fields"
              icon={<ArrowRightLeft className="w-4 h-4 text-emerald-400 shrink-0" />}
              fields={inputFields}
              suggestions={inputSuggestions}
              depth={1}
              onAccept={handleAccept}
              onReject={handleReject}
            />

            {/* Output Fields */}
            <FieldsSection
              title="Output Fields"
              icon={<Database className="w-4 h-4 text-purple-400 shrink-0" />}
              fields={outputFields}
              suggestions={outputSuggestions}
              depth={1}
              onAccept={handleAccept}
              onReject={handleReject}
            />

            {/* Bank Orchestration */}
            <Section
              title="Bank Orchestration"
              icon={<Layers className="w-4 h-4 text-amber-400 shrink-0" />}
              count={bankPlans.length}
              depth={1}
            >
              <div className="border-l border-slate-700/50 ml-6">
                {bankPlans.map((plan) => (
                  <BankPlanRow
                    key={plan.bankId}
                    plan={plan}
                    depth={2}
                    suggestions={suggestions.filter(
                      (s) => s.bankName === plan.bankName || s.bankName === plan.bankId
                    )}
                    inputFields={inputFields}
                    outputFields={outputFields}
                    onAccept={handleAccept}
                    onReject={handleReject}
                  />
                ))}
              </div>
            </Section>
          </div>
        </div>
      </div>
    </div>
  )
}
