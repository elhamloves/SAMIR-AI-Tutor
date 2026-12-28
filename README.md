# Samir AI Tutor

Study app: upload a PDF (scanned pages are read with OCR), chat with the book, detective mode, quizzes, progress tracker, schedule, groups, and Samir coins.

- Frontend: React + Vite (`npm run dev`, `npm run build`).
- Database and login: Supabase. Run `supabase/schema.sql` once in the SQL editor.
- AI: Supabase Edge Function `supabase/functions/ai-chat`. The provider keys live in the server secret `AI_PROVIDERS` and are never in the website code. The site only ever calls that function.
- Website env vars: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public keys only).
- Samir coins are stored in the database (`samir_profiles`) and can only change through the `add_samir_coins` function.
- Old design notes were moved to `docs/old-notes/`.
