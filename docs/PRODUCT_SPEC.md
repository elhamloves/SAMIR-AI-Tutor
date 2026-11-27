# Samir AI Tutor: product spec (recorded, not built)

Status: RECORD ONLY. No billing, payment account or charging exists. Owner: Elham Abdelbary.

## Plans (USD only, Visa)
| Plan | Monthly | Annual (15% off 12 x monthly) | Includes |
| --- | --- | --- | --- |
| Free trial | $0 | n/a | One book, max 2 pages readable, 5 questions (working value, owner can change; server setting TRIAL_MAX_QUESTIONS, default 5). Requires confirmed email AND one verified phone number per account |
| Basic | $2 | $20.40 | Tutor, Study tools. No learning-difficulties (accessibility) track |
| Learning-difficulties | $5 | $51.00 | Basic plus the learning-difficulties option |
| Pro | $7 | $71.40 | Everything plus contests |

Annual check: 2 x 12 x 0.85 = 20.40; 5 x 12 x 0.85 = 51.00; 7 x 12 x 0.85 = 71.40.
Organizations and teachers: $1.5 per student seat per month, one combined charge (earlier spec).
Payment gateway candidate: Paddle (merchant of record). Vercel Pro is needed before charging (Hobby is non-commercial).

## Trial abuse limits (plan, see TRIAL_LIMITS below)
Goal: stop one person making endless trials, without blocking siblings, schools, tutoring centers or shared mobile data.
Layers, from friendly to strict: verified email, one trial per verified phone number, one trial per browser/device id, soft network caps that only trigger a check (never a hard block), server-side usage cap per trial.

## Later phases (record only)
Rewards for top scorers in monthly/term exams; ranking from real ministry exam results per country; tutoring centers; teachers platform (registration with profile, subject, level, contact; referral code per teacher; teacher verification); parent reports.
