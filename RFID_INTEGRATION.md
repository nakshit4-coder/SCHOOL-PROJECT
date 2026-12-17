# RFID Hardware & Attendance Integration Guide

## Hardware Deliverables
- **Two Custom ESP32 + RC522 RFID Reader/Writer Devices** (`RIS-GATE-01` and `RIS-GATE-02` seeded by default; additional devices can be registered in the RFID Portal).
- Firmware template is downloadable directly from `GET /api/rfid/esp32-firmware` (`ris_esp32_rfid_reader.ino`).

## Authentication & Endpoints
Devices authenticate every request with headers:
- `X-Device-Code`: e.g. `RIS-GATE-01`
- `X-Device-Key`: Raw provisioned key (`ris_rfid_...`), verified against SHA-256 `api_key_hash` in PostgreSQL.

| Endpoint | Purpose |
| :--- | :--- |
| `POST /api/rfid/devices/heartbeat` | Updates `lastHeartbeatAt` and reports current `directionMode`. |
| `POST /api/rfid/attendance` | Processes a single real-time card tap (`eventUuid`, `cardUid`, `eventTimestamp`, `eventType`). |
| `POST /api/rfid/attendance/batch` | Synchronizes queued offline scans (`events[]`) idempotently by `eventUuid`. |

## Attendance & Card Lifecycle Rules
1. **120-Second Duplicate-Tap Cooldown**: Repeated taps within 120 seconds (`isDuplicateTap`) are logged as `duplicate_cooldown` without corrupting entry/exit timestamps.
2. **Entry/Exit Pairing & Late Cutoff**: First daily tap records `entryTime` and evaluates `late` vs `present` against `schools.lateArrivalCutoff` (default `08:30`); subsequent taps in `auto`/`exit` mode record `exitTime`.
3. **Lost Card Replacement**: `POST /api/rfid/cards/:id/replace-lost` atomically marks the old card `lost`, issues the replacement UID, and logs the full transition in `rfid_card_history`.
4. **Development Simulator**: Enabled strictly when `schools.demoMode === true` (`POST /api/rfid/simulator/tap`).
