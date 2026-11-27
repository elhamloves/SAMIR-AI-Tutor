# Samir AI Tutor: product spec (recorded, not built)

Status: RECORD ONLY. No billing, payment account or charging exists. Owner: Elham Abdelbary.

## Plans (USD only, Visa)
| Plan | Monthly | Annual (15% off 12 x monthly) | Includes |
| --- | --- | --- | --- |
| Free trial | $0 | n/a | One book, max 2 pages readable, 5 questions (working value, owner can change; server setting TRIAL_MAX_QUESTIONS, default 5). Requires confirmed email AND one verified phone number per account |
| Basic | $2 | $20.40 | Tutor, Study tools. No learning-difficulties (accessibility) track |
| Learning-difficulties | $5 | $51.00 | Basic plus the learning-difficulties option |
| Pro | $7 | $71.40 | Everything plus contests |
| Exam-Marking Assistant (add-on, separate subscription) | $10 | $102.00 | Teacher tool: marks students' exam sheets with AI suggestions; teacher must review and finalize. Listed as a service in the product; billing not opened; pipeline not built |

Annual check: 10 x 12 x 0.85 = 102.00; 2 x 12 x 0.85 = 20.40; 5 x 12 x 0.85 = 51.00; 7 x 12 x 0.85 = 71.40.
Organizations and teachers: see the Teacher and Center prices below (owner decision 2026-11-27 11:03pm).
Payment gateway candidate: Paddle (merchant of record). Vercel Pro is needed before charging (Hobby is non-commercial).

## Trial abuse limits (plan, see TRIAL_LIMITS below)
Goal: stop one person making endless trials, without blocking siblings, schools, tutoring centers or shared mobile data.
Layers, from friendly to strict: verified email, one trial per verified phone number, one trial per browser/device id, soft network caps that only trigger a check (never a hard block), server-side usage cap per trial.

## Later phases (record only)
Rewards for top scorers in monthly/term exams; ranking from real ministry exam results per country; tutoring centers; teachers platform (registration with profile, subject, level, contact; referral code per teacher; teacher verification); parent reports.

## Exam-Marking Assistant (add-on, decided by owner 2026-11-27)
Separate $10/month subscription ($102/year). Not part of Basic, Learning-difficulties or Pro. Not in the trial.
Rules: the AI only suggests marks; the teacher reviews and finalizes; nothing reaches students or parents before the teacher presses Finalize. Must show the privacy statement and the error notice (docs/EXAM_MARKING_NOTICES.md) before first use and on the review screen.
Planned flow (not built): exam + key/rubric upload, sheets by photo/scan, handwriting reading with confidence, marking suggestions, review screen with image next to reading, report. Prototype test on 20 to 30 anonymized real sheets first. Data: images deleted after 3 days; no-training provider only.
Language rule (owner, 2026-11-27): privacy statements are English only (in-app privacy page and docs). The exam-marking error notice is shown in English and Arabic. Exam sheet image retention: 3 days (final, owner decision 2026-11-27).

Teacher and Center prices (owner decision, WhatsApp 11:03pm on 2026-11-27, relayed by main; replaces the earlier $1.50 per student and 10-for-$15 prices): Teacher $5.50 per student per month, minimum 10 students ($55 per month minimum). Center / School $5 per student per month, minimum 50 students ($250 per month minimum), one combined charge to the center. Yearly (owner decision, relayed by main 11:04pm): 10% off for Teacher and Center plans (not 15%): Teacher $59.40 per student per year (minimum 10 students), Center $54 per student per year (minimum 50). Yearly minimums derived: $594 and $2,700. Rules for extra students are not decided. Shown on the pricing page.
