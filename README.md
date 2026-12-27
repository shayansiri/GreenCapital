# Green Capital

A trading challenge platform with a Persian dashboard and a browser based trading terminal

![Green Capital home page](screens/home.jpg)

## Follow an order

Pick an account size and the checkout shows the price and the rules for that challenge

The order keeps a copy of those rules so changing a plan later leaves earlier purchases alone

![Challenge options and checkout](screens/checkout.jpg)

Once payment clears the trader can follow each phase from the dashboard

![Trader dashboard with two active challenges](screens/dashboard.jpg)

## The part worth testing twice

A trader can close a payment tab and still finish the transfer on a phone

That is why closing the tab leaves the order open

For card transfers the trader can cancel an unpaid order from billing

If a payment notice is already waiting to be processed the order stays open

If the transfer shows up after cancellation the app records it for review instead of opening a trading account

The tests also send the same payment notice twice and check that the trader gets one account

## What happens during a restart

In a five minute load test we ramped up to 2000 simulated accounts

That count tells us how many accounts joined the test but not how many trades could finish at once

In a separate test with eight simulated workers the shutdown timer ran out after 20 seconds

A background job still had two seconds of work left

The test intercepted the forced stop so we could see when the write finished

[Try the timing demo](worker-lab/README.md)

## Run it locally

Use Node 22 or 24 with npm and OpenSSL in a Bash shell

Start in a fresh checkout with an empty local database

```bash
npm ci
export MARKET_FEED=simulated
export CREDENTIALS_SECRET="$(openssl rand -hex 32)"
npm run setup
npm run dev
```

Open [the local app](http://localhost:3000) and use a demo login printed during setup

Keep the same secret when you restart the app with the same database

The screenshots use sample data and the local walkthrough needs no real payment

## Run the checks

```bash
npm run typecheck
npm test
```

For just the card transfer cases

```bash
npm test -- tests/variza-flow.test.ts tests/variza-webhook.test.ts
```

## Where to look

[Order handling](src/server/services/orders.ts) checks ownership and handles cancellation inside a database transaction

[Payment delivery](src/server/services/variza.ts) matches incoming transfers to orders and records late payments

[Checkout tests](tests/variza-flow.test.ts) cover both ways the payment and cancellation can arrive
