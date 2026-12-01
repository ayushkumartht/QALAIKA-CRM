# 8. Troubleshooting and FAQ

## Signing in

**"Wrong email or password"**
Check the email. Passwords are case sensitive. After 5 wrong tries the login is locked for **15 minutes**.

**"Too many wrong attempts"**
Wait 15 minutes, or ask the admin to reset your password (Settings → Reset password).

**The "Set your own password" screen will not let me save**
The button turns on only when every line has a green tick. The first box must hold the **temporary password you just signed in with**. Browsers sometimes fill the boxes with an old saved password. Clear the first box and type the temporary one again.

**I forgot my password**
Ask the admin to reset it. A new one-time password is shown to them once.

**I changed my password and got signed out on my other phone**
That is on purpose. A password change signs out every other device.

**The admin forgot their own password**
Another admin can reset it. If there is no other admin, a developer must create a new admin directly in the database.

## Using the CRM

**A new order does not show in revenue**
Only Confirmed, In production, Shipped and Delivered count. A *Pending* order is not a sale yet.

**Affiliate shows ₹0 earned**
Commission is earned when an order is **Delivered**. Change the order status first.

**I cannot delete a design / an affiliate**
It has orders. Set the design to *Archived* or the affiliate to *Inactive*.

**A photo will not upload**
It must be a real JPG, PNG, WEBP, GIF or AVIF image. Photos are limited to 6 MB each (the browser shrinks big ones automatically).

**The page looks old after an update**
The app caches its shell so it opens fast. Reload once (Ctrl+F5, or close and reopen the installed app).

**A graph says "No data yet"**
There is nothing to show for that period or filter yet.

## Instagram Studio

**"Instagram is not connected yet"**
Open Instagram Studio → Setup and finish the steps.

**The Connect button is greyed out**
One of `IG_APP_ID`, `IG_APP_SECRET`, `IG_VERIFY_TOKEN` is missing in Vercel. The Setup page lists which one. Redeploy after adding.

**Meta says "Callback URL or verify token could not be validated"**
Check that `IG_VERIFY_TOKEN` in Vercel is exactly the text you typed in Meta, that you redeployed, and that the callback URL is the one shown in the Setup tab.

**DMs do not appear in the Inbox**
Only messages received after connecting appear. Check the Setup tab shows *DM/comment notifications: on* (use "Turn on DM notifications again"), and that you subscribed to **messages** and **comments** in the Meta app.

**Auto replies work for me but not for customers**
The Meta app is in Development mode. Only testers get replies. Make the app **Live** and get **Advanced Access** (Meta App Review). See [Instagram Studio](03-instagram-studio.md#limits-you-cannot-change-instagrams-rules).

**"Instagram only allows replies within 24 hours"**
That is Instagram's rule. Reply from the Instagram app.

**Follower or unfollow numbers are missing**
They need 100+ followers. Other numbers can be up to 48 hours late.

**"Saved Instagram login cannot be read"**
`IG_APP_SECRET` was changed. Press Disconnect, then Connect again.

**Everything stopped replying**
Check *Automations → Auto replies are ON*. Check that the Instagram login has not expired (Setup tab shows the date). If you were away for 60+ days, connect again.

## Deploy

**The site shows "Database not available"**
Reload after a moment. If it keeps happening, check the Vercel function log (Project > Logs). Make sure the Upstash Redis and Blob stores are connected to the project and you redeployed after connecting.

**Photos disappeared after I ran it locally**
Local `uploads/` and the online photo store are separate places. Upload photos on the live site for the live site.

**I see the old data after deploying**
A deploy never changes your live data. The starter data is used only the very first time.

## Known limits

- **No UI to edit a customer's name or phone.** Customers are created from orders. To fix a wrong name, a developer must change it in the database, or create the order again with the right phone. (The old Customers page was removed from the menu.)
- **No 2FA** yet.
- **Last write wins** when two people save at the same moment.
- The Instagram flow has been tested against a **simulated** Meta API only, not yet against a real Meta app.
- The live Vercel deployment has not yet been tested end to end by the developer (it was tested with simulated Upstash and Blob). Run through the sign-in, order, photo upload and task flow once after the first deploy.
- Inbox and insights only start from the day Instagram is connected.

## Still stuck?

Note what you clicked, what you expected and what you saw (a screenshot helps), and send it to the developer.
