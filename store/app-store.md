# Scrapbin: App Store listing (en-US)

Everything App Store Connect asks for before version 1.0 can go to review. App 6853467291, `com.vellapps.scrapbin`, iPhone only.

## App information

- Name (30 max): Scrapbin
- Subtitle (30 max): Count your electronics parts
- Category: primary Utilities, secondary Productivity
- Content rights: no third-party content
- License agreement: Apple's standard EULA

## Promotional text (170 max)

Know what's in your parts bin. Photograph a pile of electronics, check the count, and get projects you can build with what you already own.

## Keywords (100 max)

resistor,capacitor,inventory,component,breadboard,led,transistor,soldering,maker,circuit,project,bin

## Description (4000 max)

Scrapbin keeps track of the electronics parts you own, and helps you decide what to build with them.

COUNT A PILE FROM A PHOTO
Take a photo of a drawer, a tray or a heap on the bench. Scrapbin reads resistor bands, chip markings and the labels on assortment boxes, then lists every part it finds with its value, package and quantity. Fix anything it got wrong before you add it.

FIND A PART WITHOUT DIGGING
Search your inventory by name, value or package. Each part has a drawing, a count and room for a note about where you keep it. You can add parts by hand too.

BUILD WITH WHAT YOU HAVE
Ask for projects and get ideas made from your own parts. Each one lists what you have, what you'd need to buy, how long it takes and the steps to build it. Keep the ones you like.

WHAT YOU NEED
Scanning and project ideas use Anthropic's Claude AI, with your own Anthropic API key. Anthropic charges you for what you use. A scan costs about 3 to 5 cents with the most accurate model. Adding, editing and searching parts by hand needs no key.

AI can misread a part or get a circuit wrong, so check the count and the wiring before you connect power.

YOUR PARTS STAY YOURS
Your inventory is kept on your iPhone, and no account is needed. If you want a copy in your account, sign in with your email address. You can delete the account in the app at any time.

Scrapbin asks before it sends anything to Anthropic. It counts which features get used, under a random ID, and you can turn that off in Settings. There are no ads, and no tracking across other apps or websites.

## URLs and copyright

- Support: https://scrapbin.app/support
- Marketing: https://scrapbin.app
- Privacy policy: https://scrapbin.app/privacy
- Copyright: 2026 Vellapps LLC

## App Privacy answers

Same as `privacyManifests` in `app.json`. Nothing is used for tracking.

| Data | Purpose | Linked to the person | Why |
|---|---|---|---|
| Email Address | App Functionality | Yes | Optional sign-in |
| User ID | App Functionality | Yes | Optional account |
| Photos or Videos | App Functionality | Yes | Photos a person scans go to Anthropic, under their own key |
| Other User Content | App Functionality | Yes | Parts and projects: to the optional account, and to Anthropic when asking for projects |
| Product Interaction | Analytics | No | Which screens and features get used |
| Crash Data | Analytics | No | Errors in the app's own code |
| Device ID | Analytics | No | The random ID those counts and errors are kept under |

## Age rating

Answer no to everything. There is no web browsing, chat between people, or shared content.

## Notes for App Review

No account is needed. An account only keeps a person's own devices the same.

Without an Anthropic API key, you can add, edit, search and delete parts: tap Add part in Inventory.

Scanning and project ideas use the person's own Anthropic API key, billed to them by Anthropic. Scrapbin sells nothing and has no key of its own. We haven't included one because a key is a private credential tied to a billing account.

To try those features with your own key:
1. Open Settings, paste the key under "Anthropic API key" and tap Save key.
2. Open Scan and photograph some electronic parts, or choose a photo. Scrapbin asks for permission before it sends anything to Anthropic. Check the list and tap Save.
3. Open Projects and tap Suggest projects. This can take a minute or two. Open an idea to see its parts and steps, then keep it or pass.

To try an account, open Settings, tap Sign in and enter any email address you can open. We email a code, and there are no passwords. To remove the account, use Delete account in Settings.

The parts in the screenshots are made up.

## Screenshots

Five captioned panels in `store/screenshots`, 1206 x 2622 (iPhone 17 Pro). The parts are made up and drawn by soldermate. To make them again:

1. Install a simulator build on a spare iPhone 17 Pro simulator, never one with an inventory you want to keep.
2. `bun scripts/store-screenshots.ts seed <the app's Documents folder>`, with the app closed.
3. Capture Inventory, the unfinished scan, NE555 timer, Projects and Plant thirst alarm as `1.png` to `5.png`.
4. `bun scripts/store-screenshots.ts frame <captures-folder> store/screenshots`. The captions are in the script.
