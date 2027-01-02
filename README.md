# Reservation Arrivals V2

[![Tests](https://github.com/jchimpo138/reservation-arrivals-v2/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/jchimpo138/reservation-arrivals-v2/actions/workflows/tests.yml)
[![Accessibility (axe)](https://github.com/jchimpo138/reservation-arrivals-v2/actions/workflows/accessibility.yml/badge.svg?branch=main)](https://github.com/jchimpo138/reservation-arrivals-v2/actions/workflows/accessibility.yml)
[![CodeQL](https://github.com/jchimpo138/reservation-arrivals-v2/actions/workflows/github-code-scanning/codeql/badge.svg?branch=main)](https://github.com/jchimpo138/reservation-arrivals-v2/actions/workflows/github-code-scanning/codeql)

This is an upgraded version of the Reservation Arrivals project.

Guests with an upcoming international resort stay send their arrival flight, so the resort can plan the
airport pickup. Resort staff see the pickups coming up, and admins see every reservation.

**Live demo:** <https://reservation-arrivals-v2.web.app>

Built with Angular 22 (signals, Signal Forms, no Zone.js), Firebase Authentication, Cloud Firestore and
Cloud Functions. All reservations are made up.

| A guest enters their flight | The flight is confirmed |
| --- | --- |
| ![Flight form for a stay at Villa Del Palmar Cabo, filled in with a Delta flight](docs/screenshots/flight-form.webp) | ![Trip page with the confirmed flight and its confirmation number](docs/screenshots/confirmation.webp) |

| The resort sees its pickups | Admins see every reservation |
| --- | --- |
| ![Resort page listing upcoming pickups by day](docs/screenshots/resort-arrivals.webp) | ![Admin page with search, filters and a table of all reservations](docs/screenshots/admin.webp) |

## The challenge, and what was added

**The challenge** was a form for authorized guests that collects the airline, flight number, arrival date and
time, number of guests and optional comments, checks them, sends them to the reservation service, and tells
the guest whether that worked. The code for it is mainly in
[`flight-form.ts`](src/app/pages/trip-detail/flight-form.ts),
[`flight-info.schema.ts`](shared/flight-info.schema.ts) and
[`submitFlightInfo.ts`](functions/src/submitFlightInfo.ts).

**Everything else was added** to show how that form could fit into a real reservation process: a list of the
guest's trips, magic links, the resort's arrivals and the Admin pages.

## Features

**Guests**

- Sign in with Google, or with an email address and a password
- Open a magic link that goes straight to their trip and opens no other
- See the trips that still need flight details first, and edit a confirmed flight until check-out
- Pick an airline from suggestions, which fills in the start of the flight number. Typing the whole number
  works too
- Add common notes with one tap, such as "Child car seat" or "Wheelchair assistance needed"
- Check everything in a pop-up before it is sent, and go back to change it
- Get a confirmation number for every flight, and print the details
- Say that they don't need a pickup, and change their mind later

**Resort staff**

- See upcoming pickups, guests who still owe flight details, and guests who need no pickup
- Keep the page open, and it refreshes itself every minute
- Create a magic link for a guest whose flight is missing

**Admins**

- Search, filter and sort every reservation at every resort
- Follow what happened to each trip in the **Activity Log**
- Cancel the magic links of a trip, which also signs out whoever opened one
- Disable a guest's account, which shuts it out of the whole site, and enable it again

**When something goes wrong**

- A submission without an answer is sent once more. If that fails too, the guest is told it isn't confirmed
  yet, never that it worked
- Double submissions are blocked, and a failed change never replaces a confirmed flight
- What the guest typed stays in the form, ready to send again

## Security

- The browser can't write to the database. Every change goes through a function that checks the input again
- The service token stays in Secret Manager, and the browser never sees it
- Guests, resort staff and admins each see only their part, checked on the server at every request
- A disabled account or a revoked login is refused at the next request, not when its login token runs out.
  An admin's account can't be disabled on the site, so no admin can lock out another
- A magic link only opens the trip it was made for
- A password only opens guest pages, and doesn't count until its email address is confirmed
- Only our own site's pages can call the functions from a browser
- Firestore holds magic links and email addresses only as hashes
- Each trip allows at most 10 submissions an hour, which protects the reservation service from being flooded
- A restrictive Content Security Policy and other security headers protect the live site

## Accessibility

- Built to **WCAG 2.2 AA**. The axe checker finds no problems on any page, in light or dark mode, at desktop
  or phone size
- Light and dark mode follow the device's setting, until the visitor picks one in the header
- The site works without a mouse, and keyboard focus moves along when a new page opens
- Screen readers announce errors and results, and each error is linked to its field
- Animations are off for visitors who prefer reduced motion

## Try the live demo

Sign in with Google. If your email is on the reviewer list, you can open everything and have six trips of your
own. An account that isn't on any list gets the guest side, with one trip. So does an account with an email
address and a password, once you open the link that Firebase sends to confirm the address.

In production, guests would only come here because the CRM already has their reservation. The demo has no CRM, so
it creates a trip at the first sign-in in place of that lookup.

1. Under **My Flights**, open a trip and submit a flight.
2. Under **Resort Arrivals**, open that trip's resort to see the pickup.
3. Under **Admin**, find it in the **Activity Log**, or create a magic link for a guest who "Needs Info".

The live demo passes the flights you submit on to the reservation service. Reviewers can see each other's
trips, notes included.

## Run it locally

You need Java 25 or newer and Node.js 24.15+ or 26+ (not 25), but no Firebase account. The deployed functions
and the checks on GitHub use Node.js 24.

```bash
npm install
npm run dev:emulator
```

Wait until the terminal shows `Local: http://localhost:4200/`. Then open <http://localhost:4200>, choose
**Sign in with Google** and pick an account:

| Account | What it can open |
| --- | --- |
| `traveler@example.com` | **My Flights**, with six trips |
| `resort@example.com` | The arrivals of one resort |
| `admin@example.com` | Everything |
| `notrips@example.com` | The page for guests without trips |

Nothing you submit leaves your computer. Try flight number `DL1482` for a success, `ZZ422` for a rejection or
`ZZ9999` for a lost reply.

No emails are sent either. The links to confirm an address or to choose a new password appear in the terminal.
In the second one, replace `NEW_PASSWORD_HERE` with the password you want.

## Tests

More than 300 automated tests cover the pages, the functions and the security rules. Ten more use the whole
site in Chrome, and check every page with axe in light and dark mode.

```bash
npm run lint              # Angular's rules for code and accessible templates
npm run format:check      # Prettier's formatting
npm test                  # Types, unit tests and Angular tests
npm run test:integration  # Security rules and functions. Stop dev:emulator first
npm run test:e2e          # The site in your installed Chrome. Stop dev:emulator first
```

GitHub Actions runs all of these on every push, and builds the site for production.

## How it works

```mermaid
flowchart LR
  Browser["Angular app"] -- "Google, password or custom token" --> Auth["Firebase Auth"]
  Browser -- "live updates, read only" --> DB[("Firestore")]
  Browser -- "callable functions" --> Fn["Cloud Functions"]
  Fn -- "all writes" --> DB
  Fn -- "service token" --> Secret["Secret Manager"]
  Fn -- "HTTPS POST" --> Service["Reservation service"]
```

The [design notes](docs/DESIGN.md) have detailed flow charts, and explain every function, the reasons behind
the design, the validation rules and all test flight numbers.

## Known issues

- The reservation service can't be asked what it received, so after an unclear reply the app sends once more.
  It may get the same flight twice, but a duplicate is better than a missed pickup.
- A guest who lands late on check-out day leaves the resort's page at midnight, not six hours after landing.
- Sorting on the Admin page only covers the trips that are loaded, 100 at a time. Search and filters cover all.

## Future plans

- Email magic links to guests, so staff never see them. The demo shows the link on screen instead
- Connect to a real reservation system, which could also confirm that a flight arrived there
- Offer the guest pages in Spanish, starting in the browser's language
- Add Firebase App Check to keep out automated traffic
