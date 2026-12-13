# Phase 6: connect a Facebook Page (so posts go out by themselves)

Do this AFTER the Google backend from `phase-3-google-setup.md` works. You repeat Part B for every brand
(each brand has its own Facebook Page). Meta changes its screens often. If a screen looks different, send
Claude a screenshot.

**Safety first:** an access token is a password for your Page. Never put it in the app, in GitHub or in a chat.
It goes only into Apps Script "Script properties".

## Part A. Update the backend (once)

1. Open your BrandPilot Google Sheet > Extensions > Apps Script.
2. Replace the whole code with the new `backend/Code.gs` from GitHub. Keep your two values at the top
   (`GOOGLE_CLIENT_ID`, `ALLOWED_EMAIL`).
3. Choose the function `setup` and press Run. It adds the new tabs (accounts, publish_log, notifications)
   and a 5-minute publisher. The publisher stays OFF until you switch it on in the app.
4. Deploy > Manage deployments > pencil icon > Version: New version > Deploy. The web app URL stays the same.
5. The first run asks for one more permission (sending email to yourself). Allow it.

## Part B. Create the token for one Page

1. Go to developers.facebook.com, log in with the Facebook account that is an admin of the Page, and
   create an app (type "Business" or "Other"). Keep the app in **Development mode**. In development mode you
   can post to your own Pages without any Meta app review.
2. Open Tools > **Graph API Explorer**. Choose your app. Under Permissions add:
   `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`. Press **Generate Access Token** and
   allow it for your Page.
3. Make the token long-lived: Tools > **Access Token Debugger**, paste the token, press Debug, then
   **Extend Access Token**. Copy the new long-lived token.
4. Back in Graph API Explorer paste that long-lived token as the Access Token and run `GET me/accounts`.
   For each Page you get its `id` (the Page ID) and its own `access_token`. A Page token created from a
   long-lived user token normally does not expire (Meta's current docs describe this; the app's
   "Check connection" tells you if it ever stops working).
5. Copy the Page's `id` and its `access_token` somewhere private for the next steps.

## Part C. Connect it in BrandPilot

1. App > More > **Social Accounts** > find your brand > paste the Page ID > **Add Page**.
2. The app now shows a name like `TOKEN_ACCT_AB12CD34EF`. Copy it.
3. Apps Script > Project Settings (gear) > Script properties > Add script property:
   - Property: the exact `TOKEN_ACCT_...` name
   - Value: the Page `access_token`
   Save.
4. Back in the app press **Check connection**. You should see the Page name and "Connected".
5. More > Social Accounts > **Automatic publishing > Turn on**.

## What happens next

- Approve a Facebook draft in Approvals. With no time chosen it goes out within about 5 minutes. With a time,
  it goes out at that time. Your phone can be off.
- Every result is recorded: Published (with a link), Failed (with the reason) or "Check needed".
  You also get an email and a Notifications entry.
- If a network problem makes it unclear whether Facebook posted, BrandPilot never guesses and never
  posts twice. You look at the Page and tell it what happened.
- A post more than a day late is marked Missed instead of going out unexpectedly. Use "Try again now".
- **Emergency stop:** Social Accounts > Turn off.

## Limits to know

- Facebook Pages only so far. Instagram and YouTube posts need an image or video, which is the next step.
- Meta may rate-limit; BrandPilot waits and retries up to 3 times.
- Facebook API version is `v25.0` (set `META_API_VERSION` in Script properties to change it later).
