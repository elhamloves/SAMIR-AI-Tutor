# Samir AI Tutor: product spec (recorded, not built)

Status: RECORD ONLY. No billing, payment account or charging exists. Owner: Elham Abdelbary.

## Plans (USD only, Visa)
Updated by owner decision 2026-11-27 (WhatsApp 11:27 to 11:33pm, relayed by main): every monthly price rose by $0.99.
Billing periods (owner decision 2026-11-27 11:43pm, relayed by main): NO monthly billing. Only 3 months (5% off), 6 months (10% off) and yearly (15% off individual plans and the add-on; 10% off Teacher and Center). The monthly price is only the base used to compute the discounts; it cannot be bought. Default view on the pricing page is Yearly. Totals are the monthly price x months x (1 - discount), rounded to cents.
| Plan | Base monthly (not sold) | 3 months (5% off) | 6 months (10% off) | Annual (15% off) | Includes |
| --- | --- | --- | --- | --- | --- |
| Free trial | $0 | n/a | n/a | n/a | One book, max 2 pages readable, 5 questions (working value; server setting TRIAL_MAX_QUESTIONS, default 5). Requires confirmed email AND one verified phone number per account |
| Basic | $2.99 | $8.52 | $16.15 | $30.50 | Tutor, Study tools. No learning-difficulties track |
| Learning-difficulties | $5.99 | $17.07 | $32.35 | $61.10 | Basic plus the learning-difficulties option |
| Pro | $7.99 | $22.77 | $43.15 | $81.50 | Everything plus contests |
| Exam-Marking Assistant (add-on) | $10.99 | $31.32 | $59.35 | $112.10 | Teacher tool: AI suggests marks for students' exam sheets; teacher must review and finalize. Listed as a service; billing not opened; pipeline not built |

Teacher and Center plans (per student; yearly only until the 3-month and 6-month discounts are decided; the monthly figures are the base for the discount only):
| Plan | Base monthly per student | Minimum | Minimum total per month (base only) | Annual per student (10% off) | Minimum total per year |
| --- | --- | --- | --- | --- | --- |
| Teacher | $6.49 | 10 students | $64.90 | $70.09 | $700.92 |
| Center / School (one combined charge) | $5.99 | 50 students | $299.50 | $64.69 | $3,234.60 |
Rules for extra students are not decided. Yearly minimum totals are derived arithmetic (monthly x 12 x 0.9 x minimum), not stated by the owner.
Payment gateway candidate: Paddle (merchant of record). Vercel Pro is needed before charging (Hobby is non-commercial).

## Trial abuse limits (plan, see TRIAL_LIMITS below)
Goal: stop one person making endless trials, without blocking siblings, schools, tutoring centers or shared mobile data.
Layers, from friendly to strict: verified email, one trial per verified phone number, one trial per browser/device id, soft network caps that only trigger a check (never a hard block), server-side usage cap per trial.

## Later phases (record only)
Rewards for top scorers in monthly/term exams; ranking from real ministry exam results per country; tutoring centers; teachers platform (registration with profile, subject, level, contact; referral code per teacher; teacher verification); parent reports.

## Exam-Marking Assistant (add-on, decided by owner 2026-11-27)
Separate subscription: $112.10 per year, $59.35 per 6 months, $31.32 per 3 months (no monthly billing; $10.99 is only the base price). Not part of Basic, Learning-difficulties or Pro. Not in the trial.
Rules: the AI only suggests marks; the teacher reviews and finalizes; nothing reaches students or parents before the teacher presses Finalize. Must show the privacy statement and the error notice (docs/EXAM_MARKING_NOTICES.md) before first use and on the review screen.
Planned flow (not built): exam + key/rubric upload, sheets by photo/scan, handwriting reading with confidence, marking suggestions, review screen with image next to reading, report. Prototype test on 20 to 30 anonymized real sheets first. Data: images deleted after 3 days; no-training provider only.
Language rule (owner, 2026-11-27): privacy statements are English only (in-app privacy page and docs). The exam-marking error notice is shown in English and Arabic. Exam sheet image retention: 3 days (final, owner decision 2026-11-27).

Earlier Teacher/Center prices ($5.50 and $5 per student, then $1.50) are superseded by the table above.

## Terms of Service (owner request 2026-11-27 11:47pm, relayed by main)
English only. Subscription terms: non-refundable except where required by law or by the payment provider's policy; auto-renewal can be turned off at any time and the subscription then ends at the end of the paid period; the plan can be changed, applying from the next billing period (timing is a draft default chosen by the assistant, to be confirmed). Page is src/Terms.jsx, linked from the footer, the Privacy page and the Pricing page. Before charging, a full terms and refund text should be reviewed by the owner (and ideally a lawyer); Paddle's merchant-of-record terms also apply.
Refund Policy page (src/Refund.jsx, footer link): same content as the Terms billing section. The payment provider is NOT chosen yet, so pages say 'our online reseller and Merchant of Record' without a name; insert the provider name (Paddle is the candidate) only after she opens an account. Paddle's refund policy: https://www.paddle.com/legal/refund-policy , buyer terms: https://www.paddle.com/legal/buyer-terms .
