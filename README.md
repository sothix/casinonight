# CasinoNight

A casino night for a party — double-zero roulette, blackjack and Three Card Poker: a **TV screen** that shows everyone's chips, **phones** that bet
their own balance, and an **admin page** for the host. Nothing to install apart from Node.js.

## Start it

In this folder, in PowerShell:

```powershell
npm start
```

The first time, Windows asks whether Node.js may use the network: tick **Private networks** and allow it
(otherwise phones can't connect). The window prints the addresses:

| What | Where |
|---|---|
| TV screen | `http://localhost:8080/tv` (press **F** for full screen) |
| Admin | `http://localhost:8080/admin` (password in `.env`) |
| Phones | `http://<this laptop's Wi-Fi address>:8080` (shown on the TV and the admin page) |

Phones must be on the same Wi-Fi as the laptop. Stop the server with **Ctrl+C**.

**Which TV browser:** the TV page needs Chrome 79 or newer: LG TVs from 2021 on (their own web browser), a
Fire TV stick with the Amazon **Silk** browser, or the laptop plugged in by HDMI. If a TV's browser is too
old, the page says so in a red box, and the server window prints which browser it was.
When a TV screen opens (and when it goes in or out of full screen), the server window prints how many pixels
its browser draws and how the page is laid out. A Fire TV stick's Silk lays pages out as a small 960-wide
screen and blows them up; the TV page asks such browsers for a 1920-wide layout instead (and in full screen,
where Silk won't, shrinks itself to the same layout), so it looks like it does on a big monitor and is drawn
in full 4K. On a TV stick the first press of OK turns on full screen and sound together (browsers only allow
sound after a press). If the edges are cut off in full screen, turn off the TV's overscan (on an LG: Picture →
Aspect Ratio Settings → Just Scan).

**Joining by QR code:** the TV shows a small QR code next to the address, and a big "Scan to join!" card
when you switch it on (admin page → Phones & security, or press **J** on the TV's keyboard). Scanning it
opens the phone page; the player then types the join code you give them. Type your Wi-Fi's name under
that switch, spelled exactly as it is (e.g. **HomeWiFi**), and the card says which Wi-Fi to join first. With
`WIFI_PASSWORD=...` in `.env` as well (restart the server after adding it), the card shows two codes:
**1** joins the Wi-Fi (a phone's camera offers to join it) and **2** opens the game. The small code at the
top of the TV gets a Wi-Fi one beside it too. The password goes
only to the TV page, never to the phones or the admin page, but anyone who can see the TV can scan it. A phone on another Wi-Fi, or on mobile data, can't reach the laptop at all: on an iPhone
Safari says the server "stopped responding". Android's Chrome also asks once to allow local network
access, so say yes.

**Staying joined:** a phone that has joined stays joined for 7 days, through server restarts and new rounds,
so it can close the page and scan the code again without a new word. Its login is kept by the browser it
joined in, but the server also remembers the phone's Wi-Fi device (its MAC address and its address on your
network, which this laptop can see; kept only as a scrambled hash in `data/state.json`). So if the phone
opens the game in another browser (a QR scanner's own viewer, then Safari or Chrome), it goes straight in as
the same player, and the admin Log says "…'s phone came back in another browser". Phones use a private
Wi-Fi address for each network, usually the same every time; if it changes (the phone forgot the Wi-Fi,
or its private address is set to rotate), or its address on the network does, it just needs a new word.

## A night

A **round** is one game: everyone starts with the same cash, it ends at the time you set, and the best
balance wins the prize. Each **spin** of the wheel is one bet-and-spin inside the round.

1. **Admin page → Add a player** (as many as you like; they start with the round's cash). Two people with
   the same name? Add an initial: "Robin B" and "Robin M". **Names already recorded** (under the
   form) lists everyone whose name the announcer already has: **+ Add** puts them at the table with no new
   recording.
2. Press **Join code** next to them: a word like **FROG**. They scan the TV's QR code (or open the
   address) and type the word.
3. **Round → When does this round end?** Set a time, e.g. 22:00. The TV counts down, nags
   ("Only 10 minutes left to win!") and the announcer calls out 30, 15, 10, 5 and 1 minutes left.
4. Players tap chips onto the felt on their phone. The chips show up on the TV straight away, and the
   balance on the phone goes down as they bet.
5. **Spin the wheel** on the admin page (the virtual wheel spins on the TV and every phone), or press
   **No more bets**, spin your real wheel and tap the number it landed on.
6. Winnings are paid automatically, the TV shows who won ("CHLOE WINS $875!") and the leaderboard
   re-ranks. **Next spin** opens the betting again.
7. At the end time bets close; chips already down get one last spin, then the round is over and the TV
   shows the podium. Hand out the prize, then **Start a new round**: everyone goes back to the same cash.

**Topping everyone up**: admin page → Players → **Give everyone chips**. Type an amount and **+ Add to every
player** adds it to every current player's balance (one line in the Log). A player's own **+ Add**, **− Take**
and **Set balance** change just them.

**The bet feed**: as players bet, the TV pops up a line about it in the bottom corner — "Alex fancies 17
straight up", "Jo dips a toe in the water", "Priya is going big with this one! $100 on 17", and in red
"ALL IN! Sam is going for broke!" The big bets and the all-ins are called out loud too ("Alex is going big!").

**Winning streaks**: a spin that pays a player back more than they put down counts as a win; any other spin
they play ends the streak (sitting a spin out doesn't). Two wins in a row puts 🔥2 next to their name on the
TV and phones. From three, the TV shouts it ("Alex is ON FIRE — 3 wins in a row!", "Alex is on fire!",
"Four in a row!"), the feed notices when they bet again, and the end of a streak gets a line too. The podium
at the end of a round shows the **biggest win** and the **longest streak**, in case you have side prizes.
A new round starts everyone's streak from zero.

**Auto mode** (Settings): the countdown starts with the first bet, "NO MORE BETS" flashes, the wheel
spins, the result shows, and the next spin opens, all by itself. The countdown, spin length and how
long the result shows are all in Settings.

**Sound**: the TV plays the ball rolling and clicking into a pocket, a bell for "no more bets", beeps in
the last seconds and fanfares for wins, and an announcer calls the numbers and the winners. Browsers only
play sound after a click, so **click the TV screen once** after opening it. 🔊 and 🗣 in its top corner
turn the sound and the announcer on and off. Phones play only their own sounds (chips, their wins).

## Blackjack

There's a blackjack table too, on the same balances and leaderboard. Each phone has two tabs, **🎡 Roulette**
and **🃏 Blackjack**, and a player can have chips on both at once. Everyone at the blackjack table plays the
same hand against one dealer:

1. Tap chips to bet (Undo, Repeat, Clear). The betting countdown starts with the first bet.
2. The cards are dealt. If the dealer shows an Ace, each player can take **insurance** (half the bet, pays
   2 to 1 if the dealer has blackjack). The dealer checks for blackjack before anyone plays.
3. Everyone plays at the same time: **Hit**, **Stand**, **Double** (any first two cards) or **Split** (a pair, up
   to 4 hands; split Aces get one card each). Every split adds time for the table (half the time to play).
   In the last 5 seconds a player who still has a hand open hears a beep each second; when the time runs
   out, hands still open stand (the phone says so, and the log notes "time ran out").
4. The dealer turns over the face-down card and draws to 17 (standing on soft 17). Blackjack pays 3 to 2,
   a win 1 to 1, a tie gets the bet back.

The table runs by itself. The TV's **🃏** button shows the blackjack table instead of the roulette felt (**🎡**
switches back, G goes through the games): every player's cards, the dealer's, and who won. The game that isn't shown has a
small line in the corner, and the announcer only calls the one on screen. The admin page's **Blackjack** card
shows what's happening (the **Log** lists every hand's cards and results), can **Deal now** or **Cancel hand** (every bet goes back), and sets the times. When
the round's end time comes, a hand with bets down is still dealt and played out; the round ends when both
tables have paid out. The server deals from a 6-deck shoe it shuffles itself; the dealer's face-down card
and the cards still to come never leave it.

## Three Card Poker

A third table, **♠ Poker** on the phones, also on the same balances and leaderboard. Everyone plays the same
hand against one dealer:

1. Tap **Ante** or **Pair Plus** to pick where your chips go, then tap chips (Undo, Repeat, Clear). You can bet
   either or both. The countdown starts with the first bet. Up to 16 players a hand (one deck deals three cards
   each and three for the dealer): a 17th is told the table is full and bets on the next hand. An Ante needs
   the same again left over to Play it: with $100, a $50 Ante and a $5 Pair Plus is refused (that leaves $45).
   That Play money is kept back until you decide, so roulette and blackjack can't spend it either.
2. Everyone gets three cards (the dealer's stay face down) and decides at the same time: **Play** (the same
   again as your Ante) or **Fold** (you lose the Ante, and the Pair Plus with it). With Pair Plus only there's
   nothing to decide. When time runs out, an undecided hand is played by the book: Queen-6-4 or better is
   played, anything lower is folded.
3. The dealer turns over three cards and needs **Queen high or better** to qualify. If the dealer doesn't
   qualify, your Ante pays 1 to 1 and your Play bet comes back. If the dealer qualifies, the better hand wins
   (Ante and Play each 1 to 1), and a tie gets them back.
4. **Ante bonus** (if you played, whatever the dealer has): straight 1, three of a kind 4, straight flush 5 to 1.
   **Pair Plus** (your hand alone): pair 1, flush 4, straight 6, three of a kind 30, straight flush 40 to 1.

Hands, best first: straight flush, three of a kind, straight, flush, pair, high card (with three cards a
straight beats a flush). The TV's **♠** button shows the poker table (**🎡** roulette, **🃏** blackjack; G goes
through them), and the admin page's **Three Card Poker** card can deal now, cancel a hand and set the times.
A fresh deck is shuffled by the server for every hand.

## The announcer's voice (ElevenLabs)

The TV can use a proper announcer voice instead of the browser's robot voice. ElevenLabs records about
about 85 short lines once ("Seventeen, black!", "No more bets!", "Straight up! Thirty-five to one!",
"Only ten minutes left…"), they're saved in `public/voice/`, and the TV plays them with no internet needed.
The whole pack is about 1,800 characters: well inside ElevenLabs' free 10,000 a month.

1. Make a free account at elevenlabs.io, then **Developers → API keys → Create** (it only needs Text to
   Speech and read access to Voices). Put the key in `.env`: `ELEVENLABS_API_KEY=...`
2. `npm run announcer -- --list` shows the voices you can use. Put the one you like in `.env`, e.g.
   `ELEVENLABS_VOICE=Liam` (without it, the script picks the most announcer-sounding one).
3. `npm run announcer` makes the clips. Reload the TV screen.

To change a line, edit its wording at the top of `scripts/announcer.js` and run
`npm run announcer -- --only nmb` (the line's name). After changing the voice, `--force` re-makes them all.
`--dry` shows every line and the character count without using any credits.
On the free plan only ElevenLabs' own voices work through the API, and ElevenLabs is retiring those
on 31 Dec 2026 — clips you've already made keep working.

**Players' names.** When you add a player, the server records six lines with their name in the same
voice: "Chloe wins!", "Chloe takes the lead!", "Chloe wins the round!", "Chloe is going big!", "Chloe is all
in!" and "Chloe is on fire!" (about 110 characters). Players added before a new line existed get just the
missing ones recorded when the server starts. It takes a
few seconds and needs internet then; the admin page shows "🔊 Name recorded" with a ▶ to hear it. If a
name comes out wrong, type how to say it in **Say it as** (e.g. Shiv-awn for Siobhan) and press **Remake**;
Remake also records a fresh take you might like better. Name clips are kept in `voice-names/` by their words
and voice — capitals and spaces don't matter — so a name used again (tonight, or next party after a fresh
start) comes back without being recorded again. Without a clip the announcer uses the general lines.

The pack in `public/voice` is **David - Sports Arena Announcer** (a Voice Library voice: re-making his
clips needs a paid ElevenLabs plan, playing them doesn't). `voice-packs/charlie/` keeps the earlier free
Charlie pack: copy its files into `public/voice` to switch back, then reload the TV.

## The ball's sound

The TV plays a recording of a real spin, `public/sounds/spin-0.mp3`, timed so its last click (the ball
dropping into the pocket) comes exactly as the ball on screen settles. The TV finds that click in the
recording itself. A spin shorter than the recording skips its start: with the 8-second spin you hear its
last 6 seconds, and a longer **Spin lasts** in Settings plays more of it. To use a different recording, copy
it there (it should end with the ball settling; spin-1.mp3 and on for more) and run `npm run sounds`, which
adds it to the list without using any credits.

**Lining it up by hand** (admin page → **Ball sound timing**): the recording's waveform with a green line
where the ball lands and a red line where the sound is cut off (it fades out there). Drag them, or nudge them
with the buttons; **Zoom on the drop** shows the end close up. **Test spin** plays it on the laptop with a
small wheel, through the same code as the TV, and LANDED flashes as the ball settles. **Save** and the TV uses
it from the next spin; **Automatic** goes back to the click the TV finds by itself. A TV's own sound can lag
its picture a little, so if the click sounds late on the TV, move the green line a touch to the right.

`npm run sounds` also makes a set with ElevenLabs sound effects (2 rolls and 3 drops, about 900 credits).
**Settings → Ball sound on the TV** picks between the recorded spin, the ElevenLabs ball and the sound the
browser makes itself.

## The CasinoNight logo

A cartoon Jack Russell in her own colours, with "CASINO" curved over her and "NIGHT" under her in
Hobo, is printed faded in the middle of the TV's blackjack and poker tables and behind the phones' card
tables: `public/logo-felt.png` (the background around her is see-through). Under her on each TV table is the
game's name, curved in Hobo in plain faded white (`public/felt-blackjack.png`, `public/felt-poker.png`; the
tan versions with the dog's dark outline are kept as `art/felt-logo/felt-*-tan.png`); the
dealer's cards, "Place your bets!" and the seats go over them, like a printed felt. The two ends of each TV
table have that game's rules, either side of her (blackjack's payouts on the left and the dealer rule on the
right; poker's Ante Bonus pay table on the left and Pair Plus on the right), above the players' seats so a
full table doesn't cover them. The lettering is drawn into the
pictures, so the TVs and phones don't need the Hobo font (it's only needed to make them again, and isn't
included here: it's a commercial font, so put your own copy at `art/felt-logo/hobo.ttf`). How faded it is: `opacity` in the `.feltLogo` (0.4), `.feltName` (0.4) and `.feltSide` (0.62) rules in
`public/tv.html`, and the `.bjFelt::before` rule in `public/play.html` (0.2).

To make them again (another picture or wording): in `art/felt-logo`, run `node server.mjs`, open
http://127.0.0.1:8094/make.html?names=white in a browser on this laptop (leave off `?names=white` for tan
names), and copy the `logo-felt.png`, `felt-blackjack.png` and `felt-poker.png` it saves there into
`public/`. `public/logo.svg` is the earlier
one-colour chip logo.

## Keeping it fair

- The server decides everything: the spin (a fair random number, drawn only after bets close), the
  payouts and the balances. A phone can only ask to place or take back its own chips while bets are open.
- A join code is a word that works **once**, for 10 minutes. Joining signs out that player's other phone,
  so a code can't be shared or reused. The admin can sign a phone out at any time. A phone only comes back
  by its Wi-Fi device while its login still stands: signing it out, a new word on another phone, removing
  the player, or 7 days ends that too. Its MAC address and its network address must both match, so two
  phones behind a Wi-Fi extender that shows them with one MAC address are still told apart.
- Wrong codes or admin passwords lock that device out for a while after 5 tries, and 15 wrong join codes
  in the room pause joining for 2 minutes (the admin page says so), so a cheat with several phones
  can't keep guessing words.
- The admin page needs the password in `.env` (`ADMIN_PASSWORD`). Every balance change, join and round
  is in the **Log** on the admin page.
- Keep the laptop to yourself: whoever sits at it can open the admin page, and can read `.env`.
- It runs over plain http on your Wi-Fi, so don't use it on public Wi-Fi.

## Files

- `server.js`: the server (no packages). `public/`: the TV, phone and admin pages and their shared code.
- `lan-device.js`: finds a phone's Wi-Fi MAC address in this laptop's network table, to know it again.
- `data/state.json`: players, balances and history, saved as you play, so a restart picks up where it
  left off. Delete the `data` folder to start a fresh night (all balances go).
- `.env` (copy `.env.example`): the admin password (and `PORT=` to use another port, `WIFI_PASSWORD=` for the TV's Wi-Fi QR code).
  Restart the server after changing it.
- `index.html`: the stand-alone board with no server, for a night without Wi-Fi (also at `/offline`).
- `.htaccess`: stops Apache (e.g. WAMP) from handing out `.env` or the saved data, if this folder is in its `www`.

## Licence and disclaimer

The code is free to use, copy and change under the [MIT licence](LICENSE). It comes **as is, with no warranty
of any kind**, and its author is not liable for anything that comes from using it. The licence has the exact
words.

- It's a party game played with pretend chips. It takes no real money, pays none out, and isn't meant for real
  gambling. If your night has prizes, check what's allowed where you live first.
- You run it at your own risk. You're responsible for the laptop, your Wi-Fi and `.env` (the admin password
  and the ElevenLabs key).
- Not affiliated with ElevenLabs.

These files keep their own terms, not MIT:

- The Original Surfer font (`fonts/`, `art/felt-logo/`): the SIL Open Font License 1.1, in `fonts/OFL.txt`.
- The announcer's voice (`public/voice/`, `voice-packs/` and the name clips it records) and the ElevenLabs
  sound effects in `public/sounds/`: made with ElevenLabs, under ElevenLabs' terms.
- The recording of a real spin (`Roulette_ball_drop_spinning.mp3`, `public/sounds/spin-0.mp3`): the terms of
  wherever it came from.
- Hobo isn't included: it's a commercial font.
