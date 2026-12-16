# Put the trip on Fly.io (Tokyo)

The trip server runs in Tokyo, always on, at a fixed address like `https://dan-japan-trip.fly.dev`. Your PC can be off. You and your friends use it from your phones, in Japan or at home.

**Cost:** about US$2.20 a month for the smallest machine, plus US$0.15 for the 1 GB disk the trip is kept on. Fly needs a card. Check https://fly.io/pricing when you sign up.

**Time:** about 10 minutes, once.

## 1. Install Fly's command line tool (PC, once)

In PowerShell:

```powershell
iwr https://fly.io/install.ps1 -useb | iex
```

Close and reopen PowerShell so `fly` is found.

## 2. Make an account

```powershell
fly auth signup
```

It opens the browser. Sign up and add a card when it asks. (Already have an account: `fly auth login`.)

## 3. Pick your address

Open `fly.toml` and change the first setting to a name of your own (lowercase letters, numbers and dashes, unique across Fly):

```toml
app = "dan-japan-trip"
```

Your address becomes `https://dan-japan-trip.fly.dev`. The commands below use that name; put yours in its place.

## 4. Create the app and its disk

In the project folder:

```powershell
fly apps create dan-japan-trip
```

```powershell
fly volumes create trips_data --region nrt --size 1 --app dan-japan-trip
```

It warns that one volume means no copy on a second machine. Answer `y`: this app must run on exactly one machine, or two copies of the trip would drift apart. Fly also snapshots the disk every day and keeps the snapshots for 5 days.

## 5. Give it your keys (optional, recommended)

So friends can use the map and Claude without keys of their own. The keys are stored by Fly as secrets, never in the code:

```powershell
fly secrets set ANTHROPIC_API_KEY=sk-ant-... GOOGLE_MAPS_KEY=AIza... --app dan-japan-trip
```

In Google Cloud Console, restrict the Google key to websites `https://dan-japan-trip.fly.dev/*` (and `http://localhost:*/*` if you also use it at home).

Restaurant search runs on the server, which a website restriction blocks, so give it a second key that no browser ever sees:

```powershell
fly secrets set GOOGLE_PLACES_SERVER_KEY=AIza... --app dan-japan-trip
```

Restrict that one to **Places API (New)** under API restrictions, and leave its application restriction at None. Without it the server uses `GOOGLE_MAPS_KEY` for restaurants, and that key then cannot be locked to your address.

Forwarded booking emails stay off until you also set `INBOUND_SECRET` (any long random value) and send it from your mail provider's webhook as the `x-inbound-secret` header.

## 6. Put it online

```powershell
fly deploy --ha=false
```

It builds on Fly's computers (nothing to install) and takes a few minutes the first time. `--ha=false` keeps it to one machine.

Check it: open `https://dan-japan-trip.fly.dev` in a browser. You see an empty trip and a note about share links.

## 7. Start the group from your phone

1. On your phone, open `https://dan-japan-trip.fly.dev`.
2. Add it to your home screen: in Safari, Share, then **Add to Home Screen**; in Chrome, the menu, then **Add to Home screen** or **Install app**. It opens full screen and keeps working offline.
3. Tap **Share**, type your name, start the group. You are its admin.
4. Copy the share link and send it to your friends.
5. To use the same trip on your PC as the same person: in **Plan with friends**, copy *your link for another device* and open it on the PC. Treat that link like a key.

The trip on your PC's own server (`npm run anywhere`) is separate and can be left behind.

## While you travel

- **No signal:** the app still opens and shows the trip. Edits wait on the phone and are sent when it reconnects.
- **Battery and data:** the app checks for friends' changes every 3 seconds only while it is on screen, and stops while the phone is locked or in another app.
- **Something looks stuck:** close the app and open it again.

## Changing the app later

After changing code on the PC:

```powershell
fly deploy --ha=false
```

The address stays the same and the trip is kept. Open phones reload onto the new version by themselves.

## Useful commands

- What it is doing: `fly logs --app dan-japan-trip`
- Is it up: `fly status --app dan-japan-trip`
- Disk snapshots: `fly volumes snapshots list <volume id>` (the id is in `fly volumes list --app dan-japan-trip`)

## After the trip

- **Pause it** (keeps the trip, costs only the US$0.15 disk): `fly scale count 0 --app dan-japan-trip`. Start again with `fly scale count 1 --app dan-japan-trip`.
- **Delete it** (the trip is gone for good): `fly apps destroy dan-japan-trip`.
