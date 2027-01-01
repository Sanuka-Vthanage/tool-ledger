# ToolLedger

Sales, rentals and stock management for a single hardware shop that sells and rents construction tools. Two departments, sales and rental, share one system.

It is a Windows app. Every PC that has it works on the same data, which is kept in MongoDB Atlas.

```
ToolLedger on each PC
 ├─ window: the React pages (frontend/)
 └─ background process: the API, for this PC only (server/)  ──>  MongoDB Atlas
```

| Part | Built with |
|---|---|
| Desktop app (`desktop/`) | Electron, electron-builder |
| API (`server/`) | Node.js, TypeScript, Fastify, MongoDB driver |
| Pages (`frontend/`) | React, Vite, TypeScript, Tailwind CSS, shadcn/ui |
| Database | MongoDB Atlas |
| Backups | Nightly copy to a folder, such as a USB drive or a Google Drive folder |

The app needs the internet. Without it, pages say so and offer to try again.

## Contents

1. [Requirements](#requirements)
2. [Install Make](#install-make)
3. [Set up the database](#set-up-the-database)
4. [Run it for development](#run-it-for-development)
5. [Build the installer](#build-the-installer)
6. [Install it in the shop](#install-it-in-the-shop)
7. [Make commands](#make-commands)
8. [Settings files](#settings-files)
9. [Send an invoice on WhatsApp](#send-an-invoice-on-whatsapp)
10. [Change the invoice design](#change-the-invoice-design)
11. [Reports](#reports)
12. [Backups](#backups)
13. [Troubleshooting](#troubleshooting)
14. Reference: [roles](#roles), [security](#sign-in-and-security), [messages](#messages-to-the-user), [business rules](#business-rules), [project layout](#project-layout)

## Requirements

For development and for building the installer. The shop's PCs need only Windows 10 or 11.

| Tool | Version | Check with |
|---|---|---|
| [Git](https://git-scm.com/downloads) | any recent | `git --version` |
| [Node.js](https://nodejs.org/) | 24 | `node --version` |
| [pnpm](https://pnpm.io/installation) | 9 | `pnpm --version` |
| GNU Make | 3.81 or later | `make --version` |

With Node.js installed, `npm install -g pnpm@9` installs pnpm.

## Install Make

Make runs the project's commands, which are defined in the [Makefile](Makefile). If `make --version` prints a version, skip this section.

**Windows** (PowerShell):

```powershell
winget install ezwinports.make
```

With Chocolatey, use `choco install make`; with Scoop, `scoop install make`.

**macOS**:

```sh
xcode-select --install
```

**Ubuntu or Debian**:

```sh
sudo apt update && sudo apt install make
```

Open a new terminal afterwards and run `make --version`. The commands work in PowerShell, Command Prompt, Git Bash and any Unix shell.

## Set up the database

Once, in [MongoDB Atlas](https://cloud.mongodb.com/). One cluster holds two databases, which the app creates by itself:

| Database | Used by |
|---|---|
| `toolledger_dev` | Development and mock data |
| `toolledger` | The shop |

1. Create a cluster in the region nearest to the shop. The region decides how fast every page is.
2. Under **Database Access**, add two users with **Specific Privileges**, not an Atlas admin:

   | User | Privilege |
   |---|---|
   | One for development | `readWrite` on database `toolledger_dev` |
   | One for the shop's app | `readWrite` on database `toolledger` |

   Use long passwords of letters and numbers, as other characters have to be encoded in the address.
3. Under **Network Access**, add the shop's address if its internet connection has a fixed one. Otherwise `0.0.0.0/0` is needed, and the password is then the only protection.
4. Under **Connect → Drivers**, copy the address that starts with `mongodb+srv://`.

## Run it for development

1. Clone the repository, open its folder and create the settings file:

   ```sh
   git clone git@github.com:Sanuka-Vthanage/tool-ledger.git
   cd tool-ledger
   make env
   ```

2. In `.env`, set `MONGODB_URI` to the address from Atlas, with the development user's name and password in it.
3. Start it, and open <http://localhost:5173>:

   ```sh
   make dev
   ```

   The API and the pages reload when a file is saved. Ctrl+C stops both.

`make desktop` opens the same thing as the desktop app. It uses the development database too.

### Admin account and mock data

```sh
make admin
make seed
```

`make admin` creates an owner account, username `admin` and password `admin@1234`, or resets its password. Nothing else is changed.

`make seed` does the same and fills an empty database with about eight weeks of activity: items, customers, sales, and rentals that are out, overdue, returned and paid. It takes a minute or two. It also adds one account per staff role, all with the password `demo-pass-1`:

| Username | Role |
|---|---|
| `demo-cashier` | Cashier |
| `demo-rentals` | Rental clerk |
| `demo-stock` | Storekeeper |

These passwords are public, so both commands refuse any database whose name does not end in `_dev`. To start again, drop `toolledger_dev` in Atlas (**Browse Collections**) and run `make seed` again.

## Build the installer

1. Copy `.env.example` to `.env.production` and fill it in with the shop's own database user and `MONGODB_DB=toolledger`. Git ignores this file.
2. Run:

   ```sh
   make installer
   ```

The installer is `desktop/release/ToolLedger-Setup-<version>.exe`.

> **The installer holds the database password.** Anyone who has the file can read it, and with it read, change or delete all of the shop's data, whatever their role in the app. Hand it over privately, only to people who may see everything. Never put it on GitHub, which is public for this project, or on any other public page.
>
> If a copy gets out, change the shop user's password in Atlas, update `.env.production`, build a new installer and install it on every PC. Copies with the old password can then no longer connect.

For a new version, raise `version` in `desktop/package.json` first.

## Install it in the shop

1. Run the installer. Windows may say **Windows protected your PC**, because the app has no paid signing certificate. Choose **More info → Run anyway**.
2. ToolLedger opens by itself, and is on the desktop and in the Start menu.
3. On the first PC, create the owner account. Do this straight away: until then, whoever opens the app first can. The other PCs show the sign-in page.
4. As the owner, add the staff under **Staff** and the shop's details under **Settings**.

To update, close ToolLedger and run the new installer over the old one. The data is in Atlas, so nothing is lost. When an update changes how data is stored, older copies ask to be updated instead of saving anything wrong.

## Make commands

Run these from the project folder. `make` on its own lists them. Packages are installed when needed.

| Command | What it does |
|---|---|
| `make dev` | Runs the app in the browser with live reload |
| `make desktop` | Builds the desktop app and opens it, with the development database |
| `make installer` | Builds the Windows installer for the shop |
| `make admin` | Creates the development `admin` account, or resets its password |
| `make seed` | Fills an empty development database with mock data |
| `make restore FILE=…` | Puts a [backup](#restore-a-backup) into an empty database |
| `make lint` | Runs ESLint and the TypeScript type checks |
| `make test` | Runs the server and frontend tests |
| `make check` | Runs `lint`, `test` and a build. Use it before opening a pull request |
| `make e2e` | Runs the browser tests. Stop `make dev` first |

The tests start their own MongoDB on this PC, which the first run downloads. They never use the address in `.env`. Before the first `make e2e`, install its browser: `pnpm --dir frontend exec playwright install chromium`.

## Settings files

`.env` is for development, `.env.production` for the installer. Both are ignored by Git and must never be committed. After a change, restart `make dev`, or build and install a new installer.

| Variable | Purpose | Default |
|---|---|---|
| `MONGODB_URI` | Address of the database, with its username and password | None, required |
| `MONGODB_DB` | Name of the database: `toolledger_dev` or `toolledger` | `toolledger_dev`. Required for the installer |
| `SHOP_NAME`, `SHOP_ADDRESS`, `SHOP_PHONE` | Printed on invoices until the owner saves the shop details in Settings | Empty |
| `BACKUP_HOUR` | Hour of the nightly backup, 0 to 23, in shop time (Asia/Colombo) | `22` |

## Send an invoice on WhatsApp

This is free and needs no WhatsApp Business account. WhatsApp, or WhatsApp Web, must be signed in on the PC.

1. Open a sale or rental and choose **Print or send invoice**. On a rental it is under **More actions**.
2. Choose **Send on WhatsApp**. The customer's chat opens with a message typed in, and the invoice is copied as a PDF.
3. In the chat, press **Ctrl+V**, then **Send**.

- It uses the customer's WhatsApp number, or the phone number if there is none. Without either, there is no button.
- WhatsApp does not tell ToolLedger whether the message was sent, so nothing is recorded.
- In a normal browser (`make dev`) only the message is filled in, without the PDF.
- The PDFs are in `%APPDATA%\ToolLedger\data\invoices`, which is emptied each time the app starts.

## Change the invoice design

The owner can use their own logo and design, under **Settings**, **Invoice design**. One design is used for sales and rentals.

1. Choose **Upload logo**. This is optional.
2. Choose **Copy AI prompt** and paste it into an AI such as ChatGPT or Claude. Add a picture of an invoice you like, if you have one.
3. Save what it gives you as an `.html` file.
4. Choose **Upload design** and check the three examples in the preview.
5. Choose **Use this design**.

**Preview** on the same page always shows the design in use, with made-up customers and amounts.

- If the file cannot be used, the app lists what is wrong. **Copy problems** copies the list, to paste back into the AI.
- The design is used for every invoice opened from then on, also older ones. The amounts do not change.
- **Use the standard design** switches back and keeps the file. If a design does not work for an invoice, the standard one is shown, so printing never stops.
- A picture, PDF or Word file cannot be uploaded: it does not say where the amounts go. Give it to the AI instead.
- Designs are HTML and CSS with placeholders such as `{{customer_name}}`. All of them are in `frontend/src/features/print/template.ts`. Scripts and files from the internet are refused.

## Reports

On the **Reports** page the owner picks a report and the days it covers, up to a year at a time. **Download CSV** saves it for Excel or Google Sheets, with more columns than fit on the screen. **Print** opens it on A4, to print or save as PDF.

| Report | Shows | Counted on |
|---|---|---|
| Sales | Each sale, or each item sold | The day of the sale |
| Rentals | Each rental: billed, paid and owed | The day the tools went out |
| Income | Each day, or each payment | The day the money was paid |
| Items | How many were sold and rented out, and the sales they made | The day of the sale, or the day the tools went out |

- Paid and owed are as they stand now, not on the last day of the period.
- Archived sales and rentals are left out. Cancelled sales are listed, but not in the totals.
- Goods sold on a rental invoice are in the rentals, items and income reports, not in the sales report.
- The files hold customers' names and the shop's income, so be careful who gets them.

## Backups

The app saves a copy of all shop data to a folder on the PC. Atlas cannot save to Google Drive by itself, and free Atlas clusters have no backups of their own, so set this up on at least one PC.

1. In the desktop app, sign in as the owner and go to **Settings → Backups**.
2. Choose **Choose folder** and pick a place. A folder named `ToolLedger Backups` is made there, and the first backup is saved at once:

   | Where | How |
   |---|---|
   | Google Drive | Install [Google Drive for desktop](https://www.google.com/drive/download/) on the PC and sign in. Then pick a folder in its drive, for example in `G:\My Drive` |
   | USB drive | Plug it in and pick the drive |

After that:

- **Back up now** makes one at any time. When it says **Saved**, a USB drive can be ejected and taken out.
- One is also made every night at 22:00 shop time while the app is open. A missed night is caught up the next time it opens.
- While a USB drive is not plugged in, the nightly backup waits, and is made within a minute after it is back. ToolLedger never writes to another drive, as that has no `ToolLedger Backups` folder. To take turns with two drives, choose the folder once on each.
- **Settings** in the menu gets a red mark when a backup failed, or when there has been none for a week.
- The newest 30 are kept, plus the first of each month for 12 months. Only backups that this PC made are deleted.

With a Google Drive folder, ToolLedger knows only that the file was saved on the PC. Google's own app uploads it, so look in Google Drive now and then.

> **Backups are not encrypted.** They hold customer details and password hashes. Keep USB drives somewhere safe, and use a Google account that only the owner can open.

### Restore a backup

A backup goes only into a database without records, so nothing is ever overwritten by accident.

1. Copy the backup file into the project folder.
2. Close ToolLedger on every PC.
3. If `toolledger` still has records, first make sure that you no longer need them, then drop it in Atlas (**Browse Collections**). **This cannot be undone.**
4. Run:

   ```sh
   make restore FILE=toolledger-2027-01-31-2200-31.json.gz ENV=.env.production
   ```

Everyone has to sign in again, and each PC's backup folder has to be chosen again.

Try a restore now and then, as a backup is only proven once it has been restored. Without `ENV=…` it goes into the development database.

## Troubleshooting

| Problem | Solution |
|---|---|
| `make` is not recognized | [Install Make](#install-make), then open a new terminal |
| "MONGODB_URI is not set" | Fill it in in `.env` |
| "The shop's data could not be reached" | Check the internet connection. If that works, check **Network Access** in Atlas, and that the database user's password has not changed |
| "This version of ToolLedger is too old for the shop's data" | Install the newest version on this PC |
| "Another program is using port 47600" | Restart the PC |
| Port 5000 or 5173 is already in use | Another `make dev` may still be running. Stop it, or the program using the port |
| Something else goes wrong in the app | The log is in `%APPDATA%\ToolLedger\data\toolledger.log`. It holds no passwords |
| "The backup folder is not there right now" | Plug in the USB drive, or start Google Drive for desktop. If the drive has a new letter, choose the folder again |

## Roles

- `owner`: everything, including staff accounts, voiding, reports, the archive and deleting
- `cashier`: customers and sales
- `rental_clerk`: customers and rentals
- `storekeeper`: stock; sees customer names only

Everyone can see the dashboard and the inventory.

## Sign-in and security

- A session ends after 2 hours without use, 12 hours after signing in at the latest, and when the app is closed. Sessions are kept in the database, so signing out, a new password or a deactivated account ends them at once.
- 5 wrong passwords for one account from one PC, or 30 from one PC, block sign-in there for up to 15 minutes.
- Roles are checked by the API on the PC itself. They protect against mistakes and curiosity, not against someone who takes the database password out of the installer.
- The API listens on `127.0.0.1` only, so other devices on the network cannot reach it.
- The window runs in Electron's sandbox and shows only ToolLedger. Other links open in the normal browser.
- Rentals, sales, customers and items have a random `public_id`, which is their `id` in addresses and in the API.
- A Content-Security-Policy is sent with every page: scripts must be files of the app, never inline.

## Messages to the user

- Something worked: a success toast.
- The input was refused (400): beside the field or at the top of the form, no toast.
- Anything else went wrong: an error toast, sent from `frontend/src/app/providers.tsx`. A mutation can choose with `meta: { errors: "toast" | "inline" }`.
- A page or a picker could not load: the reason where the data would be, with "Try again".

## Business rules

- Money is whole cents, never floats. The API sends it as text, such as `"1500.00"`.
- Times are stored in UTC and shown in shop time (Asia/Colombo).
- Every change is saved completely or not at all, and changes happen one at a time across all PCs. So two people cannot sell the same last item, and no invoice number is given out twice. An archived sale or rental keeps its number, and a deleted one leaves a gap.
- Every stock change creates a `stock_movements` record (`server/src/services/inventory.ts`).
- Every transaction has a department: `sales` or `rental`.
- Rent is the cheapest mix of day, week and month rates, charged when tools are returned.
- A deposit is held for the customer. It is not income until it is put towards the bill, and what is left is given back once every tool is returned.
- Nothing is deleted straight away. The owner archives a record, and on the **Archive** page restores it or deletes it permanently:

  | Record | Archived | Can be deleted permanently |
  |---|---|---|
  | Sale | Its goods go back in stock, and its payments no longer count as income. Restoring reverses this, if the goods are still in stock | Always |
  | Rental | The same, for tools still out and goods sold. Tools that came back damaged or lost stay out of stock | Always |
  | Customer | Hidden from lists. Existing sales and rentals keep them | If on no sale or rental, archived ones included |
  | Item | The same. Not while any are out on a rental | The same, with its stock history |
  | Staff account | Cannot sign in | If it has recorded nothing |

  Archived sales and rentals are kept with their payments in `archived_invoices`. Each step is written to `audit_logs`.
- A credit sale needs a customer. Payments on it are recorded later on the sale.

## Project layout

| Folder | Contents |
|---|---|
| `server/src/api/` | Routes under `/api/v1`, kept thin |
| `server/src/services/` | Business logic |
| `server/src/db/` | Database connection, transactions and record types |
| `server/src/cli/` | `make admin`, `make seed`, `make restore` and the server for `make e2e` |
| `server/tests/` | Server tests (Vitest) |
| `frontend/src/features/` | One folder per screen area |
| `frontend/src/components/ui/` | shadcn/ui components |
| `frontend/src/components/app/` | Shared parts built on them |
| `frontend/e2e/` | Browser tests (Playwright) |
| `desktop/src/` | The Electron app |
| `scripts/` | Helpers for `make env` and `make dev` |
