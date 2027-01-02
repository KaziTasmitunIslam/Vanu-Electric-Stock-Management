# Vanu Electric: Stock Management

A website for Vanu Electric. The first section is **Due delivery**: clients pay an advance, and the
goods go out later on one or more chalans.

The website runs on GitHub Pages. All entries are kept in your own Google Sheet.

## Setup (once)

### 1. Prepare the Google Sheet

1. Go to <https://sheets.new> and name the new sheet, for example `Vanu Electric Data`.
2. Open **Extensions > Apps Script**.
3. Delete the sample code there. Copy everything from `google-apps-script/Code.gs`, paste it in and save (Ctrl+S).
4. Go back to the Google Sheet and reload the page. After a few seconds a **Vanu Electric** menu appears next to Help.
5. Choose **Vanu Electric > Set up sheets and password**. Google asks for permission the first time:
   choose your account. If it says the app is not verified, choose **Advanced > Go to ... (unsafe)**.
   This is the code you just pasted, and it can only use this one sheet.
6. If nothing happens after you allow it, choose the menu item once more. Then type a password for the website.

### 2. Publish the backend

1. In Apps Script, choose **Deploy > New deployment**.
2. Click the gear icon and choose **Web app**.
3. Set **Execute as** to **Me** and **Who has access** to **Anyone**. The password still protects your data.
4. Click **Deploy** and copy the **Web app URL**. It ends with `/exec`.

### 3. Connect the website

Open `assets/js/config.js` and paste the link between the quotes:

```js
API_URL: "https://script.google.com/macros/s/XXXX/exec",
```

### 4. Put it online

1. Commit and push all the files to the `main` branch.
2. On GitHub, open the repository, then **Settings > Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or two the page shows your website link. Open it and sign in with your password.

On a free GitHub account the repository must be public for Pages to work. That is fine: the code has no
password and no client data in it. Never write the password in any of these files.

## Daily use

The top menu has the main sections. **Cheques**, **Extra Payments**, **Clients**, **Company** and **Catalog** are inside **More**.
To move a section in or out of More, move its line in `index.html`.

| When this happens | Do this |
| --- | --- |
| A client pays and will choose products later | **New advance > Open advance** |
| A client orders fixed products | **New advance > Against a bill**, then enter the bill no, date and products. Add the money later with **Receive payment** |
| A client pays more money | Open the client, then **Receive payment** |
| Goods go out | **Add chalan**. On a bill, type the quantity beside each product. On an open advance you can leave the rate empty |
| The rate is decided later | Open the client and press **Set rate** on that chalan |
| The advance is used up | Open the client and press **Write bill**. Enter the bill no and date, and tick its chalans |
| A small amount of product is left at the end | Open the client and press **Settle and complete**. Choose **Cashback**, **Settle in bill** or **Move to new advance**, and enter the bill no |
| A client pays what was left on a bill | **Bills**, then **Receive payment** |
| A bill has a delivery charge or other extra cost | **Bills**, open the bill, then **Add charge**. Tick it when the client has paid it |
| A client needs an invoice | **Bills**, open the bill, then **Print invoice**. Choose "Save as PDF" to send it |
| You invest in a company | **Investment**, then **New company** with the year it is for. Inside the company, press **Add investment** for each payment |
| You give a company products instead of money | **Investment**, open the company, then **Add investment** and tick **Product**. Enter the amount, bill no and product names |
| A client pays a company directly | **Investment**, open the company, then **Add investment** and tick **Client**. Enter the amount, bill no and client name. This does not change the client's account in Due delivery |
| A company gives money back | **Investment**, open the company, then **Add money back**. Choose **Money returned** or **Cashback**. This also works on a closed contract |
| Products come in or are sold | **Stock**, then **Add entry** beside the product. Enter how many were added or sold and the chalan no |
| A cheque passes | **Cheques**, then **Mark as passed** beside the cheque. The same button is beside the payment itself |
| You pay someone for anything else | **Extra Payments**, then **New name**. Inside the name, press **Add payment** for each payment |
| A client takes products on a bill and pays later | **Party Ledger**, then **New client**. Inside the client, press **Add bill** each time they take products and **Receive payment** each time they pay |
| You let a client pay less than they owe | **Party Ledger**, open the client, then **Less amount**. What you will still get goes down, but it is not counted as money received |
| Something was typed wrong | Open the client and press **Edit** on that line |

An open advance is counted in money. A bill has no rates or totals, so it is counted in pieces, cartons and sets.
Every product line counts pieces, cartons or sets. The rate is per carton or per set when you choose those. For cartons, the
form asks how many pieces are in one. The number comes from **Catalog** and can be changed on a line. Changing it in Catalog
later does not change saved bills and chalans. A bill still counts cartons and pieces apart, so deliver what is on the bill.
**Home** counts every carton as its pieces. Sets are shown as sets.
A chalan without a rate is not taken from the advance until you set it. In the Google Sheet it shows as rate 0.

A chalan can go over the advance or the bill. The website warns you but still lets you save it.

**Bills** shows every bill as paid, part paid or not paid. For an open advance, the bill amount is the total of its
chalans, and the money received pays the oldest bill first. For a bill with fixed products, fill in **Bill amount**
if you want to track what you will still get.

Extra charges are only on the bill. They never change the advance or the balance in Due delivery. An amount settled
with **Settle in bill** pays the extra charges on that bill first. To print your address and phone number on invoices, fill in
`SHOP_ADDRESS` and `SHOP_PHONE` in `assets/js/config.js`.

**Home** shows the top products, the top clients, sales by month and what is still to do. A bill counts as sold on its
bill date. Goods from an open advance count when they are delivered. A sale without a rate or bill amount adds nothing
to the sales amount.

**Due delivery** has two lists, **Open advance** and **Bills**. When everything is delivered, a deal waits in
**Complete pending**. It moves to **Complete** only after you press **Complete deal** and save the form.

A completed deal moves to **Completed deals** at the bottom of the client's page and can no longer be changed. Press
**Undo** there to open it again. The **Settlements** tab in the sheet keeps one row for each completed deal.

**Investment** lists the companies by the year the money is for. For another year, add the company again with that year. Each year has its own note and its own investments. If a company has several contracts in one year, fill in **Contract**, or press **Add contract** on its page. Each contract then has its own note and investments. A new contract can start while another is still running. Press **Mark as closed** when one is complete. It moves from **Running** to **Closed** and cannot be changed until you press **Open again**. The amount is also written in words. It is
separate from sales and advances, and is saved in the **Investment Companies**, **Investments** and **Investment Products** tabs.

**Stock** shows every product from Catalog with how many are left. A product has one entry for each day, with what was added and
sold on each chalan. For the first entry you type how many you had before. After that, each day starts with what was left on the
entry before it. You can change that number, but then you must write why, and the note is saved. If you correct an older day, the
days after it are counted again, up to a day where the number was typed by hand. Cartons are counted as pieces. A product can also
be counted in sets, chosen in its first entry. The entries are sorted by the year of their date. What is left at the end of a year
is what the next year starts with. An older year shows what was left when it ended. If the day already has an entry, a new one is added to it. Stock is separate from
Due delivery: a chalan there does not change the stock by itself. It is saved in the **Stock** tab.

**Cheques** lists every payment by bank that has a cheque no: advances and cashback in Due delivery, investments and money back,
payments in Party Ledger, and Extra Payments. The forms ask whether the cheque has passed, and it can be changed at any time, also in a completed deal or a
closed contract. Cheques saved before this was added count as not passed until you mark them. A cheque is counted in the totals
only after it has passed. Until then a client's advance does not include it, and their deal cannot be completed. Deals that are
already complete keep their totals. The sheet keeps the status in the **Cheque Passed** column of each payment tab, and the
amount columns there always show the full payment.

**Extra Payments** keeps who you paid and every payment made to them, by cash, bank or both. A name can be a saved company, a
saved client or any other person. The number and address are optional. For a saved company or client they come from **Company** or
**Clients** and are changed there. These payments never change Due delivery, Bills or Investment. They are saved in the
**Extra Payment Names** and **Extra Payments** tabs.

**Party Ledger** keeps what each client took, what you received and what you will still get. A bill has only its date, bill no and
total amount. A payment can be by cash, bank or both. The first entry of a client asks how much you will still get from before.
After that it is filled in from the earlier entries. You can change it, but then you must write why, and the note is saved. The list runs by date and shows what was still to get after each entry. A
client who paid more than the bills shows as **Client paid extra**. The entries are sorted by the year of their date. What is still to get
at the end of a year is carried into the next one, and an older year shows what was still to get when it ended. This ledger is separate from Due delivery, Bills and the sales on
Home, so do not enter the same bill in both. It is saved in the **Party Ledger Clients** and **Party Ledger** tabs.

**Company** keeps the companies you invest in, with owner, number, address and a note, in the **Companies** tab. A change
there also changes the company in Investment and Extra Payments. **Clients** keeps each client with an optional contact name, number and
address. **Catalog** keeps each product with its size. The forms suggest what is saved there. Every time a form is saved,
the website checks its client, company and products, and asks about any that are not saved yet.
A client you choose not to save still has an account in Due delivery.

## Good to know

- **The website opens with the last copy** kept on this computer and then brings the newest from the sheet. While it does,
  the button at the top says **Updating…**. **Sign out** deletes the copy, so do that on a computer other people use.
- **Saving happens in the background.** The form closes at once and the corner shows how many changes are still being
  saved. Click it to see them. Keep the page open until it says **All saved**. The browser warns you if you close it too early.
  Without internet, the website keeps trying by itself. A change the sheet refuses stays in the list in red until you
  try again or discard it.
- **Undo a mistake:** in the Google Sheet, use **File > Version history**.
- **Editing the sheet by hand** works, but do not change the ID columns or rename the headings.
  Press **Refresh** on the website afterwards.
- **Change the password:** run **Vanu Electric > Set up sheets and password** again. Everyone is signed out.
- **Lost phone or shared computer:** in the Google Sheet, choose **Vanu Electric > Sign out all devices**.
- **Wrong passwords:** after 10 in a row, nobody can sign in for 15 minutes. Devices already signed in keep working.
  Setting the password again ends the pause.
- **Activity Log** is a tab in the sheet with every sign-in and every deleted record. The website does not show it.
- **Money back:** net invested is the investment minus what was returned and the cashback. In the **Investments** tab, the **Type** column says
  Invested, Returned or Cashback, and the amounts are all positive. Look at the type before adding up the column.
- **Banks:** the list is in `assets/js/banks.js`. A bank that is not listed can be typed under **Other bank**.
- **If `Code.gs` changes later:** paste the new code over the old code and save, then **Deploy > Manage deployments > Edit > Version: New version > Deploy**.
  The link stays the same.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page and its top menu |
| `assets/js/config.js` | Your Google link and currency sign |
| `assets/js/store.js` | Loads and saves data, works out balances |
| `assets/js/app.js` | The screens |
| `assets/js/forms.js` | The entry forms |
| `assets/js/investment.js` | The Investment section |
| `assets/js/stock.js` | The Stock section |
| `assets/js/extra.js` | The Extra Payments section |
| `assets/js/party.js` | The Party Ledger section |
| `assets/js/cheques.js` | The Cheques section |
| `assets/js/saving.js` | The saving list in the corner |
| `assets/js/banks.js` | The list of banks |
| `assets/js/demo-data.js` | Sample data, used only until `API_URL` is filled in |
| `google-apps-script/Code.gs` | The backend you paste into Google Sheets |
