# Workflow repairs and local verification

The patient, doctor and administrator portals are separate Vite builds. All use the FastAPI service in server. The standalone amruni-backend directory is historical and is not part of the tested deployment. The former Express SMS service and simulated call screen have been removed. Legacy video URLs open the waiting room. A meeting opens in the configured external service.

## Running the checks

From the repository root, use Python 3.12 with server/requirements.txt installed, Node 24, npm and Microsoft Edge. The browser test also supports QA_BROWSER=chrome when Chrome is installed.

    npm --prefix amruni-app ci
    npm --prefix amruni-app run lint
    npm --prefix amruni-app run typecheck
    npm --prefix amruni-app run build:all
    node --test amruni-app/tests/*.test.js
    python -m unittest discover -s server/tests -v
    python scripts/browser_test.py

Use a clean development environment without production secrets or DB_PATH for unit tests. The browser runner creates a disposable database and runs a loopback API with synthetic OTP accounts. Browser requests for the API are routed locally. Other external resources are blocked. It skips API startup model warmup and service workers. It uses the patient API for sign-in and onboarding setup. It drives the doctor and admin sign-in screens directly.

The mobile viewport checks patient settings, feedback persistence requests, adding and removing emergency contacts, doctor selection, sharing preference, chat checkout, summary status, popup failure and cancellation. A second booking lets the doctor save a record and the patient download a PDF and rate the consultation. The route smoke checks assert each requested path renders text. They do not exercise every control or state.

## Deployment decisions

- Configure the API URL for each build. Keep credentials out of Vite variables. See server/.env.example for SMS settings. Without automatic SMS, the client attempts to open manual SMS drafts. Devices can block those drafts. A provider accepting an SMS does not establish delivery. A hospital is never contacted automatically.
- Production requires Razorpay credentials for payments. Use a sandbox to test checkout, settlement and refunds before enabling real transactions. A missing provider reference, ambiguous response or processing refund remains refund_pending. Reconcile these records against the provider before retrying. No automatic reconciliation job is included.
- Admin login is on the admin deployment. The patient Settings menu omits the old internal admin link and the unimplemented hospital association control. Privacy reuses the onboarding data notice in read-only mode. In-app ratings and feedback retain the latest response per account and kind. There is no staff feedback inbox yet.
- Reminders require a running page. Closed-browser push, live carrier delivery, external call media, physical-device permissions and full admin CRUD need separate verification.
