# Phase 7: the full automatic chain

After the Google backend and at least one connected account (Facebook or YouTube) are set up:

1. You drop a video, image or text file into a BRAND's folder in Google Drive (BrandPilot > brand folder).
2. Within 10 minutes the cloud notices it (content scan).
3. If More > Social accounts > **Auto-prepare drafts** is ON, the cloud asks the free AI for drafts, one per
   connected account of that brand (YouTube only for video files). The video is already attached to the YouTube draft.
4. You get a notification and an email: "New drafts to approve".
5. You open Approvals, read, edit if you like, and approve (optionally with a time).
6. If **Automatic publishing** is ON, the cloud publishes at the chosen time. You get a notification with the link.

You are needed for steps 1 and 5 only. Nothing is approved or published without step 5.

## Safety and limits

- Files in the Inbox folder are never processed (BrandPilot never guesses a brand).
- Paused brands are skipped. A brand with no connected account is skipped, so no free AI quota is wasted.
- At most 2 files are prepared every 10 minutes, and only while free AI quota is left.
- Each file is prepared once. If preparing fails, the file goes back to "New" and is tried again later.
- Both switches start OFF. Turning either off stops it within minutes.
- The Calendar tab shows approved posts by day with their status.
