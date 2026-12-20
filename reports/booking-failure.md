# FAULTLINE failure 2b45229d-fd1e-41dd-867d-c10d3ed26b6a

- Invariant: **booking-exclusive-equipment-timeslot** — confirmed_bookings(equipment, timeslot) <= 1
- Affected replicas: client-a, client-b
- First violation event index: 4
- Events: 5 original, 4 minimized (1 removed)
- Candidate replays: 10; globally minimal: no
- Initial fingerprint: `484444960917d37d7b058e9ab488aeb69e8819e986509714f5863ba49aab240b`
- Failure fingerprint: `0ed83d486ef5001d86c2cdea749d6d361ffa70b3e74d492a5a4f96eba87c3e8b`

## Original history

```json
[
  {
    "type": "partition",
    "a": "client-a",
    "b": "client-b"
  },
  {
    "type": "booking-local",
    "replica": "client-a",
    "requestId": "r-a",
    "equipment": "drill-7",
    "timeslot": "2030-06-01T10:00Z"
  },
  {
    "type": "booking-local",
    "replica": "client-b",
    "requestId": "r-b",
    "equipment": "drill-7",
    "timeslot": "2030-06-01T10:00Z"
  },
  {
    "type": "booking-confirm",
    "replica": "client-a",
    "requestId": "r-a"
  },
  {
    "type": "booking-confirm",
    "replica": "client-b",
    "requestId": "r-b"
  }
]
```

## Minimized history

```json
[
  {
    "type": "booking-local",
    "replica": "client-a",
    "requestId": "r-a",
    "equipment": "drill-7",
    "timeslot": "2030-06-01T10:00Z"
  },
  {
    "type": "booking-local",
    "replica": "client-b",
    "requestId": "r-b",
    "equipment": "drill-7",
    "timeslot": "2030-06-01T10:00Z"
  },
  {
    "type": "booking-confirm",
    "replica": "client-a",
    "requestId": "r-a"
  },
  {
    "type": "booking-confirm",
    "replica": "client-b",
    "requestId": "r-b"
  }
]
```

## Recorded facts and inferred explanation

Recorded event history and fingerprints are engine facts. Root cause: Concurrent state changes were accepted before communication could reconcile them. (inferred).

## Deterministic reproduction

Load this JSON report and replay failure.minimizedSchedule from failure.initial.
