# Pre-Arrival International Flight Information

A web app where guests with an upcoming international resort stay submit their arrival flight, so the
resort can plan the airport pickup. Guests sign in with Google or open a sign-in link, see the
trips that still need flight details first, and can edit what they sent or say that they don't need a
pickup. Resort staff get their own page with the pickups coming up, and admins can look through every
reservation and a log of what happened to each.

**Live demo:** <https://reservation-arrivals-v2.web.app>. Any Google account can try the guest side. Unlike the
local version below, it passes what you submit on to the reservation service.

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
| `traveler@example.com` | A guest with six trips: five that need flight details and one already confirmed. Has **My Flights** and nothing else |
| `resort@example.com` | Staff of Villa Del Palmar Cabo. Signing in opens its **Resort Arrivals**, the only page they have |
| `admin@example.com` | An admin, who can open everything: **My Flights**, every resort's page under **Resort Arrivals**, and all reservations and the **Activity Log** under **Admin**. The first sign-in creates six trips |
| `notrips@example.com` | A guest with no upcoming trips |
| **Add new account** | A guest who is new here. Gets one trip in the name you enter, a week before check-in and without flight details |

To follow one booking through, submit the traveler's Villa Del Palmar Cabo flight, then sign in as
`resort@example.com`: the booking has moved from "Waiting for Flight Details" to "Upcoming Pickups". For
`admin@example.com`, its status under **Admin** has changed from "Needs Info" to "Flight Confirmed", and
the **Activity Log** has an entry for it. Every resort also has made-up guests.

Demo data is created fresh on every start, with dates relative to today.

### Test flight numbers

The emulator simulates the reservation service, so nothing you submit leaves your computer. These
flight numbers trigger each result. They only work here, not on a deployed site:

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
| `submitFlightInfo` | Checks ownership, input and the hourly limit, locks the trip, sends the details and records the result |
| `setPickupDeclined` | Records that a guest doesn't need a pickup, or changed their mind |
| `createMagicLink`, `redeemMagicLink` | Create and open sign-in links that work through check-out day |
| `ensureReviewerTrips` | Creates demo trips at sign-in: six for an authorized reviewer, one for any other visitor |
| `getResorts` | Says whether the signed-in account is a guest, resort staff or an admin, and which resorts it may open |
| `getResortArrivals` | Returns one of those resorts' upcoming pickups, the guests still missing flight details and those who need no pickup |
| `getReservations` | Returns every reservation at every resort for the Admin page, to admins only |
| `getActivity` | Returns the Activity Log of the last 30 days for the Admin page, to admins only |
| `refreshDemoGuests` | Runs every hour on the deployed site. Gives made-up guests a new stay once they have arrived |

| Folder | What is in it |
| --- | --- |
| `src/app/pages/` | One folder for each page, such as the trips, trip details, resort arrivals and Admin |
| `src/app/core/` | The services and helpers that the pages share |
| `functions/src/` | The Cloud Functions |
| `shared/` | The validation rules and trip data used by both the browser and the functions |
| `scripts/` | Starting the emulators, adding demo data, and the check before each deploy |

Tests are next to the code they cover. The integration tests are in `scripts/`.

### Design decisions

#### Sending flight details

- **A submission without a clear answer is sent once more.** Each try has 15 seconds. The reservation service
  can't be asked whether it received something, so it may get the same details twice.
- **A lost reply is not treated as a failure.** If the second try gets no answer either, the app says that
  the details are not confirmed yet and to send them again, so guests never have to guess.
- **One submission at a time per trip.** A 45-second lock stops double submissions, and each attempt has
  an ID, so a late reply can't overwrite a newer attempt.
- **At most 10 submissions per trip in any hour,** so nobody can flood the reservation service. After that,
  nothing is sent, the form keeps the details, and the guest is told when to try again.
- **A failed edit keeps the confirmed flight.** The form still shows the new values, to send again.

#### The guest's trip

- **A confirmed flight is shown once.** The trip page then has the details and an **Edit** button instead of
  the form. The form opens by itself only while there is something to send.
- **Every confirmed flight has a number,** such as `FLT-7K3M-9QXC`. A confirmed change gets a new one, so a
  guest can tell that it arrived. The printer icon prints the details without the rest of the page. The
  trip also stores when its flight was first confirmed and last updated, and the Admin pages show both.
- **Guests can opt out of the pickup,** for example to rent a car or take a taxi, and change their mind
  later. The trip then needs no flight details, and resort staff see it under "No Pickup Needed". The
  reservation service has no field for this, so the choice is saved only in Firestore.
- **What a guest types isn't lost.** Unsent flight details are still there after a look at another page,
  marked as not sent. Reloading the site clears them.

#### Who can see what

- **Every account is a guest unless it is on a list.** Guests only have their own trips, resort staff only
  their resort's arrivals, and admins everything. The menu shows just those pages, but it isn't what
  protects them: every function looks the account up again before it answers.
- **Resort staff see only what a pickup needs.** They get the guest's name, flight, guest count, notes,
  stay dates and confirmation number for their own resort, through a function instead of database
  access. Staff need Google sign-in for it, so a guest's magic link can't open it.
- **Reviewers are the admins of this demo,** so that they can try everything. A magic link only opens the
  guest side, even for an admin's own trip, so nobody can use one to get into the other pages. An admin
  who is already signed in keeps their menu when they open one.
- **Anyone with a Google account can try the guest side.** Someone who is on no list gets a made-up trip
  under their Google name, a week before check-in, and another one once that stay is over. They can't open
  any resort's page or Admin. Admins do see their name there.

#### The resort and Admin pages

- **A resort's page goes by the date at the resort,** not by that of whoever is looking at it. A flight
  stays listed for six hours after landing, also past midnight, and a guest without flight details until
  the day after check-in.
- **Admin lists every trip at every resort,** to search by name or number, filter by resort and status,
  and sort by any column. The browser does that itself, so it responds at once.
- **The Activity Log in Admin shows what happened to each trip:** flights confirmed, changed, not confirmed
  or failed, with the reason, the hourly limit reached, pickups turned down or wanted again, and magic links
  created and opened. It shows the newest 200 entries. A change has the time of what it changed as well.
- **The log never holds comments, email addresses or link codes.** An entry is saved in the same step as the
  change it describes, so neither exists without the other. Only an opened link is logged separately, so that
  the guest gets in even if that fails. Firestore deletes entries after 30 days.

#### Magic links

- **Staff can ask a guest for their flight with a magic link,** as long as none is confirmed: admins for
  every guest, and resort staff for those their resort is waiting for. The demo shows the link instead of
  sending it. In production the button would email it to the address on file, and staff would never see
  it, because it opens the guest's whole account.
- **A magic link goes straight to its trip,** and only asks first if another account is signed in.
- **A magic link can be opened again through check-out day,** so a guest who closes the page or has a
  delayed flight can get back in for as long as the trip is listed. It signs them in to their whole account,
  just like Google sign-in, so anyone they share it with gets the same access.

#### Security

- **The browser never writes to Firestore.** Security rules let users read only their own trips. Every
  write goes through a function that checks the input again.
- **Firestore holds magic links and email addresses only as SHA-256 hashes.** Firebase Auth keeps the address
  of everyone who has signed in, as it does for any app. A link's code comes after the `#`, which browsers
  never send, so it can't end up in a server's logs either.
- **A content security policy limits what the site can load and connect to:** its own files, Firebase and
  Google sign-in. It is in `firebase.json` with the other headers, so it only applies once deployed.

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

   To have the sign-in page name the reviewers' email domain, fill in `reviewerDomain` there too.

4. In `firebase.json`, replace `reservation-arrivals-v2` in the `Content-Security-Policy` with your project
   ID. Browsers would block sign-in otherwise.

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

Signing in takes staff straight to that page, the only one in their menu.

A resort's page shows every account's bookings there, notes included, so what one reviewer enters is
visible to the others. Every reviewer gets the same six trips, but under a made-up name and with
reservation, leg and confirmation numbers of their own.

The script also adds 20 made-up guests, so that no resort's page is empty. They arrive over the next ten
days, and get a new stay after that.

Run it again at any time, such as to add people. Each run:

- keeps what reviewers submitted, and moves their trips to new dates if they are out of date
- **puts the made-up guests back to how they started,** which discards any change made to their trips

To put the reviewers' own trips back to their original state as well, add `--reset`. **This discards
everything those reviewers submitted.**
