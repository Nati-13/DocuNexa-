# DocuNexa 2.0 — Read-Only Login Failure Investigation Report
**Investigation Target:** "Authentication security service is temporarily unavailable. Please try again shortly."
**Date:** November 22, 2026
**Project Directory:** `C:\antigravity\PDF Unit Cutter`
**Repository:** `Nati-13/DocuNexa-`
**Branch:** `feature/shared-support-ticket-system`
**Investigation Mode:** Strict Read-Only (Zero code edits, zero database modifications, zero credential changes)

---

## Executive Summary

When a user attempts to sign in on DocuNexa and enters incorrect credentials (or has an unconfirmed/non-existent account), the login interface displays the following red error banner:

> **"Authentication security service is temporarily unavailable. Please try again shortly."**

An exhaustive, read-only investigation combining runtime log telemetry, static code analysis, and database migration inspection has conclusively pinpointed the exact root cause:

1. **Exact Failed Request & Status:** `POST /api/auth/login` returning **HTTP 503 Service Unavailable** with JSON payload `{ code: "SECURITY_CHECK_UNAVAILABLE", error: "Authentication security service is temporarily unavailable. Please try again shortly." }`.
2. **Timing Relative to Credential Verification:** The failure occurs **AFTER** Supabase Auth checks credentials, specifically inside the **credential-failure branch** (when `signInWithPassword` rejects invalid or non-existent credentials).
3. **Failing Component & Dependency:** The PostgreSQL stored procedure `public.record_failed_login_attempt(text, text, integer)` defined in `supabase/migrations/20261106200000_atomic_account_lockout.sql`.
4. **Exact Error Raised:** PostgreSQL error:
   ```text
   column reference "email" is ambiguous
   ```
5. **Root Cause:** In the PL/pgSQL function `public.record_failed_login_attempt`, the signature declares `RETURNS TABLE (email text, ...)`. This creates an in-scope PL/pgSQL output variable named `email`. When the function executes `INSERT INTO public.account_login_attempts (...) VALUES (...) ON CONFLICT (email) DO UPDATE SET ...`, PL/pgSQL attempts variable substitution on `(email)` in the `ON CONFLICT` clause. Because `email` matches both the return variable and the table column, and `plpgsql.variable_conflict` defaults to `error`, PostgreSQL crashes on execution.
6. **Security Cascading Effect:** DocuNexa's login endpoint is strictly fail-closed. When the atomic stored procedure fails in production/preview, `recordFailedLoginAttempt` returns `unavailable: true` and `persistenceFailed: true`. The API refuses to allow unmonitored authentication failures and returns HTTP 503 instead of HTTP 401 "Invalid email or password".
7. **Impact Scope:** 
   - Affects **all failed login attempts across all accounts** (typos, wrong passwords, non-existent accounts).
   - Valid credentials for registered accounts bypass this failure and successfully log in.
   - However, any typo leads the user to believe the entire authentication service is experiencing an outage.
   - Furthermore, because `record_failed_login_attempt` crashes, failed attempts are never recorded in `account_login_attempts`, completely disabling the 5-attempt account lockout mechanism.

---

## 1. Runtime Telemetry & Log Evidence

Direct inspection of recent Vercel runtime logs for deployment `docunexa-lwkl2ov06-nati-13s-projects.vercel.app` (Deployment ID: `dpl_DDXPrHEMMCa5p14gmdP4Zhb3Wd7L`, Region: `iad1`) captured the exact error logs:

```json
{
  "timestamp": "2026-11-22T06:45:08.269Z",
  "requestId": "nvjjk-1795329905632-152edcbddd78",
  "deploymentId": "dpl_DDXPrHEMMCa5p14gmdP4Zhb3Wd7L",
  "domain": "docunexa-lwkl2ov06-nati-13s-projects.vercel.app",
  "environment": "preview",
  "requestPath": "/api/auth/login",
  "requestMethod": "POST",
  "level": "error",
  "message": "[Production Security Error] Atomic RPC record_failed_login_attempt failed or unavailable: column reference \"email\" is ambiguous"
}
```

An identical log entry was recorded at `2026-11-22T06:38:23.348Z` (`requestId: "nvjjk-1795329501053-0eb9d349c1dc"`).

### Key Takeaways from Telemetry:
- The network connection between Vercel and Supabase is **healthy and operational**.
- The service-role client credentials (`createAdminSupabaseClient()`) are **valid and authenticated**.
- The RPC call reached PostgreSQL and was invoked.
- The PostgreSQL engine itself rejected the query inside the stored procedure with `column reference "email" is ambiguous`.

---

## 2. End-to-End Execution Trace

### Step 1: User Form Submission
- **File:** [LoginForm.tsx](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/login/LoginForm.tsx#L59-L107)
- The user enters their email and password and clicks **Sign In**.
- `handleSubmit` initiates a POST request:
  ```typescript
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  ```

### Step 2: Pre-Authentication Lockout Check (Passed)
- **File:** [route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/auth/login/route.ts#L48-L72)
- The route executes `checkAccountLockoutStatus(cleanEmail)`.
- In `src/lib/auth/loginSecurity.ts` (lines 100–125), `checkAccountLockoutStatus` runs:
  ```typescript
  const { data, error } = await admin
    .from('account_login_attempts')
    .select('failed_attempts, is_locked, locked_at, locked_reason')
    .eq('email', cleanEmail)
    .maybeSingle();
  ```
- This plain SQL `SELECT` executes without error. The account is not locked, so execution proceeds.

### Step 3: Credential Verification (Failed Credentials)
- **File:** [route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/auth/login/route.ts#L74-L86)
- The server client attempts authentication:
  ```typescript
  const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password,
  });
  ```
- If the user entered an incorrect password, mistyped their email, or the user does not exist, Supabase Auth returns an error such as `Invalid login credentials`.
- Line 86 catches this:
  ```typescript
  if (lower.includes('invalid login credentials') || lower.includes('invalid grant') || lower.includes('user not found')) {
    const failureResult = await recordFailedLoginAttempt(cleanEmail, ip);
  ```

### Step 4: Atomic Lockout Recording (Crash Point)
- **File:** [loginSecurity.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/lib/auth/loginSecurity.ts#L210-L255)
- In production and preview environments, `recordFailedLoginAttempt` invokes the atomic PostgreSQL stored procedure:
  ```typescript
  const { data: rpcData, error: rpcError } = await (admin as any).rpc(
    'record_failed_login_attempt',
    {
      p_email: cleanEmail,
      p_ip: ip,
      p_max_attempts: MAX_FAILED_LOGIN_ATTEMPTS,
    }
  );
  ```
- PostgreSQL throws: `column reference "email" is ambiguous`.
- `rpcError` is populated with this message.
- Because `isProduction()` evaluates to `true` on Vercel deployments, lines 247–257 trigger:
  ```typescript
  if (isProduction()) {
    console.error(
      '[Production Security Error] Atomic RPC record_failed_login_attempt failed or unavailable:',
      rpcError?.message || 'No data returned from atomic RPC'
    );
    return {
      isLocked: true,
      failedAttempts: MAX_FAILED_LOGIN_ATTEMPTS,
      remainingAttempts: 0,
      unavailable: true,
      persistenceFailed: true,
      error: rpcError?.message,
    };
  }
  ```

### Step 5: Fail-Closed Response to Client
- **File:** [route.ts](file:///c:/antigravity/PDF%20Unit%20Cutter/src/app/api/auth/login/route.ts#L89-L98)
- Lines 89–98 detect `failureResult.unavailable || failureResult.persistenceFailed`:
  ```typescript
  if ((failureResult.unavailable || failureResult.persistenceFailed) && (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production')) {
    return secureJsonResponse(
      {
        error: 'Authentication security service is temporarily unavailable. Please try again shortly.',
        code: 'SECURITY_CHECK_UNAVAILABLE',
      },
      { status: 503 },
      requestId
    );
  }
  ```
- The route returns HTTP 503.
- `LoginForm.tsx` displays `data.error` in the banner:
  `"Authentication security service is temporarily unavailable. Please try again shortly."`

---

## 3. Deep Root Cause Analysis

### The Flaw in `supabase/migrations/20261106200000_atomic_account_lockout.sql`

Let us examine the exact SQL definition of `record_failed_login_attempt`:

```sql
create or replace function public.record_failed_login_attempt(
  p_email text,
  p_ip text default '127.0.0.1',
  p_max_attempts integer default 5
)
returns table (
  email text,                      -- <--- PL/pgSQL declares OUT variable named "email"
  failed_attempts integer,
  is_locked boolean,
  locked_at timestamptz,
  locked_reason text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_email text;
  v_now timestamptz;
  v_reason text := 'Exceeded maximum 5 consecutive failed login attempts';
begin
  v_clean_email := lower(trim(p_email));
  if v_clean_email is null or v_clean_email = '' then
    raise exception 'Invalid customer email';
  end if;
  v_now := timezone('utc'::text, now());

  return query
  insert into public.account_login_attempts (
    email,
    failed_attempts,
    last_failed_at,
    is_locked,
    locked_at,
    locked_reason,
    last_ip,
    updated_at
  )
  values (
    v_clean_email,
    1,
    v_now,
    (1 >= p_max_attempts),
    case when 1 >= p_max_attempts then v_now else null end,
    case when 1 >= p_max_attempts then v_reason else null end,
    p_ip,
    v_now
  )
  on conflict (email) do update set     -- <--- ERROR: "email" IS AMBIGUOUS!
    failed_attempts = public.account_login_attempts.failed_attempts + 1,
    last_failed_at = v_now,
    is_locked = (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts) or public.account_login_attempts.is_locked,
    locked_at = case
      when (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts) and public.account_login_attempts.locked_at is null
      then v_now
      else public.account_login_attempts.locked_at
    end,
    locked_reason = case
      when (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts)
      then v_reason
      else public.account_login_attempts.locked_reason
    end,
    last_ip = p_ip,
    updated_at = v_now
  returning
    public.account_login_attempts.email,
    public.account_login_attempts.failed_attempts,
    public.account_login_attempts.is_locked,
    public.account_login_attempts.locked_at,
    public.account_login_attempts.locked_reason;
end;
$$;
```

### Why Does PostgreSQL Throw `column reference "email" is ambiguous`?
1. In PostgreSQL PL/pgSQL, `RETURNS TABLE (email text, ...)` implicitly creates output parameters that exist as variables in the function scope.
2. When parsing SQL statements inside the function body, PL/pgSQL attempts variable substitution.
3. In the clause `ON CONFLICT (email)`:
   - PostgreSQL allows bare column names or expressions in conflict targets.
   - Standard SQL syntax forbids table qualification like `ON CONFLICT (public.account_login_attempts.email)`.
   - Therefore, the author left `(email)` unqualified.
   - However, PL/pgSQL detects that `email` could refer to the table column `public.account_login_attempts.email` OR the function output parameter `email`.
   - Because PostgreSQL's default `plpgsql.variable_conflict` setting is `error`, PostgreSQL aborts compilation/execution with:
     `ERROR: column reference "email" is ambiguous (DETAIL: It could refer to either a PL/pgSQL variable or a table column.)`
4. Notice that in the subsequent `RETURNING` clause (lines 74–78), the author explicitly qualified every column:
   `public.account_login_attempts.email`, `public.account_login_attempts.failed_attempts`, etc.
   This demonstrates that the author was aware of the collision risk in `RETURNING`, but did not realize that `ON CONFLICT (email)` also suffered from the exact same PL/pgSQL variable collision.

### Why Did Automated Tests Miss This?
- In `test/auth-lockout-recovery.test.ts` (lines 36–105), the test suite isolates the application using an in-memory mock client:
  ```typescript
  rpc: async (fnName: string, args: any) => {
    if (fnName === 'record_failed_login_attempt') {
      // JavaScript simulated upsert logic
    }
  }
  ```
- In `scripts/verify-production-migrations.ts` (lines 243–272), the migration validator checks catalog reflection:
  - It checks that `proname = 'record_failed_login_attempt'`.
  - It checks that `arg_count = 3` and `arg_types = ['text', 'text', 'int4']`.
  - It checks that `expectedResultType = 'TABLE(email text, failed_attempts integer, ...)'`.
- Because the unit tests mocked the RPC in JavaScript and the catalog validator only checked system catalog metadata, the actual PL/pgSQL query execution plan was never evaluated against a live PostgreSQL instance during CI/CD.

---

## 4. Analysis of Affected Scenarios

| Scenario | Credentials Entered | Pre-Check | Auth Check | Security RPC Triggered | Result Seen by User | HTTP Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Valid Login** | Correct email & correct password | PASS | PASS | `record_successful_login` (Works) | Successful Login | 200 OK |
| **Typo in Password** | Correct email & wrong password | PASS | FAIL | `record_failed_login_attempt` (CRASHES) | "Authentication security service is temporarily unavailable..." | 503 |
| **Wrong Email** | Unregistered / misspelled email | PASS | FAIL | `record_failed_login_attempt` (CRASHES) | "Authentication security service is temporarily unavailable..." | 503 |
| **Locked Account** | Account with 5 failed attempts | FAIL (Locked) | N/A | None | "This account has been locked for security recovery..." | 403 |
| **Service Outage** | Database offline / invalid key | FAIL | N/A | None | "Authentication security service is temporarily unavailable..." | 503 |

### Key Findings:
- **Valid users with correct credentials can log in without encountering this error.**
- **ANY incorrect credential submission triggers HTTP 503 instead of HTTP 401.**
- To any customer or administrator who forgets their password or makes a single typo, the system falsely appears completely broken.
- Brute-force attacks cannot be tracked or locked because the failure persistence mechanism crashes on every failed attempt.

---

## 5. Safest Minimal Repair Recommendations (Awaiting Approval)

To repair this defect completely and permanently without breaking existing verification scripts, catalog signatures, or database constraints, apply the following minimal repair:

### Proposed Fix: Disambiguate Variable Resolution in `record_failed_login_attempt`

We recommend applying **both** of the following PostgreSQL best practices to `supabase/migrations/20261106200000_atomic_account_lockout.sql` and the database:

1. **Add `#variable_conflict use_column`:**
   Instructs the PL/pgSQL compiler that if any identifier matches both a variable and a column name, the column name takes precedence.
2. **Use Constraint-Based Conflict Resolution:**
   Replace `ON CONFLICT (email)` with `ON CONFLICT ON CONSTRAINT account_login_attempts_pkey`. Because `account_login_attempts_pkey` is a constraint name, it can never collide with variable names.

#### Corrected SQL Definition:

```sql
create or replace function public.record_failed_login_attempt(
  p_email text,
  p_ip text default '127.0.0.1',
  p_max_attempts integer default 5
)
returns table (
  email text,
  failed_attempts integer,
  is_locked boolean,
  locked_at timestamptz,
  locked_reason text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  v_clean_email text;
  v_now timestamptz;
  v_reason text := 'Exceeded maximum 5 consecutive failed login attempts';
begin
  v_clean_email := lower(trim(p_email));
  if v_clean_email is null or v_clean_email = '' then
    raise exception 'Invalid customer email';
  end if;
  v_now := timezone('utc'::text, now());

  return query
  insert into public.account_login_attempts (
    email,
    failed_attempts,
    last_failed_at,
    is_locked,
    locked_at,
    locked_reason,
    last_ip,
    updated_at
  )
  values (
    v_clean_email,
    1,
    v_now,
    (1 >= p_max_attempts),
    case when 1 >= p_max_attempts then v_now else null end,
    case when 1 >= p_max_attempts then v_reason else null end,
    p_ip,
    v_now
  )
  on conflict on constraint account_login_attempts_pkey do update set
    failed_attempts = public.account_login_attempts.failed_attempts + 1,
    last_failed_at = v_now,
    is_locked = (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts) or public.account_login_attempts.is_locked,
    locked_at = case
      when (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts) and public.account_login_attempts.locked_at is null
      then v_now
      else public.account_login_attempts.locked_at
    end,
    locked_reason = case
      when (public.account_login_attempts.failed_attempts + 1 >= p_max_attempts)
      then v_reason
      else public.account_login_attempts.locked_reason
    end,
    last_ip = p_ip,
    updated_at = v_now
  returning
    public.account_login_attempts.email,
    public.account_login_attempts.failed_attempts,
    public.account_login_attempts.is_locked,
    public.account_login_attempts.locked_at,
    public.account_login_attempts.locked_reason;
end;
$$;
```

### Why this is the safest possible repair:
- **Preserves Exact Return Type Shape:** The return type remains `TABLE(email text, failed_attempts integer, is_locked boolean, locked_at timestamptz, locked_reason text)`.
- **Zero Impact on `EXPECTED_SECURITY_FUNCTIONS`:** The catalog validator in `scripts/verify-production-migrations.ts` will continue to validate 100% PASS.
- **Zero Impact on TypeScript/Next.js Code:** No changes to API routes or frontend code are needed.
- **Immediate Restoration of Standard Behavior:**
  - Failed credentials will immediately return HTTP 401: `Invalid email or password. Please verify your credentials and try again. (Remaining attempts: X)`.
  - Brute force lockout (5 attempts -> HTTP 403 `ACCOUNT_LOCKED`) will function normally.
  - The misleading HTTP 503 "Authentication security service is temporarily unavailable" will only appear during genuine catastrophic database downtime.

---

## 6. Next Steps & Approval Gate

In accordance with strict project instructions:
- **No changes have been made to source code, migrations, database records, or production configurations.**
- We await explicit approval from the repository owner before applying any database migration or code updates.
