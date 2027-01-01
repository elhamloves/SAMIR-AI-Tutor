# Judge demo mode (competition judging only)

A self-contained demo of Samir for the competition judges. It exists for the judging period only and
is built to be switched off and deleted without touching the student app.

## What a judge gets

- **Telegram:** https://t.me/Samir_Tutor_AIbot?start=judge_demo → their own demo session, a sample
  book, sample study results, a study plan, book questions with page citations, a demo report, a demo
  reminder, and a button that opens the same session on the site.
- **Site:** https://samir-tutor-sigma.vercel.app/?demo=1 (also the small "عرض تجريبي" chip in the
  site header). Same sample book, same sample results, same session id.

Nothing in the demo reads a student row, signs anyone in, calls an AI model or touches a daily limit:
every answer comes from `seed.js` through `engine.js`, on the device or in the function. The only
stored thing is the judge's own session (token, language, the questions they asked) in
`judge_demo_sessions`.

## The switch

Two constants, one per runtime, both at the top of their file:

| Runtime | File | Constant |
| --- | --- | --- |
| Site (Vercel) | `src/judgeDemo/index.jsx` | `JUDGE_DEMO_ENABLED` |
| Bot (Supabase function `telegram-report`) | `supabase/functions/telegram-report/judge-demo/demo.ts` | `JUDGE_DEMO_ENABLED` |

Set both to `false` and redeploy both. Then:

- the site ignores `?demo=…` and opens the normal student app,
- the header chip disappears,
- the demo page is never downloaded (it is a separate lazy chunk),
- `/start judge_demo` falls through to the ordinary bot path, exactly as before this existed.

No other file needs a change, and nothing is left in the student's way.

## Removing it for good

1. Set both switches to `false` and redeploy (so nothing references the module while you delete it).
2. Delete the folder `src/judgeDemo/` and the folder
   `supabase/functions/telegram-report/judge-demo/`.
3. In `src/app.jsx`, delete the import line marked "Judge demo mode" and the one line in
   `AppWithErrorBoundary` plus the one line in the header that renders `<JudgeDemoEntryLink />`.
4. In `supabase/functions/telegram-report/index.ts`, delete the import marked "Judge demo mode" and
   the `if (JUDGE_DEMO_ENABLED) { … }` block.
5. Run the SQL in `supabase/migrations/20270101_judge_demo.sql`'s header: `drop table
   public.judge_demo_sessions; drop function public.judge_demo_public(text);`

## Files

| File | What it is |
| --- | --- |
| `seed.js` | The sample book (Arabic and English), sample study results, plan and reminder |
| `engine.js` | Question matching, page citations, plan/report/reminder text. No model, no network |
| `JudgeDemo.jsx` | The site page |
| `index.jsx` | The switch, the `?demo=` entry, the header chip |
| `judgeDemo.css` | The page's styles, all scoped under `.jd-root` |
| `sync-to-bot.sh` | Copies `seed.js` and `engine.js` into the bot's folder as `.ts` |

The bot runs the same `seed.js` and `engine.js`. Edit them here, then run
`sh src/judgeDemo/sync-to-bot.sh` and redeploy the function; never edit the copies.
