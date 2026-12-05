# Stellar RAMS Integration Notes

Last updated: 2026-11-29

Stellar RAMS (Rumy Technologies) provides cloud-synchronized biometric attendance management. Attendance machines connect directly to the Stellar RAMS cloud via WiFi/cellular; our application interacts exclusively with the cloud REST/JSON API endpoint.

## 1. Endpoint & Authentication

- **API Endpoint:** `https://rumytechnologies.com/rams/json_api`
- **HTTP Method:** `POST`
- **Content-Type:** `application/json`
- **Security:**
  - `auth_user`: Organization account identifier.
  - `auth_code`: Secret authorization code. Must be stored encrypted server-side only and never logged or exposed in frontend clients (only masked `auth_code_last4` is returned to the UI).

### Base Request Envelope

```json
{
  "operation": "<operation_name>",
  "auth_user": "<username>",
  "auth_code": "<secret_code>"
}
```

## 2. Supported Operations

| Operation | Purpose | Notes |
| :--- | :--- | :--- |
| `fetch_device_detail` | List registered machines & connection status | Returns device name, device ID, last connected timestamp |
| `fetch_log` | Retrieve raw attendance punches | Supports incremental paging via `access_id` |
| `fetch_user_list` | Read enrolled biometric profiles | Used for matching registration IDs |
| `add_user` | Create a new device user | The only write. Sent only by "Add to Machine", once, and only for an ID not in the last synced user list |

Sync (scheduled, "Sync Now" and history import) uses the read operations only. Deleting a mapping in
the app changes the app database only.

### Disallowed / Banned Operations

The following destructive operations available in the Stellar RAMS API are **explicitly banned** from our system:
- `remove_user_from_device` (never wipe terminal user databases automatically)
- `delete_permanently` (never purge cloud audit logs remotely)

## 3. Rate Limiting & Concurrency

Stellar allows at most 1 request per 5 minutes per IP address; exceeding it blocks the IP.

- Every request goes through `StellarClient._post`, which records its time in
  `stellar_last_request.json` (in `LOG_DIR`, shared by web and cron processes) and refuses another
  one for 301 seconds with `rate_limited` and the Dhaka retry time. Nothing is ever retried.
- One sync sends one request: `fetch_log`, or `fetch_user_list` in its place when the user list is
  55 minutes old and the previous request was `fetch_log`.
- The status endpoint and the Fingerprint page send nothing; they show stored data.
  `fetch_device_detail` is no longer used by the app.
- `STELLAR_CLIENT=disabled` refuses every request.

### Cron

```cron
*/5 * * * * cd <app root> && <venv python> manage.py sync_stellar --company istiak-ads >> <log file> 2>&1
```

A run that arrives up to 90 seconds before the guard opens waits for it. `--company` is required
when more than one company exists. Run only one schedule per IP address.

### Add to Machine

"Add to Machine" makes one RAMS call (`add_user`), through the same guard. It checks the ID against
the user list stored by sync and local punches, and sends nothing when that list is missing, empty or
older than 70 minutes. A successful add is recorded locally. An unconfirmed add marks the list stale,
so a new list is needed before a retry. A user enrolled on the device after the latest list sync is
not seen until the next one.

## 4. Punch Ingestion & Work Hours Calculation

- **Timezone:** All timestamps from Stellar RAMS are localized in Bangladesh Standard Time (`Asia/Dhaka`, UTC+6).
- **First & Last Punch Rule:**
  - **Check-in:** First registered punch of the calendar day.
  - **Check-out:** Last registered punch of the calendar day.
- **Employee Matching:** Employees in Istiak Ads Management are linked to biometric records via an `attendance_id` field corresponding to Stellar's `registration_id`.
- **Incremental Paging:** Punch ingestion queries pass the highest previously synced `access_id` to retrieve only newly recorded punches.

## 5. API Response Quirks & Normalization

1. **Typo in User List Key:** User list responses contain `"registraton_id"` (missing the letter 'i'). The normalization layer must map both `registraton_id` and `registration_id`.
2. **Numeric-Keyed Device Object:** `fetch_device_detail` returns an object with numeric string keys (`"0"`, `"1"`, `"2"`) rather than a native JSON array. The parser must normalize this to `Object.values(response.devices)`.
3. **Unpadded Time Formats:** Time strings from terminals may lack leading zeros (e.g. `"8:50:37"` instead of `"08:50:37"`). The parser must pad single-digit hour representations.
4. **Trailing Whitespace in Unit Names:** Machine and unit names frequently contain trailing or double spaces (e.g. `"HQ Reception   "`). All string fields must be trimmed.
5. **Access ID Type Discrepancies:** `access_id` can be returned as either a string (`"10492"`) or an integer (`10492`). It must always be parsed to a BigInt / integer for pagination cursor comparisons.
