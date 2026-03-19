# ADR-004: Adapter Pattern for Heterogeneous Authentication

## Status
Accepted

## Context
The mock banking ecosystem that BankBridge targets uses at least ten distinct security mechanisms:

| Bank | Primary Auth | Secondary Auth |
|------|-------------|----------------|
| Chase Mock | OAuth 2.0 (authorization code) | PKCE |
| Wells Fargo Mock | OAuth 2.0 (client credentials) | Request signing |
| Bank of America Mock | JWT bearer tokens | -- |
| Citi Mock | mTLS (mutual TLS) | API key header |
| Capital One Mock | HMAC-SHA256 request signing | Nonce + timestamp |
| US Bank Mock | API key + secret | -- |
| PNC Mock | Basic authentication | IP allowlisting |
| TD Bank Mock | OAuth 2.0 + refresh tokens | Scope-based access |
| Ally Mock | JWT with custom claims | -- |
| Discover Mock | OAuth 2.0 (device code) | -- |

Each mechanism requires different request transformations: OAuth needs token management and refresh logic, mTLS requires certificate handling, HMAC signing computes request digests with specific canonicalization rules, and so on. The connector runtime must authenticate to any of these banks transparently -- the business logic of "get account balance" should not care whether the underlying bank uses OAuth or HMAC.

Additionally, new mock banks or authentication schemes may be added over time, and the security layer must accommodate them without modifying existing code.

## Decision
Define a `SecurityAdapter` interface that all authentication implementations conform to:

```typescript
interface SecurityAdapter {
  authenticate(config: SecurityConfig): Promise<AuthResult>;
  applyToRequest(request: HttpRequest, auth: AuthResult): Promise<HttpRequest>;
  refresh(auth: AuthResult): Promise<AuthResult>;
  revoke(auth: AuthResult): Promise<void>;
  isExpired(auth: AuthResult): boolean;
}
```

Each authentication mechanism has its own implementation: `OAuth2Adapter`, `JwtBearerAdapter`, `MtlsAdapter`, `HmacAdapter`, `ApiKeyAdapter`, `BasicAuthAdapter`, etc. A `SecurityAdapterFactory` instantiates the correct adapter based on the bank's `SecurityConfig`:

```typescript
class SecurityAdapterFactory {
  create(config: SecurityConfig): SecurityAdapter;
}
```

The runtime engine calls `factory.create(bankConfig.security)` to obtain the appropriate adapter, then uses the uniform interface for authentication and request signing. Token caching, refresh scheduling, and credential storage are handled within each adapter implementation.

## Alternatives Considered

### Monolithic Security Module
A single class with conditional branches (`if oauth ... else if hmac ... else if mtls ...`) handling all authentication types. This is simpler initially but violates the open-closed principle: adding a new auth type requires modifying the central class, increasing the risk of breaking existing mechanisms. The class inevitably grows large and difficult to test, since testing HMAC logic requires setting up the entire security module including unrelated OAuth code paths.

### Middleware Chain (Express/Fastify Style)
Model authentication as a middleware pipeline where each step checks if it can handle the request and either processes it or passes it along. This pattern works well for HTTP server middleware but is less natural for outbound request authentication. The ordering semantics of middleware chains add complexity when authentication is a single, well-defined step rather than a pipeline of optional transformations.

### Strategy Pattern with External Configuration
Similar to the adapter pattern but driven entirely by external configuration files (YAML/JSON) that describe the authentication steps declaratively. A generic executor interprets the configuration and performs the authentication. This maximizes flexibility but pushes complexity into the configuration format, which must be expressive enough to handle certificate loading, HMAC canonicalization, and token refresh -- essentially creating a DSL for authentication. Debugging configuration errors is harder than debugging TypeScript code.

## Consequences

### Positive
- Adding a new authentication mechanism requires only implementing the `SecurityAdapter` interface and registering it with the factory -- no existing code changes
- Each adapter is testable in complete isolation with its own unit tests and mocked HTTP responses
- The runtime engine is fully decoupled from authentication details; it works with the uniform interface
- TypeScript's type system enforces that all adapters implement every required method
- Security-sensitive code (credential handling, token storage) is contained within each adapter rather than spread across the codebase
- Adapters can be composed: an `OAuth2WithPkceAdapter` can wrap an `OAuth2Adapter` to add PKCE support

### Negative
- More files and classes than a simpler conditional approach, which may feel like over-engineering for a small number of auth types
- The `SecurityAdapter` interface must be general enough to accommodate all mechanisms, which may lead to no-op implementations for methods that do not apply (e.g., `refresh()` for API key auth returns the same `AuthResult`)
- Factory registration requires maintaining a mapping from configuration types to adapter classes
- Complex authentication flows that involve multi-step interactions (e.g., OAuth device code with polling) may strain the interface's single `authenticate()` method, potentially requiring internal state management within the adapter

## Date
2026-03-18
