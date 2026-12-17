# Authentication

Users sign in on Keycloak's own pages. The frontend never sees a password: it sends the browser to
Keycloak with the OpenID Connect authorization code flow and PKCE, and gets tokens back for the
code. Signing up, resetting a forgotten password and changing a password happen on Keycloak's pages
too.

## Flow

1. **`/login`** (`LoginPage`) offers *Sign In*, *Log in with KIT account* and *Sign Up*. Each sends
   the browser to Keycloak (`AuthService.login`):
   - *Sign In*: Keycloak's login page, which also links to its forgot-password page;
   - *Log in with KIT account*: the same with `kc_idp_hint=kit`, which skips straight to the KIT
     login;
   - *Sign Up*: Keycloak's registration page (`/protocol/openid-connect/registrations`).

   Before leaving, the frontend creates a random `state` and a PKCE code verifier and keeps them in
   `localStorage` under `auth.pending_login.<state>` for up to an hour, together with the page to
   return to. `localStorage` is shared by the browser's tabs, so a sign-in that Keycloak finishes
   in another tab (the one the e-mail verification link opened) can still be completed. A
   protected page that sends a signed-out user to `/login` passes itself along, so the user lands
   there again.
2. Keycloak sends the browser back to **`/login/callback?code=...&state=...`** (`LoginCallback`).
   The frontend looks up the pending login for `state`, exchanges the code and the code verifier
   at Keycloak's token endpoint (`AuthService.completeLogin`), loads the user from the backend
   (`GET /api/v1/users`, or from the token's claims if that fails) and continues at the page the
   user started from. The pending login is single-use. A response whose `state` matches nothing
   (forged, or used already, e.g. after pressing Back) shows an error, unless the browser is
   signed in already; then the app just continues. Keycloak's `authentication_expired` answer
   (the sign-in was finished in another tab) starts the sign-in once more, which Keycloak's
   session completes at once.
3. While the app is open, `useTokenRefresh` refreshes the access token at Keycloak's token endpoint
   shortly before it expires. API calls do the same on demand (`AuthService.ensureValidToken`) and
   retry once after a `401`. If Keycloak refuses the refresh token (the session ended), the user is
   signed out; if Keycloak can't be reached, the tokens are kept for the next try.
4. **Log out** (`AuthService.logout`) removes the tokens and POSTs the ID token to Keycloak's
   end-session endpoint (a form, so the token stays out of the browser history and access logs),
   which ends the Keycloak session and returns to `/login`.
5. **Change password** (profile page and user menu) sends the browser to Keycloak with
   `kc_action=UPDATE_PASSWORD` and back to the same page afterwards.

E-mail verification is Keycloak's job as well (the realm's *Verify email* setting); there is no
code page in the app any more, and the profile's "Email Verified" shows the token's
`email_verified` claim. `/auth` and `/verify-otp` only redirect, for old links.

## Configuration

| Variable | Default | Meaning |
|---|---|---|
| `REACT_APP_KEYCLOAK_URL` | `REACT_APP_KEYCLOAK_BASE_URL` (or `REACT_APP_API_BASE_URL`) + `/auth` | Keycloak's public URL including its path, e.g. `http://localhost:7668` or `https://mwa.sdq.kastel.kit.edu/auth` |
| `REACT_APP_KEYCLOAK_REALM` | `methodologist` | Realm |
| `REACT_APP_KEYCLOAK_CLIENT_ID` | `methodologist-frontend` | Public client with PKCE (`S256`) |

The redirect addresses come from the page's own origin: `<origin>/login/callback` after signing in
and `<origin>/login` after logging out. The client must allow both as redirect URIs and the origin
as web origin. The realm in
[VitruvAuthService](https://github.com/vitruv-tools/VitruvAuthService) sets up
`methodologist-frontend` that way, for `METHODOLOGIST_FRONTEND_URL` and
`METHODOLOGIST_FRONTEND_ALT_URL`.

`REACT_APP_KEYCLOAK_URL` must be exactly the shared Keycloak's `KEYCLOAK_HOSTNAME`, path
included: Keycloak builds its pages' links and limits its cookies to that path.
`.env.production` and `.env.staging` set it to `<host>/auth`, where the KIT login reached
Keycloak so far.

Signing in needs Web Crypto, so the app must run over HTTPS or on `localhost`.

## Rollout

This frontend needs the shared Keycloak from VitruvAuthService; the old Keycloak has no
`methodologist-frontend` client. When switching:

- `KEYCLOAK_HOSTNAME` equals `REACT_APP_KEYCLOAK_URL` (see above), and the proxy in front passes
  that URL's `/realms/` and `/resources/` (the login pages' CSS and JavaScript) on to Keycloak
  (Vitruv-UI-Methodologist#785 covers this repository's nginx).
- Sign-up and password reset now happen only on Keycloak's pages, so the realm needs
  `REGISTRATION_ALLOWED=true`, `VERIFY_EMAIL=true` (after marking existing users' addresses as
  verified) and `RESET_PASSWORD_ALLOWED=true`, with working SMTP. With registration off, the
  *Sign Up* button leads to Keycloak's "Registration not allowed" page.

## Local development

Run the shared Keycloak from VitruvAuthService (`compose.local.yaml`, at `http://localhost:7668`,
with Mailpit for its e-mails), and in `.env.local`:

```bash
REACT_APP_KEYCLOAK_URL=http://localhost:7668
```

The Keycloak in the backend's `docker-compose.yaml` has no `methodologist-frontend` client.

## Token storage

`localStorage` holds the session; `AuthService.signOut()` removes all of it:

| Key | Content |
|---|---|
| `auth.access_token`, `auth.access_expires_at` | Access token and its expiry (epoch ms) |
| `auth.refresh_token`, `auth.refresh_expires_at` | Refresh token and its expiry (epoch ms) |
| `auth.id_token` | ID token, sent as `id_token_hint` when logging out |
| `auth.expires_in`, `auth.refresh_expires_in`, `auth.token_type`, `auth.session_state`, `auth.scope`, `auth.not_before_policy` | The rest of Keycloak's token response |
| `auth.user` | The signed-in user, cached |

`auth.pending_login.<state>` holds a sign-in between leaving for Keycloak and the callback;
`signOut()` leaves these alone, they expire after an hour.

## Using it in code

```typescript
import { useAuth } from './contexts/AuthContext';
import { AuthService } from './services/auth';
import { apiService } from './services/api';

const { user, isAuthenticated, login, signOut } = useAuth();

await login();                        // Keycloak's login page
await login({ idpHint: 'kit' });      // straight to the KIT login
await login({ register: true });      // Keycloak's sign-up page
signOut();                            // logs out here and at Keycloak

const token = await AuthService.ensureValidToken();   // refreshed if needed
const projects = await apiService.authenticatedRequest('/api/v1/vsums/find-all');
```
