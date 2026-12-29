# Pre-Arrival International Flight Info

A web app where guests with an upcoming international resort stay submit their arrival flight, so the
resort can plan the airport pickup. Guests sign in with Google or open a sign-in link, see the
trips that still need flight details first, and can edit what they sent or say that they don't need a
pickup. Resort staff get their own page with the pickups coming up.

Built with Angular 22, Firebase Authentication, Cloud Firestore and Cloud Functions (Node.js 22). All
reservations are made up; there is no real guest data in this repository.

## Run it locally

You need **Node.js 22 or newer** and **Java 21 or newer** (for the Firestore emulator). You don't need
a Firebase account.

```bash
npm install
npm run dev:emulator
```

Open <http://localhost:4200> once the terminal says the Angular server is ready. The script starts the
Firebase emulators, adds the demo data and serves the app. It uses ports 4000, 4200, 5001, 8080 and 9099,
and tells you if one is taken.

Choose **Sign in with Google** and pick a demo account from the emulator's list:

| Account | What it shows |
| --- | --- |
| `traveler@example.com` | Six trips: five that need flight details and one already confirmed. The **Resort Arrivals** menu opens every resort's page, and **Admin** lists all reservations |
| `reviewer@example.com` | A first sign-in, which creates the same six trips under another name. Has the menu too |
| `notrips@example.com` | The "no upcoming trips" page |
| `resort@example.com` | Staff of Villa Del Palmar Cabo. Signing in opens its arrivals, and no other resort's |
| **Add new account** | A visitor who is on no list. Gets one trip in the name you enter, a week before check-in and without flight details, and no tester pages |

To follow one booking through, submit the traveler's Villa Del Palmar Cabo flight, then choose that
resort from the menu: the booking has moved from "Waiting for Flight Details" to "Upcoming Pickups".
Under **Admin**, its status has changed from "Needs Info" to "Flight Confirmed".
Every resort also has made-up guests.

Demo data is created fresh on every start, with dates relative to today.

### Test flight numbers

The emulator simulates the reservation service, so nothing you submit leaves your computer. These
flight numbers trigger each result:

| Flight number | Simulates | Result in the app |
| --- | --- | --- |
| `ZZ503` | A server error, but only on the first try | Confirmed by the automatic second try |
| `ZZ9999` | No reply in time, twice (after 0.5 s each, not 15 s) | Not confirmed yet, with a **Send Again** button |
| `ZZ500` | A server error, twice | Not confirmed yet, with a **Send Again** button |
| `ZZ401` | A rejected service token | Could not be authenticated |
| `ZZ422` | A rejected submission | Submission failed, with a **Send Again** button |
| `ZZ409` | A slow reply (3 s) | Confirmed. Submit from a second tab meanwhile to see "already in progress" |
| Any other valid number, such as `DL1482` | Success | Confirmed |

When details are not confirmed, the form keeps them, and the trip asks the guest to send them again until
a later submission is confirmed.

## Tests

```bash
npm test                  # Type checks, unit tests, HTTP client tests and Angular tests
npm run test:integration  # Security rules, functions and seeding against the emulators
```

Stop `npm run dev:emulator` before running the integration tests, because they use the same ports. No
test contacts the live reservation service.

## How it works

```mermaid
flowchart LR
  Browser["Angular app"] -- "Google sign-in or custom token" --> Auth["Firebase Auth"]
  Browser -- "live updates, read only" --> DB[("Firestore")]
  Browser -- "callable functions" --> Fn["Cloud Functions"]
  Fn -- "all writes" --> DB
  Fn -- "service token" --> Secret["Secret Manager"]
  Fn -- "HTTPS POST" --> Service["Reservation service"]
```

| Function | Purpose |
| --- | --- |
| `submitFlightInfo` | Checks ownership and input, locks the trip, sends the details and records the result |
| `setPickupDeclined` | Records that a guest doesn't need a pickup, or changed their mind |
| `createMagicLink`, `redeemMagicLink` | Create and open sign-in links that work through check-out day |
| `ensureReviewerTrips` | Creates demo trips at sign-in: six for an authorized reviewer, one for any other visitor |
| `getResorts` | Lists the resorts whose arrivals the signed-in account may open |
| `getResortArrivals` | Returns one of those resorts' upcoming pickups, the guests still missing flight details and those who need no pickup |
| `getReservations` | Returns every reservation at every resort for the Admin page, to reviewers only |
| `refreshDemoGuests` | Runs every hour on the deployed site. Gives made-up guests a new stay once they have arrived |

`shared/` holds the validation rules and trip data used by both the browser and the functions.

### Design decisions

- **The browser never writes to Firestore.** Security rules let users read only their own trips. Every
  write goes through a function that checks the input again.
- **A submission without a clear answer is sent once more.** Each try has 15 seconds. The reservation service
  can't be asked whether it received something, so it may get the same details twice.
- **A lost reply is not treated as a failure.** If the second try gets no answer either, the app says that
  the details are not confirmed yet and to send them again, so guests never have to guess.
- **One submission at a time per trip.** A 45-second lock stops double submissions, and each attempt has
  an ID, so a late reply can't overwrite a newer attempt.
- **A confirmed flight is shown once.** The trip page then has the details and an **Edit** button instead of
  the form. The form opens by itself only while there is something to send.
- **A failed edit keeps the confirmed flight.** The form still shows the new values, to send again.
- **Guests can opt out of the pickup,** for example to rent a car or take a taxi, and change their mind
  later. The trip then needs no flight details, and resort staff see it under "No Pickup Needed". The
  reservation service has no field for this, so the choice is saved only in Firestore.
- **What a guest types isn't lost.** Unsent flight details are still there after a look at another page,
  marked as not sent. Reloading the site clears them.
- **A resort's page goes by the date at the resort,** not by that of whoever is looking at it. A flight
  stays listed for six hours after landing, also past midnight, and a guest without flight details until
  the day after check-in.
- **Resort staff see only what a pickup needs.** They get the guest's name, flight, guest count, notes,
  check-in date and confirmation number for their own resort, through a function instead of database
  access. Staff need Google sign-in for it, so a guest's magic link can't open it.
- **Reviewers can open every resort's page and Admin,** because this is a demo. They keep that menu when
  they open one of their own magic links, where a real guest would only see their trips.
- **Anyone with a Google account can try the guest side.** Someone who is on no list gets a made-up trip
  under their Google name, a week before check-in, and another one once that stay is over. They can't open
  any resort's page or Admin. Testers do see their name there, so the sign-in page says so beforehand.
- **Admin lists every trip at every resort,** to search by name or number, filter by resort and status,
  and sort by any column. The browser does that itself, so it responds at once.
- **Admin can create the magic link that a guest would be sent,** through check-out day. Nothing is
  emailed. As the link opens the guest's whole account, reviewers only get it for the made-up guests and
  their own trips, never for another person, whose real name and email it would show.
- **Links and the emails of reviewers and staff are stored only as SHA-256 hashes.**
- **A magic link goes straight to its trip,** and only asks first if another account is signed in.
- **It can be opened again through check-out day,** so a guest who closes the page or has a delayed flight
  can get back in for as long as the trip is listed. It signs them in to their whole account, just like
  Google sign-in, so anyone they share it with gets the same access.

### Validation rules

| Field | Rule |
| --- | --- |
| Airline | 2 to 100 characters, with at least 2 letters. The form suggests airlines, but any name is accepted |
| Flight number | Airline code (2-character IATA or 3-letter ICAO), then 1 to 4 digits and an optional letter. Spaces and case are ignored: `aa 100` becomes `AA100` |
| Arrival date | A real date, no earlier than today and no later than check-out |
| Arrival time | Local time at the destination. Shown in the visitor's own 12- or 24-hour format; stored and sent as 24-hour `HH:mm` |
| Guests | From 1 to the number the room sleeps, or 20 if the room type doesn't say |
| Comments | Optional, up to 500 characters; left out of the request when blank |

Choosing a listed airline fills in its flight number prefix. The guest can change it, because codeshare
and connecting flights often use another airline's code.

The form also warns, without blocking, when the arrival date differs from check-in or the guest count
differs from the reservation.

## Deploy to Firebase

The default project in `.firebaserc` exists only in the emulator, so pass `--project` with your own
project ID each time. Replace `<project-id>` below. The three files you create in these steps are
ignored by Git.

### 1. Set up the project

You need the [Google Cloud CLI](https://cloud.google.com/sdk/docs/install). In the
[Firebase console](https://console.firebase.google.com):

1. Create a project on the Blaze plan, which Cloud Functions requires.
2. Create a Firestore database.
3. Turn on Google under Authentication > Sign-in method.
4. Register a web app under Project settings.

Then sign in to both command-line tools:

```bash
npx firebase login
gcloud auth login
gcloud auth application-default login
gcloud auth application-default set-quota-project <project-id>
```

### 2. Allow magic links

The functions sign their own login tokens, so their service account needs permission to do that.
`<project-number>` is under Project settings.

```bash
gcloud services enable compute.googleapis.com iamcredentials.googleapis.com --project <project-id>
```

```bash
gcloud iam service-accounts add-iam-policy-binding <project-number>-compute@developer.gserviceaccount.com --member="serviceAccount:<project-number>-compute@developer.gserviceaccount.com" --role="roles/iam.serviceAccountTokenCreator" --project <project-id>
```

### 3. Add the settings

1. Save the reservation service token in Secret Manager:

   ```bash
   npx firebase functions:secrets:set FLIGHT_INFO_TOKEN --project <project-id>
   ```

2. Create `functions/.env.<project-id>` with the name sent along with each submission:

   ```ini
   CANDIDATE_NAME="<Your Real Full Name>"
   ```

3. Copy `src/environments/environment.ts` to `src/environments/environment.prod.local.ts` and fill in the
   `firebase` values printed by:

   ```bash
   npx firebase apps:sdkconfig web --project <project-id>
   ```

### 4. Deploy

```bash
npx firebase deploy --project <project-id>
```

Every deploy type-checks and bundles the functions and rebuilds the site. It stops before uploading
anything if the name or the web settings are missing, still placeholders or meant for another project.

### 5. Authorize reviewers and resort staff

Copy `scripts/seed-reviewers.example.json` to `scripts/seed-reviewers.local.json`, list the reviewers'
Google account emails, then run:

```bash
npm run seed:prod -- --project <project-id>
```

This stores only a hash of each email. A reviewer's trips are created when they first sign in, or right
away if they tried the site before. Reviewers can also open every resort's arrivals and the Admin page.

Anyone not on the list gets one trip under their Google name, and nothing else. What they submit goes to
the reservation service like any reviewer's submission.

To give someone only one resort's page, as its staff would have, add an entry like this to the same list.
Use `null` as the resort to take the access away again.

```json
{ "email": "front.desk@example.com", "resort": "Villa Del Palmar Cabo" }
```

Signing in takes staff straight to that page. Staff who also have trips of their own see those first, and
open `/resorts` themselves.

A resort's page shows every account's bookings there, notes included, so what one reviewer enters is
visible to the others. The page says so. Every reviewer gets the same six trips, but under a made-up name
and with reservation, leg and confirmation numbers of their own.

The script also adds 20 made-up guests, so that no resort's page is empty. They arrive over the next ten
days, and get a new stay after that.

Run it again at any time to add people, too. It also moves the trips of reviewers who have already signed
in to new dates, keeping what they submitted. To put those trips back to their original state, add
`--reset`. **This discards everything those reviewers submitted.**
