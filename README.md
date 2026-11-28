# Search Radar

What people search for, pay for, complain about and ask about, in any field and any country.

- `index.html`, `app.js`, `style.css`, `countries.js`: the page (GitHub Pages).
- `backend/Code.gs`: Google Apps Script web app (Sheet "Search Radar Database" in Drive > My Business > Search Radar).
- `tools/fetch-trends.mjs` + `.github/workflows/trends.yml`: daily Google Trends "Trending now" for every country → `data/trends/`.

Sources: Google autocomplete, Google Trends, Freelancer.com, Mostaql, App Store reviews, Stack Exchange, Hacker News, Reddit (when reachable), YouTube comments, Bing keyword counts (optional key), searches with no result on filemanagertoolkit.com, posts pasted from groups.
