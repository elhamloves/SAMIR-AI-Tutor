import React from 'react';

// Refund and Cancellation Policy (English only). DRAFT. The payment provider is not chosen yet, so it is described without a name.
const SECTIONS = [
  ['Subscriptions and refunds', [
    'Subscriptions are non-refundable, except where required by law or by the payment provider\'s policy.',
    'Where the law gives you a right to withdraw or to a refund (for example for consumers in the EU, EEA and UK), that right is not affected.',
    'Orders are handled by our online reseller and Merchant of Record. Its refund policy applies to your order, and requests that it handles are decided under that policy. It will be named here when payments open.',
    'We do not give refunds or credits for a period that is partly used, or for a free trial, unless the law or the payment provider\'s policy requires it.',
    'Refunds are not given where there is evidence of fraud or abuse.',
    'If a refund is given, access to the paid plan ends.',
  ]],
  ['Cancelling and renewal', [
    'Subscriptions are billed every 3 months, every 6 months or every year and renew automatically for the same period.',
    'You can turn off auto-renewal at any time. The subscription then ends at the end of the period you already paid for, and you keep access until then.',
    'We will tell you before your renewal if the price changes.',
  ]],
  ['Changing your plan', [
    'You can change your plan type when your needs change. The change applies from the next billing period.',
  ]],
  ['Problems with a payment', [
    'If you were charged by mistake or twice, contact us from the About page at samir-tutor-sigma.vercel.app/about.html with the date and the email on your account, and we will help you with the payment provider.',
  ]],
];

export default function Refund({ setMode }) {
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir="ltr">
      <h1 className="text-2xl font-extrabold text-white mb-1">Refund Policy</h1>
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
      <p className="text-xs text-white/60">See also the <button type="button" onClick={() => { setMode('terms'); window.scrollTo(0, 0); }} className="text-amber-300 underline">Terms of Service</button> and our <button type="button" onClick={() => { setMode('privacy'); window.scrollTo(0, 0); }} className="text-amber-300 underline">privacy page</button>.</p>
    </div>
  );
}
