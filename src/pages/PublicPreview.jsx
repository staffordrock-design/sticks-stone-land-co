import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import BrandLogo from "@/components/BrandLogo";
import SampleIntelligenceRecord from "@/components/SampleIntelligenceRecord";
import { SAMPLE_RECORD_ID } from "@/lib/sampleRecord";

export default function PublicPreview() {
  const [sample, setSample] = useState(null);
  const [sampleFailed, setSampleFailed] = useState(false);

  useEffect(() => {
    let active = true;
    base44.functions.invoke("get-sample-site", {})
      .then((response) => {
        const data = response?.data || response || {};
        if (active) setSample(data?.site ? data : null);
      })
      .catch(() => {
        if (active) setSampleFailed(true);
      });
    return () => { active = false; };
  }, []);

  return (
    <main className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-5">
        <BrandLogo />
        <nav className="flex items-center gap-4 text-sm font-semibold">
          <Link to="/subscribe" className="text-foreground hover:underline">Plans &amp; pricing</Link>
          <Link to="/login" className="text-muted-foreground hover:text-foreground">Sign in</Link>
        </nav>
      </header>
      <section className="mx-auto max-w-6xl px-5 pb-10 pt-8 text-center sm:pt-14">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-sky-700">Sticks &amp; Stone Land Co.</p>
        <h1 className="mx-auto mt-3 max-w-4xl font-heading text-3xl font-bold text-foreground sm:text-5xl">Research quarry and aggregate properties with source-linked intelligence</h1>
        <p className="mx-auto mt-5 max-w-3xl text-base leading-7 text-muted-foreground">Preview a sample record before creating an account. A free account opens the interactive search and account tools; a membership unlocks available ownership, parcel, geology, permit, production, and environmental details.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link to="/register?returnTo=%2Fsearch" className="rounded-xl bg-sky-700 px-6 py-3 text-sm font-bold text-white shadow-sm hover:bg-sky-800">Create a free account</Link>
          <Link to="/subscribe" className="rounded-xl border border-border bg-card px-6 py-3 text-sm font-bold text-foreground hover:bg-muted">See membership options</Link>
        </div>
        <p className="mt-4 text-sm text-muted-foreground">No account is needed to ask about a property or submit a listing.</p>
        <div className="mt-4 flex justify-center gap-5 text-sm font-semibold text-sky-800">
          <Link to="/due-diligence" className="hover:underline">Request research</Link>
          <Link to="/sell" className="hover:underline">Submit a property</Link>
        </div>
      </section>
      <section className="mx-auto max-w-4xl px-5 pb-16">
        <h2 className="mb-5 text-center font-heading text-2xl font-bold text-foreground">See a sample quarry record</h2>
        {sample?.site ? <SampleIntelligenceRecord bundle={sample} sampleSiteId={SAMPLE_RECORD_ID} /> : sampleFailed ? <p role="status" className="rounded-xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">The sample record is temporarily unavailable. Please try again later or contact S&amp;S support.</p> : <p className="rounded-xl border border-border bg-card p-5 text-center text-sm text-muted-foreground">Loading the sample record…</p>}
      </section>
    </main>
  );
}
