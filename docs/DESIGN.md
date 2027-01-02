# Design notes

The details behind the [README](../README.md).

## Flow charts

### Finding the right page

Trips, arrivals and Admin only open after sign-in, and the functions check again what the account may see.

```mermaid
flowchart TD
  accTitle: From opening the site to the right page
  accDescr: Magic links lead straight to their trip. Everyone else signs in with Google or a password, and the server decides whether they see their own flights, one resort or everything.

  open(["Someone opens<br/>the site"]) --> link{"Through a<br/>magic link?"}

  link -- "No" --> signedIn{"Signed in<br/>already?"}
  signedIn -- "No" --> signIn("Sign in with<br/>Google or a<br/>password")
  signedIn -- "Yes" --> role{"Which role does<br/>the server find?"}
  signIn --> role
  role -- "Resort staff" --> ownResort("Resort Arrivals,<br/>own resort only")
  role -- "Guest or admin" --> hasTrips{"Any upcoming<br/>trips?"}
  hasTrips -- "Yes" --> flights("My Flights")
  hasTrips -- "No" --> canCreate{"Demo trips<br/>to create?"}
  canCreate -- "Six for an admin,<br/>one for a guest" --> flights
  canCreate -- "None" --> noTrips("No Upcoming<br/>Trips")

  link -- "Yes" --> valid{"Link known, and<br/>stay not over?"}
  valid -- "No" --> unavailable("Link unavailable")
  valid -- "Yes" --> other{"Signed in<br/>with another<br/>account?"}
  other -- "Yes" --> switch{"Switch<br/>accounts?"}
  other -- "No" --> trip
  switch -- "Yes" --> trip
  switch -- "No" --> stay("Stays on the<br/>current account")

  flights --> trip("Trip page<br/>(next chart)")
  flights -- "Admins only" --> admin("Admin and all<br/>resort arrivals")
  admin --> create["Create magic<br/>links for guests<br/>without a flight"]
  ownResort --> create
```

The demo shows a new magic link on the screen instead of emailing it to the guest.

### The trip page

```mermaid
flowchart TD
  accTitle: What the trip page shows
  accDescr: A trip shows the form until its flight is confirmed, then the flight's details. Guests can decline the pickup from either one, and ask for it again.

  trip(["Guest opens<br/>a trip"]) --> declinedYet{"Pickup<br/>declined?"}
  declinedYet -- "Yes" --> declined("No Airport<br/>Pickup Needed")
  declinedYet -- "No" --> settled{"Latest flight<br/>confirmed?"}
  declined -- "I need a pickup<br/>after all" --> settled
  settled -- "Yes" --> details("Confirmed flight<br/>and its number,<br/>to read or print")
  settled -- "No, or none yet" --> form("Flight form")
  details -- "Edit Flight Details" --> form
  form -- "Send" --> sending("Sending a flight<br/>(next chart)")
  sending -- "Confirmed" --> details
```

Guests can choose "I don't need a pickup" both at the top of the form and next to their flight details.

### Sending a flight

```mermaid
flowchart TD
  accTitle: What happens when a guest sends a flight
  accDescr: The form checks the details, the guest confirms them, and then the server checks them too. It sends them to the reservation service, at most twice, and the guest is told whether they are confirmed.

  sent(["Guest submits<br/>the form"]) --> valid{"Fields<br/>valid?"}
  valid -- "Yes" --> review{"Pop-up: guest<br/>confirms what<br/>they entered?"}
  valid -- "No" --> nothing("Nothing sent.<br/>The form<br/>says why")
  review -- "Yes" --> ready{"Device<br/>online?"}
  review -- "No" --> back("Back to<br/>the form")
  ready -- "Yes" --> fits{"Server: trip is<br/>theirs, not over,<br/>and details fit?"}
  ready -- "No" --> nothing
  fits -- "No" --> nothing
  fits -- "Yes" --> busy{"Already sending,<br/>or 10 sent<br/>in an hour?"}
  busy -- "Yes" --> nothing
  busy -- "No" --> lock["Lock the trip<br/>for 45 seconds"]
  lock --> send["Send to service,<br/>and wait up to<br/>15 seconds"]
  send --> answer{"Answer?"}

  answer -- "Accepted" --> saved{"Result<br/>saved?"}
  saved -- "Yes" --> confirmed("Flight details<br/>confirmed")
  saved -- "No" --> received("Received, but<br/>not confirmed<br/>yet")

  answer -- "None, or unclear" --> second{"Second<br/>try?"}
  second -- "No, send again" --> send
  second -- "Yes" --> arrived{"Could it have<br/>arrived?"}
  arrived -- "Yes" --> unsure("Not confirmed<br/>yet")
  arrived -- "No" --> failed("Submission<br/>failed")
  answer -- "Rejected" --> failed
```

A change that isn't confirmed never replaces the confirmed flight. Every result that could be saved is in the
Activity Log too. [Sending flight details](#sending-flight-details) has the reasons behind these steps.

## Functions

| Function | Purpose |
| --- | --- |
| `submitFlightInfo` | Checks ownership, input and the hourly limit, locks the trip, sends the details and records the result |
| `setPickupDeclined` | Records that a guest doesn't need a pickup, or changed their mind |
| `createMagicLink`, `redeemMagicLink` | Create and open sign-in links that work through check-out day |
| `cancelMagicLinks` | Cancels every link of a trip and ends the logins they gave, for admins only |
| `setAccountDisabled` | Shuts a guest's account out of the site or lets it back in, for admins only |
| `ensureReviewerTrips` | Creates demo trips at sign-in: six for an authorized reviewer, none for resort staff, one for any other visitor |
| `getResorts` | Says whether the signed-in account is a guest, resort staff or an admin, and which resorts it may open |
| `getResortArrivals` | Returns one of those resorts' upcoming pickups, the guests still missing flight details and those who need no pickup |
| `getReservations` | Returns the reservations at every resort for the Admin page, in parts and by its filters, to admins only |
| `getActivity` | Returns the Activity Log of the last 30 days for the Admin page, to admins only |
| `refreshDemoGuests` | Runs every hour on the deployed site. Gives made-up guests a new stay once they have arrived |

## Folders

| Folder | What is in it |
| --- | --- |
| `src/app/pages/` | One folder for each page, such as the trips, trip details, resort arrivals and Admin |
| `src/app/core/` | The services and helpers that the pages share |
| `functions/src/` | The Cloud Functions |
| `shared/` | The validation rules and trip data used by both the browser and the functions |
| `scripts/` | Starting the emulators, adding demo data, and the check before each deploy |
| `e2e/` | The Playwright tests that use the site in Chrome |

Tests are next to the code they cover. The integration tests are in `scripts/`.

## Design decisions

### Sending flight details

- **A submission without a clear answer is sent once more.** Each try has 15 seconds. The reservation service
  can't be asked whether it received something, so it may get the same details twice. That is on purpose: a
  duplicate is better than a missed pickup.
- **A lost reply is not treated as a failure.** If the second try gets no answer either, the app says that
  the details are not confirmed yet and to send them again, so guests never have to guess.
- **One submission at a time per trip.** A 45-second lock stops double submissions, and each attempt has
  an ID, so a late reply can't overwrite a newer attempt.
- **At most 10 submissions per trip in any hour,** so nobody can flood the reservation service. After that,
  nothing is sent, the form keeps the details, and the guest is told when to try again.
- **A failed edit keeps the confirmed flight.** The form still shows the new values, to send again.
- **If only saving the answer fails, the guest is told so.** The resort has the details then, but the trip can't
  show them. The guest is asked to wait a minute and send them again, because the lock has to run out first.
  The functions log the error's code then, and nothing about the guest.
- **Every try is logged, without the details.** Cloud Logging gets the result, the HTTP status, whether it was
  the first or second try and how long it took, so an outage is noticed. A missing or rejected service token is
  logged as an error, because no flight gets through until someone fixes it. That and a failed save are all the
  functions log themselves.
- **Nothing is sent while the device is offline.** The guest is told that, so they don't wonder whether it
  arrived.

### The guest's trip

- **A field shows its problem when the guest leaves it,** but never while the mouse button is down. Pressing
  **Submit** leaves the field too, and the new message would push the button away before the click counts.
- **Guests check their details before anything is sent.** A pop-up shows what they entered and nothing else,
  and only that is sent. **Go Back and Edit** returns to the form with everything still in it. The second click
  of a double-click is ignored there, so nobody confirms details they haven't seen.
- **A confirmed flight is shown once.** The trip page then has the details and an **Edit Flight Details**
  button instead of the form. The form opens by itself only while there is something to send.
- **Every confirmed flight has a number,** such as `FLT-7K3M-9QXC`. A confirmed change gets a new one, so a
  guest can tell that it arrived. The printer icon prints the details without the rest of the page. The
  trip also stores when its flight was first confirmed and last updated, and the Admin pages show both.
- **Guests can opt out of the pickup,** for example to rent a car or take a taxi, and change their mind
  later. The trip then needs no flight details, and resort staff see it under "No Pickup Needed". The
  reservation service has no field for this, so the choice is saved only in Firestore.
- **My Flights says whose reservations they are** if they aren't under the name of the person signed in. Besides
  someone else's booking, that covers reviewers, whose trips are under a made-up name.
- **What a guest types isn't lost.** Unsent flight details are still there after a look at another page,
  marked as not sent. Closing or reloading the site clears them, so the browser asks first.

### Who can see what

- **Every account is a guest unless it is on a list.** Guests only have their own trips, resort staff only
  their resort's arrivals, and admins everything. The menu shows just those pages, but it isn't what
  protects them: every function looks the account up again before it answers.
- **Resort staff see only what a pickup needs.** They get the guest's name, flight, guest count, notes,
  check-in date and confirmation number for their own resort, through a function instead of database
  access. They see the check-out date only for guests who still have to send their flight. Staff need
  Google sign-in for it, so neither a guest's magic link nor a password can open it.
- **Reviewers are the admins of this demo,** so that they can try everything. A magic link only opens the
  guest side, even for an admin's own trip, so nobody can use one to get into the other pages. An admin
  who is already signed in keeps their menu when they open one.
- **Anyone with an email address can try the guest side.** Someone who is on no list gets a made-up trip, a
  week before check-in, and another one once that stay is over. It is under their Google name, or "Demo Guest"
  if they use a password. They can't open any resort's page or Admin. Admins do see their name there.
- **That trip stands in for a lookup in the CRM.** In production, guests would only come here because the CRM
  already has their reservation, so an account that starts empty would show what hardly ever happens. The site
  would then find the reservations under the guest's confirmed email instead of creating one. **No Upcoming
  Trips** is for those who booked under another address, or whose stay is over or cancelled.

### Signing in

- **Google is the main way in, and a password the fallback** for guests who have no Google account or can't use
  it. The form stays closed until they ask for it.
- **Creating an account and a forgotten password are separate steps,** so that a new guest doesn't get an email
  about resetting a password they never had. They choose one in the form, and a link confirms their address.
- **A password doesn't count until its address is confirmed.** Anyone can register one for an address that isn't
  theirs, in the form or through Firebase's public API. The site treats such a login as signed out, and the
  functions give it nothing. Who signs in too soon is told so, and can have the link sent again.
- **A password only opens guest pages,** also for resort staff and admins. Someone who registered their address
  would only need them to click the link to confirm it once. With Google, there is no such email.
- **Both ways lead to the same account.** A guest who used Google before can add a password with **Forgot
  password?**. They keep their trips, and can go on using Google.
- **Only creating an account says whether an address has one,** and sends the guest to the sign-in. Hiding that
  would confuse them and protect little, as Firebase's public API tells anyone. Signing in gives the same answer
  for a wrong password and an unknown address, and so does asking for a new password.

### The resort and Admin pages

- **A resort's page goes by the date at the resort,** not by that of whoever is looking at it. A flight
  stays listed for six hours after landing, also past midnight, and a guest without flight details until
  the day after check-in. Nobody is listed after check-out day, so a flight that lands late that day leaves
  the page at midnight.
- **Admin lists every trip at every resort,** to search by name or number, filter by resort and status,
  and sort by any column except Actions. The browser does that itself, so it responds at once. In a window too
  narrow for the whole table, the Actions column stays in view while the others scroll.
- **Admin loads 100 trips at a time,** starting with the soonest check-out. Stays that are over come last. If
  there are more, the server also looks through the rest for every search and filter. It reads at most 1,000
  trips per request, so a rare match in a very long list can take another click on **Load More**. Sorting only
  covers the trips that are loaded, and the page says so.
- **The Activity Log in Admin shows what happened to each trip:** flights confirmed, changed, not confirmed
  or failed, with the reason, the hourly limit reached, pickups turned down or wanted again, magic links
  created, opened and cancelled, and accounts disabled and enabled. It shows the newest 200 entries, and only
  reads the trips that changed last.
  A change has the time of what it changed as well.
- **The log never holds comments, email addresses or link codes.** An entry is saved in the same step as the
  change it describes, so neither exists without the other. Only an opened link is logged separately, so that
  the guest gets in even if that fails. Firestore deletes entries after 30 days.

### Magic links

- **Staff can ask a guest for their flight with a magic link,** as long as none is confirmed: admins for
  every guest, and resort staff for those their resort is waiting for. The demo shows the link instead of
  sending it. In production the button would email it to the address on file, and staff would never see it.
- **A magic link goes straight to its trip,** and only asks first if another account is signed in.
- **A magic link only opens the trip it was made for.** Whoever made it or was sent it can't use it to see the
  guest's stays at other resorts. Its login names that trip, and the functions and the security rules refuse
  every other one. The tradeoff is that a guest with several trips has to sign in to see them together, and
  **My Flights** says so. A guest who had signed in with Google or a password already keeps all their trips.
- **Opening another link switches to its trip,** also in the tabs that are open already.
- **Logins from before links were tied to a trip count no more.** Opening the same link again gives a new one.
- **Cancelling a link also ends the logins it gave.** Each of them names its link as well, and the functions and
  the security rules check that it still exists. Renewing the login doesn't help. A page that is open already
  can show the trips until it is reloaded, but nothing can be sent from it. The guest's own sign-in goes
  on working, also in a browser where they opened the link while signed in.
- **Cancelling covers all links of a trip,** because nobody can tell them apart: only their hashes are stored.
  Admins can still do it once the flight is confirmed, as links go on working then. They can make a new one
  while it isn't.
- **A magic link can be opened again through check-out day,** so a guest who closes the page or has a
  delayed flight can get back in for as long as the trip is listed.

### Security

- **The browser never writes to Firestore.** Security rules let users read only their own trips. Every
  write goes through a function that checks the input again.
- **A disabled account or a revoked login is refused at once.** A login token is good for an hour, whatever
  happens to its account, so every function also asks Firebase Auth whether the login still counts. If there is
  no answer, nobody gets in. Security rules can't ask that, so **Disable Account** in Admin also saves a record
  that they check. An account that was disabled in the Firebase console instead has no such record, and can
  still read its own trips until the hour is over.
- **Disabling an account covers all its trips** and every way in: Google, a password, magic links and logins
  that are open already. The trips and their pickups stay as they are, and enabling the account lets the guest
  sign in again. Only the links that were cancelled stay that way. A page that is open already can show the trips until it is
  reloaded.
- **An admin's account can't be disabled on the site,** so admins can't lock out each other or themselves.
  Resort staff have no trips, so they aren't in the list either. That takes the Firebase console.
- **Firestore holds magic links and email addresses only as SHA-256 hashes.** Firebase Auth keeps the address
  of everyone who has signed in, as it does for any app. A link's code comes after the `#`, which browsers
  never send, so it can't end up in a server's logs either.
- **A content security policy limits what the site can load and connect to:** its own files, Firebase and
  Google sign-in. It is in `firebase.json` with the other headers, so it only applies once deployed.
- **Only our own site's pages can call the functions.** Browsers refuse it for every other website, except with
  the emulators. Calls from outside a browser aren't held up by that, so every function still checks who is
  signed in. A custom domain or a preview site would have to be added in `functions/src/siteOrigins.ts`.
- **No function runs on more than 5 instances at once,** so a flood of requests can't run up the bill.

### Waking up the functions

- **A function that nobody used for a while takes 2 to 3 seconds to start,** and the page waits for it. So the
  site starts functions early: those for signing in when the sign-in page opens, then only those that the account
  can use, and the one that sends a flight when the form opens. It repeats this after five minutes at the earliest.
- **A wake-up runs none of the function's own code.** It gets an empty answer, even without signing in, so it
  can't read, change or send anything.
- **It doesn't help someone who opens a page directly,** because the wake-up and the page's own call then start
  together. A real resort would pay to keep the functions running instead.
- **The site skips it with the emulators,** which start a new process for every call that has to wait. Waking
  several functions at once would hold up the real calls there.

### Light and dark mode

- The shared colors in `src/styles.css` are `light-dark()` pairs, so both modes use the same styles.
- The site follows the device's setting. Picking the other mode is remembered in that browser. Switching back
  forgets it, so the site follows the device again.
- Printed pages are always light.

## Validation rules

| Field | Rule |
| --- | --- |
| Airline | 2 to 100 characters, with at least 2 letters and no hidden characters. Extra spaces are removed. The form suggests airlines, but any name is accepted |
| Flight number | Airline code (2-character IATA or 3-letter ICAO), then 1 to 4 digits, not all zeros, and an optional letter. Spaces, case and a dash after the code are ignored: `aa 100` and `AA-100` become `AA100` |
| Arrival date | A real date, no earlier than today at the resort and no later than check-out. The guest's device can be in another time zone, so its own date doesn't count |
| Arrival time | Local time at the destination. Shown in the visitor's own 12- or 24-hour format; stored and sent as 24-hour `HH:mm` |
| Guests | From 1 to the number the room sleeps, and never more than 20. If the room type doesn't say, up to 20 |
| Comments | Optional, up to 500 characters; left out of the request when blank |

Choosing a listed airline fills in its flight number prefix. The guest can change it, because codeshare
and connecting flights often use another airline's code. Typing a whole flight number behind the prefix also
works: `DLAF3611` becomes `AF3611`.

The form also warns, without blocking, when the flight number has the code of another listed airline, when the
arrival date differs from check-in, when the flight lands before 5 in the morning, as such flights often leave
the day before, or when the guest count differs from the reservation.

## Test flight numbers

The emulator simulates the reservation service, so nothing you submit leaves your computer. These
flight numbers trigger each result. They only work there, not on a deployed site:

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

## Deployment

The live demo runs on Firebase Hosting, Cloud Functions and Firestore. These parts are not in this
repository:

- **The ways to sign in**, Google and Email/Password, are switched on in the Firebase console.
- **The reservation service token** is in Google Secret Manager, where only `submitFlightInfo` reads it.
- **The deploy settings**, such as the address of the reservation service, are in files that Git ignores. A
  check before each deploy stops it if they are missing, still placeholders or meant for another project.
- **The list of reviewers and resort staff** is private too. Adding someone stores only a hash of their email.
