# Phase 1 — Foundation and Accounts

Status: in progress  
Requirements source: WASL approved Arabic specification, pages 2–3 and 12–13.

## 1. Scope from the approved specification

### Platform and infrastructure baseline
- Target clients: Android, iOS, and Web.
- Hosting location: Hetzner only.
- Container/service management: Coolify.
- Data services named in the specification: PostgreSQL and Redis.
- Realtime transport: WebSocket.
- Calling/signaling foundation: WebRTC and STUN/TURN.
- Mobile push delivery: Apple APNs and Firebase Cloud Messaging (FCM).
- Plan for backup, monitoring, security, and scaling before launch.

### Registration and sign-in
- Support sign-in using Google.
- Support phone-number registration/sign-in without exposing the phone number to other users.
- Support email registration/sign-in.
- Support Apple sign-in as a separately configurable option, subject to the product decision recorded in the specification.
- On first successful login, create the WASL user profile.
- Profile completion includes name, profile photo, and bio.

### Account lifecycle and sessions
- Provide secure session and linked-device management.
- Provide a secure account-recovery flow.
- Do not force sign-out from other devices unless the user explicitly chooses it.
- Do not require phone-number visibility for account discovery or profile display.

## 2. Phase 1 implementation sequence
1. Confirm the application architecture and runtime choices without changing the product requirements.
2. Establish repository structure, environment configuration, and local development instructions.
3. Establish the database schema and migration workflow.
4. Implement authentication provider integration and account creation.
5. Implement profile creation and unique WASL identity foundations.
6. Implement session/device management and account recovery.
7. Add automated tests for registration, login, recovery, and session behavior.
8. Document deployment to Hetzner through Coolify; keep secrets outside Git.

## 3. Decisions that must not be guessed
The specification does not prescribe a specific programming language, backend framework, mobile framework, web framework, ORM, or authentication vendor. These must be selected deliberately before framework-specific application code is introduced.

## 4. Security requirements
- Store secrets only in deployment environment configuration or a secrets manager, never in source control.
- Protect credentials and session tokens.
- Validate inputs server-side.
- Apply rate limits and abuse protection to authentication and recovery endpoints.
- Avoid leaking whether a phone number or email is registered.
- Log security-relevant events without logging passwords, tokens, or private message content.

## 5. Acceptance criteria
- A new user can register through each enabled provider.
- A successful first login creates one consistent WASL account and profile.
- Users can manage active sessions and linked devices.
- Account recovery is secure and does not disclose private identifiers.
- Automated tests cover success, invalid input, duplicate identity, expired session, and recovery cases.
- The deployment can be reproduced on Hetzner/Coolify without committing secrets.

## 6. Out of scope for this phase
Messaging, calls, Stories, LIVE, REELS, communities, business accounts, AI features, and administration are later phases in the approved roadmap. Phase 1 must leave a sound foundation for them without prematurely implementing them.
