# RunRecap

A "year in running" recap made from your Strava export. Free, private, no sign-up.

- No Strava API and no subscription needed. People upload the export file Strava gives every user.
- Everything runs in the visitor's browser. No server, no database, nothing uploaded.
- Plain HTML, CSS and JavaScript. No build step.

## Files

| File | What it does |
|---|---|
| `index.html` | The page: landing, pick year/sport, and the story slides |
| `style.css` | All the styling |
| `app.js` | Reads the zip, works out the stats, builds the slides and the share image |
| `vendor/zip.min.js` | zip.js (BSD-3 licence), reads the export zip without unzipping it all |
| `vercel.json` | Small security headers for Vercel |

## Run it on your computer

Any static server works, for example:

```bash
npx serve .
```

Then open the link it prints. (Opening `index.html` by double-clicking also works.)

## Put it on Vercel

**Option A: GitHub (best, updates on every push)**
1. Make a new GitHub repo and upload these files.
2. Go to vercel.com → Add New → Project → pick the repo.
3. Framework preset: **Other**. Leave build command and output folder empty. Click Deploy.

**Option B: from your terminal**
```bash
npm i -g vercel
vercel          # first time: log in and answer the questions (defaults are fine)
vercel --prod   # publish to your live URL
```

## Notes

- Strava's export stores start times in UTC. The app shows them in the visitor's own time zone, which is right for most people.
- Don't use "Strava" in your app's name or logo. Keep the "Not affiliated with Strava" line in the footer.
