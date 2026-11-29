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

- **5-Minute Rate Limit:** Stellar enforces a strict cooldown of maximum 1 request per 5 minutes per IP address. Exceeding this quota triggers an IP block.
- **Serialized Job Queue:** All server-side sync jobs and test calls must run through a single serialized queue guarded by a Redis/DB mutex ensuring at least 300 seconds between upstream API calls.
- **Client Guard:** The frontend UI enforces a 5-minute countdown on the "Run again" connection test button.

### Add to Machine

"Add to Machine" makes one RAMS call (`add_user`). It checks the ID against the user list stored by
the latest sync and local punches, and sends nothing when that list is missing, empty or older than
70 minutes. A successful add is recorded locally. An unconfirmed add marks the list stale, so a new
sync is needed before a retry. A user enrolled on the device after the latest list sync is not seen
until the next one.

### Known gaps against the limit

The limit above is not enforced everywhere. One sync run can call `fetch_log` and then
`fetch_user_list`, failed reads are retried up to 3 times, the status endpoint calls
`fetch_device_detail` on each load, and no shared 300-second guard covers all calls.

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
