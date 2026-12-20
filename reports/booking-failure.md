# FAULTLINE failure 66af98bc-f2f3-42e1-ba27-50036600c35c

- Invariant: **booking-exclusive-equipment-timeslot** — confirmed_bookings(equipment, timeslot) <= 1
- Affected replicas: client-a, client-b
- First violation event index: 4
- Events: 5 original, 4 minimized (1 removed)
- Candidate replays: 10; globally minimal: no
- Initial fingerprint: `872c6ac11b9160241867df6622cb377ad13e36dd18598b30582693b450db3ebd`
- Failure fingerprint: `a13f25472e5c64149a4633b7b2cd55617bde2b3b23a915d2ce0585cdf4e38441`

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
