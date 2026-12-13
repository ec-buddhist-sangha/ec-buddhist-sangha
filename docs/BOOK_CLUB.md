# Book club

The homepage and [book club page](https://eauclairesangha.org/book-club/) invite anyone to join on Thursdays from 7 to 7:30 p.m. Central. Calendar Admin owns the recurring Book club meeting and Zoom settings. Keep its title generic and link the description to the book club page.

## Adding a book

Add an entry to `books` in `site/data/book_club.json` with the title, authors, publisher URL, cover path relative to `site/static/`, and meeting dates in YYYY-MM-DD format. Match the local dates displayed on the calendar, including any rescheduled weeks. Use each date once. No individual event edits are needed.

The homepage and club page hide each date at 7:30 p.m. Chicago time and hide the book after its last meeting. Dates without a selection show the standing invitation. Keep old entries so past calendar items retain their readings.

The calendar matches the recurring series by `calendar_recurrence_id` and date. A selection appears on the calendar, item detail, calendar download, and Calendar Admin email preview. The email links to the book club page, Zoom and the selection. The `history` field preserves links to the first five Mission Majjhima readings. The original plan is archived in `docs/mission_majjhima.json`.

The cover for [Born to Flourish](https://www.simonandschuster.com/books/Born-to-Flourish/Richard-J-Davidson/9781668066232) comes from [Simon & Schuster](https://d28hgpri8am2if.cloudfront.net/book_images/onix/cvr9781668066232/born-to-flourish-9781668066232_lg.jpg).

Run `npm test` and `hugo --minify --gc` in `site/`, then check both pages and the calendar before publishing.
