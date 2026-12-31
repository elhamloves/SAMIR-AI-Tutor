import React from 'react';

// Terms of Service (English only). DRAFT: structure modelled on well-known education and subscription services
// (Duolingo, Coursera, Khan Academy, Quizlet) and written in plain words. Needs review by a lawyer before charging.
const SECTIONS = [
  ['1. About Samir and these Terms', [
    'Samir AI Tutor ("Samir", "we", "us") is an AI study helper operated by Elham Abdelbary, Egypt. By creating an account or using Samir you agree to these Terms, the Privacy page and the Refund Policy.',
    'If you do not agree, please do not use Samir. If you use Samir for a school, a center or a class, you confirm you are allowed to accept these Terms for it.',
  ]],
  ['2. Who can use Samir', [
    'Samir is made for students, teachers and learning centers. If you are under 18, a parent, guardian or teacher must agree to these Terms for you and should supervise how you use Samir.',
    'Account types are Student, Student with learning difficulties, Teacher and Center / School. Choose the one that matches you. Teacher and Center plans are for teaching use; student plans are for personal study.',
    'Give accurate details, keep your password private, and use one account per person. You are responsible for what happens under your account. Tell us quickly if you think someone else has used it.',
  ]],
  ['3. What Samir is, and what it is not', [
    'Samir answers questions and builds study tools (summaries, flashcards, quizzes) from the files you upload and from general knowledge, using artificial intelligence.',
    'AI can be wrong. Answers, summaries, quiz questions and marks may contain mistakes or miss details. Check important facts with your textbook or teacher. Samir does not replace a teacher, and we do not promise any grade, exam result or learning outcome.',
    'The learning-difficulties option is a study support. It is not medical advice, a diagnosis or therapy.',
  ]],
  ['4. Your files and content', [
    'You keep ownership of the files, text and questions you give to Samir ("your content"). We do not claim ownership of it.',
    'You give us permission to process your content only to run Samir for you: to read it, answer your questions, create study tools and, for the exam-marking assistant, suggest marks. We do not use your content to advertise to you or sell it.',
    'Only upload content you have the right to use. Do not upload other people\'s private information, or material that breaks copyright or the law. You are responsible for your content.',
    'For privacy details, including how long data is kept and how to delete it, see the Privacy page.',
  ]],
  ['5. Samir\'s content and ownership', [
    'The Samir app, its name, design, character, text and software belong to us or our licensors. You may use them only as these Terms allow.',
    'You may not copy, sell, scrape or build a competing service from Samir, or reverse engineer it, except where the law allows.',
    'Answers that Samir creates for you can be used for your own study and teaching. Because AI can produce similar answers for different people, we cannot promise they are unique.',
  ]],
  ['6. Acceptable use', [
    'Do not use Samir to break the law, harass or harm anyone, share hateful, violent or sexual content, or put personal data of others in chats.',
    'Do not try to hack, overload or bypass limits of Samir, including by making many free trials, sharing one account between several people, or automated use.',
    'Use Samir honestly. Do not use it to cheat in exams or to hand in AI work as your own where your school does not allow it.',
    'Do not use a student plan for commercial teaching or for a group. Teachers and centers must use the Teacher or Center plan.',
    'We may remove content or suspend an account that breaks these rules.',
  ]],
  ['7. Plans, payment and renewal', [
    'Prices are in US dollars. Plans are billed every 3 months, every 6 months or every year, as shown on the pricing page. Taxes may be added where the law requires. Payments are not open yet.',
    'The free trial has limits (one book, a small number of readable pages and questions). Trials are for one person; we may block repeated trials.',
    'Subscriptions renew automatically for the same period until you turn auto-renewal off. You can turn it off at any time; the subscription then ends at the end of the period you already paid for.',
    'You can change your plan type when your needs change. The change applies from the next billing period.',
    'If we change a price, we will tell you before your next renewal, and the new price applies from that renewal.',
    'Orders are handled by our online reseller and Merchant of Record, who takes your payment. It will be named here when payments open. Its terms and refund policy also apply to your order.',
    'Subscriptions are non-refundable, except where required by law or by the payment provider\'s policy. See the Refund Policy.',
  ]],
  ['8. Exam-marking assistant (add-on for teachers and centers)', [
    'The exam-marking assistant uses AI to read students\' answer sheets and suggest marks. It can make mistakes. It may misread handwriting, especially unclear Arabic handwriting, and it may give a mark that is too high or too low.',
    'Suggested marks are not final. The teacher must check every answer, correct any error and approve the marks before they are final. Samir never sends marks to students or parents until the teacher presses "Finalize". The teacher or center is responsible for the final marks.',
    'Answer sheets can contain children\'s names and handwriting. Upload only sheets you are allowed to share, and get consent from the school or parents where it is required. Sheet images are deleted automatically 3 days after upload.',
  ]],
  ['9. Third-party services', [
    'Samir uses third-party services, such as AI providers, hosting and a payment provider. They have their own terms and privacy rules. We are not responsible for services we do not control.',
  ]],
  ['10. Availability and changes to Samir', [
    'We try to keep Samir available but cannot promise it will always work without interruption, or that every feature will stay the same. We may change, pause or remove features, and AI providers or limits may change.',
  ]],
  ['11. Ending your account', [
    'You can stop using Samir at any time. To delete your account and data, contact us from the About page at samir-tutor-sigma.vercel.app/about.html. You can also delete your chat history from the Privacy page.',
    'We may suspend or close an account that breaks these Terms or puts others at risk. Where we close a paid account without a reason connected to your conduct, we will treat the unused paid period fairly, as the law requires.',
  ]],
  ['12. Disclaimer', [
    'Samir is provided "as is" and "as available". To the extent the law allows, we give no promise that it is accurate, complete, error-free or fit for a particular purpose.',
  ]],
  ['13. Limit of our responsibility', [
    'To the extent the law allows, we are not responsible for indirect or consequential loss (for example lost marks, lost opportunities or lost data) arising from using Samir.',
    'To the extent the law allows, our total responsibility to you is limited to the amount you paid us in the 12 months before the problem happened.',
    'Nothing in these Terms limits rights you have under consumer protection laws that cannot be waived, or responsibility that cannot be limited by law.',
  ]],
  ['14. Governing law', [
    'These Terms are governed by the laws of the Arab Republic of Egypt, and disputes go to the competent courts in Cairo, without removing any mandatory consumer rights you have in the country where you live.',
  ]],
  ['15. Changes to these Terms', [
    'We may update these Terms. We will change the "last updated" date, and for important changes we will tell you in the app or by email. Using Samir after a change means you accept it.',
  ]],
  ['16. Contact', [
    'Questions, complaints or copyright concerns: samir-tutor-sigma.vercel.app/about.html.',
  ]],
];

export default function Terms({ setMode }) {
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir="ltr">
      <h1 className="text-2xl font-extrabold text-white mb-1">Terms of Service</h1>
      <p className="text-xs text-white/50 mb-5">Last updated: November 2026</p>
      {SECTIONS.map(([h, items], idx) => (
        <details key={h} open={idx === 0} className="samir-card rounded-2xl mb-2 group">
          <summary className="cursor-pointer select-none list-none flex items-center justify-between px-4 py-3 text-amber-300 font-bold text-base">
            <span>{h}</span><span className="text-white/50 group-open:rotate-180 transition-transform">&#9662;</span>
          </summary>
          <ul className="space-y-2 text-base text-white/90 leading-relaxed list-disc ps-9 pe-4 pb-4">
            {items.map((t, i) => <li key={i}>{t}</li>)}
          </ul>
        </details>
      ))}
      <p className="text-xs text-white/60">See also our <button type="button" onClick={() => { setMode('privacy'); window.scrollTo(0, 0); }} className="text-amber-300 underline">privacy page</button>, the <button type="button" onClick={() => { setMode('refund'); window.scrollTo(0, 0); }} className="text-amber-300 underline">refund policy</button> and the <button type="button" onClick={() => { setMode('pricing'); window.scrollTo(0, 0); }} className="text-amber-300 underline">plans and pricing</button>.</p>
    </div>
  );
}
