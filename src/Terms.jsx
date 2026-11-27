import React from 'react';

// Terms of Service (English only). Only the subscription terms are written so far.
export default function Terms({ setMode }) {
  return (
    <div className="max-w-2xl mx-auto w-full pb-10" dir="ltr">
      <h1 className="text-2xl font-extrabold text-white mb-1">Terms of Service</h1>
      <p className="text-xs text-white/50 mb-5">Last updated: November 2026</p>
      <section className="samir-card rounded-2xl p-4 mb-3">
        <h2 className="text-amber-300 font-bold mb-2">Subscriptions and billing</h2>
        <ul className="space-y-2 text-sm text-white/85 leading-relaxed list-disc ps-5">
          <li>Subscriptions are non-refundable, except where required by law or by the payment provider&rsquo;s policy.</li>
          <li>Subscriptions renew automatically. You can turn off auto-renewal at any time. The subscription then ends at the end of the period you already paid for.</li>
          <li>You can change your plan type when your needs change. The change applies from the next billing period.</li>
          <li>Orders are handled by our online reseller and Merchant of Record, and its refund policy applies to your order. It will be named here when payments open. Where the law gives you a right to withdraw or to a refund, that right is not affected.</li>
        </ul>
      </section>
      <p className="text-xs text-white/60">See also our <button type="button" onClick={() => { setMode('privacy'); window.scrollTo(0, 0); }} className="text-amber-300 underline">privacy page</button>, the <button type="button" onClick={() => { setMode('refund'); window.scrollTo(0, 0); }} className="text-amber-300 underline">refund policy</button> and the <button type="button" onClick={() => { setMode('pricing'); window.scrollTo(0, 0); }} className="text-amber-300 underline">plans and pricing</button>.</p>
    </div>
  );
}
