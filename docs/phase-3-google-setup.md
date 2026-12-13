# Connect BrandPilot to Google (Phases 3 and 4)

This takes about 20 to 30 minutes on a PC, once. It costs nothing and needs no credit card.
Google sometimes renames buttons, so match the meaning if a label differs slightly.

## What you are building

- A Google Sheet that stores your brands.
- A Google Drive folder called BrandPilot, with one folder per brand.
- A small program (Apps Script) that runs in your Google account. It checks that every request comes from you.

## Part A: choose the Google account

Use one Google account for all of Part B to D. A separate account just for BrandPilot is cleaner, because the program gets access to that account's Drive. Your main account also works. Stay signed in to the same account the whole time.

## Part B: the Sheet and the program

1. Open https://sheets.google.com and click **Blank spreadsheet**.
2. Rename it **BrandPilot Database** (click the title at the top left).
3. Click **Extensions**, then **Apps Script**. A code editor opens in a new tab.
4. Delete everything in the editor.
5. In another tab, open https://github.com/Alfa-Web-Dev/Automation/blob/main/backend/Code.gs and click the **Copy raw file** button.
6. Paste into the Apps Script editor, and click the save icon (or press Ctrl+S).

## Part C: the Google sign-in ID

1. Open https://console.cloud.google.com and sign in with the same account.
2. At the top, click the project picker, then **New project**. Name it **BrandPilot** and click **Create**. Do not turn on billing.
3. In the menu choose **APIs & Services**, then **OAuth consent screen** (it may be called **Google Auth Platform**).
4. If asked to get started: App name **BrandPilot**, your email as support email, Audience **External**, your email as contact. Agree and create.
5. Open **Audience** and, under **Test users**, click **Add users** and add your own email. Leave the app in **Testing**. That is correct for personal use.
6. Open **Clients** (or **Credentials**), click **Create client** (or **Create credentials, OAuth client ID**).
7. Application type: **Web application**. Name: **BrandPilot web**.
8. Under **Authorized JavaScript origins** click **Add URI** and enter exactly: `https://alfa-web-dev.github.io`
   (no slash at the end and no path).
9. Click **Create**. Copy the **Client ID**. It ends with `.apps.googleusercontent.com`. This is not a secret.

## Part D: turn the program on

1. Go back to the Apps Script tab. At the top of the code, replace `PASTE_YOUR_CLIENT_ID_HERE` with your Client ID and `PASTE_YOUR_EMAIL_HERE` with your Google email. Keep the quote marks. Save.
2. In the toolbar, pick the function **setup** in the dropdown and click **Run**.
3. Google asks for permission. Click **Review permissions**, choose your account. If you see "Google hasn't verified this app", click **Advanced**, then **Go to (project name) (unsafe)**, then **Allow**. This is your own program, so it is safe.
4. When it finishes, check: your Sheet now has tabs named `brands` and `content_items`, and Google Drive has a folder called **BrandPilot**.
5. Click **Deploy**, then **New deployment**. Click the gear icon and choose **Web app**.
6. Set **Execute as** to **Me** and **Who has access** to **Anyone**. Click **Deploy**.
   "Anyone" is safe here: every request must carry a Google sign-in for your email, and the program rejects everything else.
7. Copy the **Web app URL**. It ends with `/exec`.

## Part E: the free AI key (for the AI Content Studio)

You can do this now or later. Until it is done, the Studio makes simple template drafts without AI.

1. Open https://aistudio.google.com and sign in. Click **Get API key**, then **Create API key**.
2. Important: create it in a project **without billing**, and never turn billing on for it. The free tier has limits, and BrandPilot stops when they are reached. It never moves to a paid service by itself, but a project with billing could.
3. Copy the key. This one IS a secret. Never paste it into the chat, the app or GitHub.
4. In the Apps Script tab, click the gear icon (**Project Settings**). Under **Script properties** click **Add script property**. Name: `GEMINI_API_KEY`. Value: your key. Click **Save script properties**.
5. At the top of the code, look at `AI_MODEL` and `AI_DAILY_LIMIT`:
   - In AI Studio, check which model shows a free tier and what its daily request limit is. Keep `AI_MODEL` on a free model.
   - Set `AI_DAILY_LIMIT` lower than the daily limit AI Studio shows for that model. Free limits change, so check now and then.
6. Save the code, then redeploy: **Deploy**, **Manage deployments**, the pencil icon, **Version: New version**, **Deploy**.
7. Privacy: on the free tier, Google may use the text you send to improve its products. Do not put private information in a brand description or a post idea.

## Part F: finish

Send these two values to Claude in the chat. Neither is secret:

1. The Client ID.
2. The Web app URL.

Claude puts them into the app, publishes it, and you open the app and tap **Sign in with Google**. Never send the Gemini key.

## Changing the program later

If Claude updates `backend/Code.gs`: paste the new code, keep your two values, click **Deploy**, **Manage deployments**, the pencil icon, set **Version** to **New version**, and **Deploy**. The URL stays the same.

## If something goes wrong

- **No Google button on the sign-in screen:** the authorized origin in Part C step 8 does not match exactly, or you are offline.
- **"This Google account is not allowed":** you signed in with a different account than the email you put in the code.
- **"The backend is not configured yet":** the two values at the top of the code are still the placeholders, or you did not save and redeploy after changing them.
- **"Run the setup function once":** Part D step 2 was skipped.
- **"Add your free Gemini key":** Part E step 4 is missing, or the property name is not exactly `GEMINI_API_KEY`.
- **"The AI service refused the request":** the key is wrong, or `AI_MODEL` is not available on your free tier.
- **Drafts say "Waiting for free quota":** the daily limit was reached. They finish by themselves after the reset (midnight Pacific time).
- **Files not found in the library:** new files are checked every 10 minutes. Tap **Scan now** to check immediately.
