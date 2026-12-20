# FAULTLINE failure 53bd24f2-2a10-4fae-b90a-ceda54583fd3

- Invariant: **booking-exclusive-equipment-timeslot** — confirmed_bookings(equipment, timeslot) <= 1
- Affected replicas: client-a, client-b
- First violation event index: 4
- Events: 5 original, 4 minimized (1 removed)
- Candidate replays: 10; globally minimal: no
- Initial fingerprint: `3194bba4af18401a841cbc1e73aa7d204437944ab0b93c302bc1dc77304e947e`
- Failure fingerprint: `65a1b3500513fe3d88f15bd69c269f801565f0ee53cd53181a16d99b1ab2f60c`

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
