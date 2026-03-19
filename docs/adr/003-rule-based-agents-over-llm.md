# ADR-003: Rule-Based Agents with Planned LLM Integration

## Status
Accepted

## Context
BankBridge's agent system handles three core tasks: (1) discovering banking API endpoints from documentation or OpenAPI specs, (2) analyzing natural language user intents to determine which banking operations to invoke, and (3) generating connector code that normalizes across different bank APIs.

These tasks sit on a spectrum from structured to unstructured. Parsing an OpenAPI spec is highly structured -- the format is well-defined and a deterministic parser handles it reliably. Interpreting a user request like "move $500 from checking to savings at Chase" requires understanding intent, extracting entities, and mapping them to specific API operations -- a task where LLMs excel. Generating connector code falls in between: templates handle the boilerplate, but adapting to unusual API patterns benefits from flexible reasoning.

The initial implementation needed to be reliable, fast, testable, and free of external API costs during development. At the same time, the architecture should not preclude LLM integration when the project reaches a stage where semantic understanding adds clear value.

## Decision
Implement the current agent system using rule-based approaches:

- **Discovery Agent**: Pattern matching against OpenAPI/Swagger specs and HTML documentation. Keyword extraction identifies endpoint purposes (e.g., URLs containing "balance", "transfer", "payment" are tagged with corresponding capabilities). Heuristics map common REST patterns to semantic categories.

- **Intent Agent**: Keyword and regex-based intent classification. A dictionary maps terms like "balance", "check", "how much" to the `ACCOUNT_BALANCE` intent. Entity extraction uses pattern matching for amounts, account types, and bank names. Ambiguous inputs fall back to prompting the user for clarification.

- **Builder Agent**: Template-based code generation using Handlebars templates. The knowledge graph provides parameter mappings and endpoint metadata; templates produce TypeScript connector classes with appropriate authentication, request transformation, and response normalization.

Each agent implements a common `Agent` interface with `analyze()` and `execute()` methods. This interface is designed to accommodate both rule-based and LLM-backed implementations.

**Planned LLM integration** (not yet implemented):
- Wrap Claude API calls behind the same `Agent` interface
- Use LLM for semantic similarity when rule-based matching fails (e.g., understanding that "show me my money" means account balance)
- LLM-assisted connector generation for APIs with unusual patterns that templates do not cover
- Rule-based agents serve as fallback when the LLM is unavailable, slow, or returns low-confidence results
- A confidence threshold determines whether to use the rule-based result or escalate to the LLM

## Alternatives Considered

### LLM-First Architecture
Build all agents around Claude or GPT-4 API calls from the start. Every intent analysis, endpoint classification, and code generation task goes through the LLM. This provides maximum flexibility and handles edge cases well, but introduces API costs for every operation, non-deterministic outputs that complicate testing, latency on every agent action, and a hard dependency on external service availability. For development and testing, where agents run hundreds of times, the cost and latency are prohibitive.

### Hybrid from Day One
Implement both rule-based and LLM-backed agents simultaneously with a routing layer. This provides the best of both approaches immediately but doubles the implementation effort, requires maintaining two code paths from the start, and adds complexity before the project has validated its core architecture. Premature abstraction risks building the wrong routing heuristics.

### Embedding-Based Semantic Search (without Full LLM)
Use pre-computed embeddings (e.g., sentence-transformers) for intent matching and endpoint similarity, without calling a full LLM. This provides semantic understanding at lower cost and latency than full LLM calls. However, it still requires model hosting or API access, adds a machine learning dependency to the stack, and does not help with code generation. It occupies a middle ground that does not clearly outperform either simpler rule-based or more capable full-LLM approaches.

## Consequences

### Positive
- Fully deterministic: identical inputs always produce identical outputs, simplifying testing and debugging
- Zero external dependencies or API costs during development and testing
- Sub-millisecond agent response times for rule-based matching
- The `Agent` interface makes LLM integration a matter of adding new implementations, not restructuring the system
- Rule-based agents serve as a reliable baseline and fallback for the planned LLM integration
- Test suites can validate agent behavior with simple assertions rather than fuzzy matching

### Negative
- Rule-based intent matching fails on paraphrases and colloquial language (e.g., "show me my money" does not match any keyword rules for account balance)
- Discovery agents cannot handle non-standard API documentation formats without adding new patterns manually
- Template-based code generation produces rigid output that may need manual adjustment for unusual APIs
- The keyword dictionary and pattern library require ongoing manual maintenance as new banking terms and patterns are encountered
- Until LLM integration is implemented, the system cannot handle truly ambiguous or novel user requests

## Date
2026-03-18
